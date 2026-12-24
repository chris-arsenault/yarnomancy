use crate::model::*;
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sqlx::{PgConnection, query, query_as, query_scalar, types::Json};
use std::collections::{HashMap, HashSet};
pub type Db = PgConnection;
pub fn s<'a>(a: &'a Value, k: &str) -> &'a str {
    a[k].as_str().unwrap_or_default()
}
pub fn num(a: &Value, k: &str) -> i64 {
    a[k].as_i64().unwrap_or_default()
}
pub fn strings(a: &Value, k: &str) -> Result<Vec<String>> {
    if a[k].is_null() {
        Ok(vec![])
    } else {
        Ok(serde_json::from_value(a[k].clone())?)
    }
}
pub fn required<'a>(a: &'a Value, k: &str) -> Result<&'a str> {
    let v = s(a, k).trim();
    ensure!(!v.is_empty(), "Supply {k}");
    Ok(v)
}
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct Edition {
    pub id: String,
    pub head: i64,
    pub name: String,
    pub frozen: bool,
    pub product: String,
    #[serde(skip)]
    pub order_version: i64,
    pub title: String,
    pub world: String,
    pub world_title: String,
    pub removed: bool,
}
pub async fn edition(db: &mut Db, id: &str) -> Result<Edition> {
    query_as("SELECT e.id,e.product,e.name,e.frozen,e.head,e.order_version,p.title,p.world,w.title AS world_title,p.removed FROM edition e JOIN product p ON e.product=p.id JOIN world w ON p.world=w.id WHERE e.id=$1").bind(id).fetch_optional(db).await?.context("Choose an existing edition")
}
// The edition a manuscript is being worked on in. Never guess between two.
pub async fn in_manuscript(db: &mut Db, a: &Value) -> Result<Value> {
    let id = s(a, "manuscript");
    let all: Vec<(String, String, bool)> =
        query_as("SELECT id,name,frozen FROM edition WHERE product=$1 ORDER BY name,id")
            .bind(id)
            .fetch_all(db)
            .await?;
    ensure!(
        !all.is_empty(),
        "There is no manuscript {id}. The studio tool lists them."
    );
    let mut out = a.clone();
    let named = s(a, "edition");
    if !named.is_empty() {
        ensure!(
            all.iter().any(|e| e.0 == named),
            "That edition belongs to another manuscript"
        );
        return Ok(out);
    }
    let working: Vec<_> = all.iter().filter(|e| !e.2).collect();
    let [one] = working.as_slice() else {
        let names: Vec<_> = all.iter().map(|e| format!("{} ({})", e.1, e.0)).collect();
        anyhow::bail!(
            "This manuscript has {} working editions. Supply edition: {}",
            working.len(),
            names.join(", ")
        );
    };
    out["edition"] = json!(one.0);
    Ok(out)
}
pub async fn list(db: &mut Db, sql: &str, key: &str) -> Result<Vec<Value>> {
    Ok(query_scalar::<_, Json<Value>>(sql)
        .bind(key)
        .fetch_all(db)
        .await?
        .into_iter()
        .map(|x| x.0)
        .collect())
}
pub async fn kinds(db: &mut Db) -> Result<Vec<PageKind>> {
    Ok(query_as("SELECT * FROM page_kind ORDER BY name")
        .fetch_all(db)
        .await?)
}
pub async fn define_page_kind(db: &mut Db, a: &Value) -> Result<Value> {
    let name = required(a, "name")?;
    let base = a.get("layout").and_then(Value::as_str).unwrap_or("Generic");
    let fields = strings(a, "fields")?;
    ensure!(
        !FORMATS
            .iter()
            .map(|f| f.kind)
            .chain(PLANS.iter().copied())
            .any(|k| k.eq_ignore_ascii_case(name)),
        "{name} is already a page kind"
    );
    ensure!(
        FORMATS.iter().any(|f| f.kind == base && base != "Sequence"),
        "Choose a built-in page layout or Generic"
    );
    let mut unique = HashSet::new();
    ensure!(
        fields
            .iter()
            .all(|f| !f.is_empty() && f.trim() == f && unique.insert(f.to_lowercase())),
        "Give every field a distinct, non-empty label"
    );
    let count=query("INSERT INTO page_kind SELECT $1,$2,$3 WHERE NOT EXISTS (SELECT 1 FROM page_kind WHERE lower(name)=lower($1))").bind(name).bind(base).bind(&fields).execute(&mut *db).await?;
    ensure!(count.rows_affected() == 1, "{name} is already a page kind");
    Ok(json!({"kind":name,"layout":base,"fields":fields}))
}
pub async fn catalog(db: &mut Db) -> Result<Value> {
    let formats = page_kinds(&kinds(db).await?, "")?;
    let editions:Vec<Edition>=query_as("SELECT e.id,e.product,e.name,e.frozen,e.head,e.order_version,p.title,p.world,w.title AS world_title,p.removed FROM edition e JOIN product p ON e.product=p.id JOIN world w ON p.world=w.id ORDER BY p.title,e.frozen,e.name").fetch_all(&mut *db).await?;
    let kinds: Vec<String> = query_scalar("SELECT name FROM kind ORDER BY name")
        .fetch_all(&mut *db)
        .await?;
    let relations: Vec<Json<Value>> =
        query_scalar("SELECT to_json(r) FROM relation r ORDER BY name")
            .fetch_all(&mut *db)
            .await?;
    let manuscripts: Vec<Json<Value>> = query_scalar("SELECT to_json(t) FROM (SELECT p.id,p.title,p.world,(SELECT count(*) FROM finding f JOIN edition e ON e.id=f.edition WHERE e.product=p.id AND f.status='open') AS open_comments FROM product p WHERE NOT p.removed ORDER BY p.title,p.id) t")
        .fetch_all(&mut *db)
        .await?;
    Ok(
        json!({"worlds":crate::world::list(db).await?,"manuscripts":manuscripts,"editions":editions,"kinds":kinds,"relations":relations,"formats":formats,"plans":PLANS}),
    )
}

// The only user of the complete library is an explicit, unscoped search.
async fn documents(
    db: &mut Db,
    edition: Option<&str>,
    scopes: Option<&[String]>,
    ids: &[String],
) -> Result<Vec<Page>> {
    let rows=query_scalar::<_,Json<Page>>("SELECT (to_jsonb(d)-'key'-'edition') || jsonb_build_object(
 'cover',coalesce(d.cover,''),'audio',coalesce(d.audio,''),'links',coalesce((SELECT jsonb_agg(to_jsonb(l)-'document' ORDER BY verb,target)
 FROM document_link l WHERE document=d.key),'[]'))
 FROM document d WHERE edition IS NOT DISTINCT FROM $1 AND
 ($2::text[] IS NULL OR scopes && $2 OR id=ANY($3)) ORDER BY title,id")
 .bind(edition).bind(scopes).bind(ids).fetch_all(db).await?;
    Ok(rows.into_iter().map(|x| x.0).collect())
}
pub async fn library(db: &mut Db) -> Result<Vec<Page>> {
    documents(db, None, None, &[]).await
}
pub async fn scoped(db: &mut Db, scopes: &[String], pages: &[Page]) -> Result<Vec<Page>> {
    let mut ids: HashSet<String> = pages
        .iter()
        .flat_map(Page::references)
        .map(String::from)
        .collect();
    let mut result = documents(
        db,
        None,
        Some(scopes),
        &ids.iter().cloned().collect::<Vec<_>>(),
    )
    .await?;
    let mut start = 0;
    loop {
        ids.extend(result[start..].iter().map(|p| p.id.clone()));
        let missing: Vec<_> = result[start..]
            .iter()
            .flat_map(Page::references)
            .filter(|id| ids.insert((*id).to_owned()))
            .map(String::from)
            .collect();
        if missing.is_empty() {
            break;
        }
        start = result.len();
        result.extend(documents(db, None, Some(&[]), &missing).await?);
    }
    Ok(result)
}
async fn order(db: &mut Db, e: &Edition) -> Result<Vec<Place>> {
    Ok(
        query_scalar::<_, Json<Vec<Place>>>("SELECT storyboard FROM edition WHERE id=$1")
            .bind(&e.id)
            .fetch_one(db)
            .await?
            .0,
    )
}
pub async fn book(db: &mut Db, e: &Edition) -> Result<Book> {
    let order = order(db, e).await?;
    let pages = documents(db, Some(&e.id), None, &[]).await?;
    let library = if e.frozen {
        query_scalar::<_, Json<Vec<Page>>>("SELECT pinned FROM edition WHERE id=$1")
            .bind(&e.id)
            .fetch_one(db)
            .await?
            .0
    } else {
        scoped(
            db,
            &[
                "*".into(),
                format!("world={}", e.world),
                format!("product={}", e.product),
            ],
            &pages,
        )
        .await?
    };
    Ok(Book {
        order,
        pages,
        library,
    })
}

pub async fn storyboard(db: &mut Db, e: &Edition, within: &str) -> Result<Value> {
    let mut b = Book {
        order: order(db, e).await?,
        ..Default::default()
    };
    let keep = b
        .within(within)?
        .into_iter()
        .map(String::from)
        .collect::<HashSet<_>>();
    b.order.retain(|o| keep.contains(&o.id));
    let pages:Vec<Json<Value>>=query_scalar("SELECT json_build_object('id',id,'kind',kind,'title',title,'version',version,'synopsis',synopsis) FROM document WHERE edition=$1 AND id=ANY($2) ORDER BY title,id").bind(&e.id).bind(b.order.iter().map(|p|&p.page).collect::<Vec<_>>()).fetch_all(&mut *db).await?;
    let plans:Vec<Json<Value>>=query_scalar("SELECT json_build_object('id',id,'kind',kind,'title',title,'version',version) FROM document WHERE edition=$1 AND kind=ANY($2) AND ($3 OR EXISTS(SELECT FROM jsonb_array_elements(parts) p WHERE p->>'destination'=ANY($4))) ORDER BY title,id")
 .bind(&e.id).bind(PLANS).bind(within.is_empty()).bind(keep.into_iter().collect::<Vec<_>>()).fetch_all(db).await?;
    let mut v = json!({"edition":e,"pages":pages,"plans":plans});
    v[crate::order_key(within)] = json!(b.order);
    Ok(v)
}

/// The next numbered name, such as comment-12.
pub async fn numbered(db: &mut Db, kind: &str, sequence: &str) -> Result<String> {
    Ok(query_scalar("SELECT $1||'-'||nextval($2::regclass)")
        .bind(kind)
        .bind(sequence)
        .fetch_one(db)
        .await?)
}
// Everything near a save that already has a name. A product covers the library and
// its own editions. Library entries keep clear of every manuscript. Comments can
// name writing that is gone, so a new card does not inherit them.
async fn names(db: &mut Db, product: &str) -> Result<Names> {
    let mut out = Names::default();
    let rows: Vec<(String, bool, Vec<String>)> = query_as("SELECT id,edition IS NULL,ARRAY(SELECT p->>'id' FROM jsonb_array_elements(parts) p) FROM document
 WHERE edition IS NULL OR $1='' OR edition IN (SELECT id FROM edition WHERE product=$1)
 UNION ALL SELECT f.page,false,'{}' FROM finding f JOIN edition e ON e.id=f.edition WHERE $1='' OR e.product=$1")
        .bind(product)
        .fetch_all(db)
        .await?;
    for (id, entry, parts) in rows {
        for part in parts {
            out.parts.entry(part).or_default().insert(id.clone());
        }
        if entry {
            out.entries.insert(id);
        } else {
            out.pages.insert(id);
        }
    }
    Ok(out)
}

async fn token(db: &mut Db) -> Result<i64> {
    Ok(query_scalar("SELECT nextval('edit_token')")
        .fetch_one(db)
        .await?)
}

// Save only the changed documents. Validate art and relationships as a batch,
// including links between two entries that are being created together.
async fn persist(db: &mut Db, owner: Option<&str>, pages: &[Page]) -> Result<()> {
    if pages.is_empty() {
        return Ok(());
    }
    let audio: HashSet<_> = pages
        .iter()
        .map(|p| &p.audio)
        .filter(|id| !id.is_empty())
        .collect();
    if !audio.is_empty() {
        let count: i64 =
            query_scalar("SELECT count(*) FROM asset WHERE id=ANY($1) AND mime LIKE 'audio/%'")
                .bind(audio.iter().copied().collect::<Vec<_>>())
                .fetch_one(&mut *db)
                .await?;
        ensure!(count == audio.len() as i64, "Choose an uploaded recording");
    }
    let art: HashSet<_> = pages
        .iter()
        .flat_map(|p| {
            p.parts
                .iter()
                .map(|b| b.art())
                .chain(std::iter::once(p.cover.as_str()))
        })
        .filter(|x| !x.is_empty())
        .collect();
    if !art.is_empty() {
        let count: i64 =
            query_scalar("SELECT count(*) FROM asset WHERE id=ANY($1) AND mime LIKE 'image/%'")
                .bind(art.iter().copied().collect::<Vec<_>>())
                .fetch_one(&mut *db)
                .await?;
        ensure!(count == art.len() as i64, "Unknown artwork");
    }
    let ids: Vec<_> = pages.iter().map(|p| &p.id).collect();
    let clash: Option<String> =
        query_scalar("SELECT id FROM document WHERE id=ANY($1) AND (edition IS NULL)<>$2 LIMIT 1")
            .bind(&ids)
            .bind(owner.is_none())
            .fetch_optional(&mut *db)
            .await?;
    if let Some(id) = clash {
        anyhow::bail!("{id} is already used by a card or library entry")
    }
    let data = Json(pages);
    query("INSERT INTO document(edition,id,version,kind,title,synopsis,notes,cover,subject,removed,scopes,profile,purpose,parts,fields,audio)
 SELECT $1,id,version,kind,title,synopsis,notes,nullif(cover,''),subject,removed,scopes,profile,purpose,parts,fields,nullif(audio,'')
 FROM jsonb_populate_recordset(null::document,$2)
 ON CONFLICT (edition,id) DO UPDATE SET version=excluded.version,kind=excluded.kind,title=excluded.title,
 synopsis=excluded.synopsis,notes=excluded.notes,cover=excluded.cover,subject=excluded.subject,
 removed=excluded.removed,scopes=excluded.scopes,profile=excluded.profile,purpose=excluded.purpose,parts=excluded.parts,fields=excluded.fields,audio=excluded.audio")
 .bind(owner).bind(data).execute(&mut *db).await?;
    query("DELETE FROM document_link USING document d WHERE document=d.key AND d.edition IS NOT DISTINCT FROM $1 AND d.id=ANY($2)").bind(owner).bind(ids).execute(&mut *db).await?;
    if pages.iter().all(|p| p.links.is_empty()) {
        return Ok(());
    }
    let rules: HashMap<String, (Option<String>, Option<String>)> =
        query_as::<_, (String, Option<String>, Option<String>)>(
            "SELECT name,source,target FROM relation",
        )
        .fetch_all(&mut *db)
        .await?
        .into_iter()
        .map(|(v, s, t)| (v, (s, t)))
        .collect();
    let targets: Vec<_> = pages
        .iter()
        .flat_map(|p| p.links.iter().map(|l| &l.target))
        .collect();
    let kinds: HashMap<String, String> =
        query_as("SELECT id,kind FROM document WHERE edition IS NULL AND id=ANY($1)")
            .bind(targets)
            .fetch_all(&mut *db)
            .await?
            .into_iter()
            .collect();
    for p in pages {
        for l in &p.links {
            let Some((source, target)) = rules.get(&l.verb) else {
                anyhow::bail!(
                    "Unknown relationship {}. Use define_relationship to add it.",
                    l.verb
                )
            };
            let to = kinds
                .get(&l.target)
                .with_context(|| format!("Missing library entry {}", l.target))?;
            ensure!(
                source.as_ref().is_none_or(|k| k == &p.kind)
                    && target.as_ref().is_none_or(|k| k == to),
                "\"{}\" goes from {} to {}, not from {} to {}",
                l.verb,
                source.as_deref().unwrap_or("any entry"),
                target.as_deref().unwrap_or("any entry"),
                p.kind,
                to
            );
        }
    }
    query("INSERT INTO document_link SELECT d.key,l.verb,l.target,l.detail FROM jsonb_array_elements($2) x
 JOIN document d ON d.edition IS NOT DISTINCT FROM $1 AND d.id=x->>'id'
 CROSS JOIN LATERAL jsonb_to_recordset(x->'links') l(verb text,target text,detail text)").bind(owner).bind(data).execute(db).await?;
    Ok(())
}
// Check IDs in new scopes, so an entry cannot vanish into a world that is not there.
async fn check_scopes(db: &mut Db, p: &Page, old: Option<&Page>) -> Result<()> {
    for scope in &p.scopes {
        if old.is_some_and(|x| x.scopes.contains(scope)) {
            continue;
        }
        let term = scope.as_str();
        let (sql, id, what) = if let Some(id) = term.strip_prefix("world=") {
            ("SELECT EXISTS(SELECT FROM world WHERE id=$1)", id, "world")
        } else if let Some(id) = term.strip_prefix("product=") {
            (
                "SELECT EXISTS(SELECT FROM product WHERE id=$1)",
                id,
                "manuscript",
            )
        } else {
            continue;
        };
        ensure!(
            query_scalar::<_, bool>(sql)
                .bind(id)
                .fetch_one(&mut *db)
                .await?,
            "There is no {what} with the ID {id}. The studio tool lists them."
        );
    }
    Ok(())
}
// Entries saved together can link to each other in any order.
async fn save_references(db: &mut Db, list: &Value) -> Result<(Vec<Page>, Vec<String>)> {
    let mut wanted: Vec<Page> = serde_json::from_value(list.clone())?;
    let mut ids = HashSet::new();
    let mut names = if wanted.iter().any(Page::unnamed) {
        names(db, "").await?
    } else {
        Names::default()
    };
    for p in &mut wanted {
        p.prepare(&mut names)?;
        ensure!(ids.insert(p.id.clone()), "Supply {} once", p.title);
    }
    let keys: Vec<_> = wanted
        .iter()
        .flat_map(|p| std::iter::once(p.id.clone()).chain(p.references().map(String::from)))
        .collect();
    let before = documents(db, None, Some(&[]), &keys).await?;
    let mut after = before.clone();
    after.retain(|p| !ids.contains(&p.id));
    after.extend(wanted.iter().cloned());
    let homes: HashMap<String, String> = query_as("SELECT id,world FROM product")
        .fetch_all(&mut *db)
        .await?
        .into_iter()
        .collect();
    for p in &wanted {
        let old = before.iter().find(|x| x.id == p.id);
        check_reference(db, p, old, &after).await?;
    }
    let warnings = wanted
        .iter()
        .flat_map(|p| astray(p, &after, &homes))
        .collect();
    let version = token(db).await?;
    for p in &mut wanted {
        p.version = version
    }
    persist(db, None, &wanted).await?;
    Ok((wanted, warnings))
}
// Links into another world are usually a mistake, except to an inspiration.
fn astray(p: &Page, lib: &[Page], homes: &HashMap<String, String>) -> Vec<String> {
    let worlds = |p: &Page| -> HashSet<String> {
        let terms = p.scopes.iter();
        terms
            .filter_map(|t| {
                t.strip_prefix("world=")
                    .map(String::from)
                    .or_else(|| homes.get(t.strip_prefix("product=")?).cloned())
            })
            .collect()
    };
    let here = worlds(p);
    let linked = p.links.iter().filter(|l| l.verb != "inspired by");
    linked
        .filter_map(|l| lib.iter().find(|x| x.id == l.target))
        .filter(|x| {
            let there = worlds(x);
            !here.is_empty() && !there.is_empty() && here.is_disjoint(&there)
        })
        .map(|x| {
            format!(
                "{} links to {}, which belongs to another world.",
                p.title, x.title
            )
        })
        .collect()
}
async fn check_reference(db: &mut Db, p: &Page, old: Option<&Page>, lib: &[Page]) -> Result<()> {
    ensure!(
        query_scalar::<_, bool>("SELECT EXISTS(SELECT FROM kind WHERE name=$1)")
            .bind(&p.kind)
            .fetch_one(&mut *db)
            .await?,
        "{} is not a library kind, so {} cannot use it. The studio tool lists kinds, and define_kind adds one.",
        p.kind,
        p.title
    );
    ensure!(
        p.subject.is_empty() && p.fields.is_empty() && p.audio.is_empty() && p.purpose.is_none(),
        "Link reader entries from the storyboard"
    );
    if let Some(profile) = &p.profile {
        ensure!(
            p.kind == "Character" || (profile.role.is_empty() && profile.voice.is_empty()),
            "Role and voice belong to characters"
        );
    }
    ensure!(
        p.version == old.map_or(0, |x| x.version),
        "{} changed. Read its current version and send that version with your edit. A new entry has none.",
        p.title
    );
    ensure!(
        old.is_none_or(|x| x.kind == p.kind),
        "Create a new entry to change its kind"
    );
    ensure!(
        !p.scopes.is_empty()
            && p.scopes.iter().all(|g| (g == "*" && p.scopes.len() == 1)
                || g.strip_prefix("product=")
                    .or_else(|| g.strip_prefix("world="))
                    .is_some_and(valid_id)),
        "Give {} scopes: product= and a manuscript ID, world= and a world ID, or *",
        p.title
    );
    for id in p.references() {
        ensure!(
            lib.iter().any(|x| x.id == id),
            "There is no library entry {id}. It is named by {}.",
            p.mention(id)
        )
    }
    for b in &p.parts {
        ensure!(
            !matches!(
                b.kind(),
                "slot" | "screen" | "beat" | "optional" | "outcome"
            ) && b.destination().is_empty()
                && b.event().is_empty(),
            "{} has a {} passage or a story link, which only cards and plans can hold",
            p.title,
            b.kind()
        );
        ensure!(
            b.speaker().is_empty()
                || lib
                    .iter()
                    .any(|x| x.id == b.speaker() && x.kind == "Character"),
            "A line in {} is spoken by an entry that is not a character",
            p.title
        )
    }
    check_scopes(db, p, old).await
}
/// What an author needs to go on editing entries they just supplied.
pub fn receipt(list: &[Page]) -> Value {
    list.iter()
        .map(|p| json!({"id":p.id,"version":p.version,"kind":p.kind,"title":p.title}))
        .collect()
}
pub async fn write_reference(db: &mut Db, a: &Value) -> Result<Value> {
    ensure!(
        a["page"].is_null() != a["pages"].is_null(),
        "Supply page for one entry, or pages for several"
    );
    let one = a["pages"].is_null();
    let list = if one {
        json!([a["page"]])
    } else {
        a["pages"].clone()
    };
    let (saved, warnings) = save_references(db, &list).await?;
    let mut out = if one {
        json!(saved[0])
    } else {
        json!({"entries":receipt(&saved)})
    };
    if !warnings.is_empty() {
        out["warnings"] = json!(warnings);
    }
    Ok(out)
}
pub fn guard(e: &Edition, a: &Value) -> Result<()> {
    ensure!(
        num(a, "expected") == e.head,
        "This edition changed. Reload and reconcile your draft before saving."
    );
    Ok(())
}

pub fn seen(e: &Edition, a: &Value) -> Result<i64> {
    let rev = num(a, "expected");
    ensure!(
        !a["expected"].is_null(),
        "Supply expected, the edition head"
    );
    ensure!(
        rev > 0 && rev <= e.head,
        "expected is {rev}. Use edition.head from read_storyboard."
    );
    Ok(rev)
}
pub fn unchanged(p: &Page, seen: i64) -> Result<()> {
    ensure!(
        p.version <= seen,
        "{} changed. Read the current version before replacing it.",
        p.title
    );
    Ok(())
}

pub async fn create(db: &mut Db, a: &Value, op: &str) -> Result<Value> {
    let frozen = op == "freeze_milestone";
    let (product, name, mut b) = if op == "start_manuscript" {
        let known: Vec<String> = query_scalar("SELECT id FROM product")
            .fetch_all(&mut *db)
            .await?;
        let product = free(&slug(s(a, "title"), 12, "manuscript"), |x| {
            known.iter().any(|k| k == x)
        });
        let world = required(a, "world")?;
        crate::world::available(db, world).await?;
        query("INSERT INTO product(id,title,world) VALUES($1,$2,$3)")
            .bind(&product)
            .bind(required(a, "title")?)
            .bind(world)
            .execute(&mut *db)
            .await?;
        (product, "Draft", Book::default())
    } else {
        let e = edition(db, required(a, "edition")?).await?;
        guard(&e, a)?;
        let b = book(db, &e).await?;
        (e.product, required(a, "name")?, b)
    };
    let known: Vec<String> = query_scalar("SELECT id FROM edition")
        .fetch_all(&mut *db)
        .await?;
    let mut wanted = slug(name, 12, "edition");
    if !format!("{wanted}-").starts_with(&format!("{product}-")) {
        wanted = format!("{product}-{wanted}");
    }
    let id = free(&wanted, |x| known.iter().any(|k| k == x));
    let head = token(db).await?;
    query("INSERT INTO edition(id,product,name,frozen,head,order_version,storyboard,pinned) VALUES($1,$2,$3,$4,$5,$5,$6,$7)")
 .bind(&id).bind(&product).bind(name).bind(frozen).bind(head).bind(Json(&b.order)).bind(frozen.then_some(Json(&b.library))).execute(&mut *db).await?;
    for p in &mut b.pages {
        p.version = head;
    }
    persist(db, Some(&id), &b.pages).await?;
    Ok(json!({"edition":id,"head":head,"manuscript":product}))
}

fn edits(
    b: &mut Book,
    e: &Edition,
    a: &Value,
    op: &str,
    seen: i64,
    names: &mut Names,
) -> Result<Vec<Page>> {
    let mut changed = Vec::new();
    if op == "revise_passage" {
        let mut p = b.page(required(a, "page_id")?)?.clone();
        unchanged(&p, seen)?;
        let part: Part = serde_json::from_value(a["part"].clone())?;
        let slot = p
            .parts
            .iter_mut()
            .find(|x| x.id == part.id)
            .context("Select an existing passage")?;
        *slot = part;
        changed.push(p);
    } else if op == "arrange_storyboard" {
        changed = serde_json::from_value(a.get("pages").cloned().unwrap_or(json!([])))?;
        if !a["order"].is_null() {
            let wanted = serde_json::from_value(a["order"].clone())?;
            if wanted != b.order {
                ensure!(
                    e.order_version <= seen,
                    "The storyboard order changed. Read it again before rearranging."
                );
                b.order = wanted;
            }
        }
    } else {
        let mut p: Page = serde_json::from_value(a["page"].clone())?;
        if let Some(source) = a["script"].as_str() {
            ensure!(p.parts.is_empty(), "Supply parts or script");
            p.parts = script(source, &b.library)?;
        }
        if p.id.is_empty() {
            p.id = names.page(&p);
        }
        if !p.plan() && !b.pages.iter().any(|x| x.id == p.id) {
            let parent = s(a, "parent");
            let mode = serde_json::from_value(a.get("mode").cloned().unwrap_or(json!("ordered")))?;
            let index = if parent.is_empty() {
                b.order.len()
            } else {
                b.after_subtree(parent)?
            };
            b.order.insert(
                index,
                Place {
                    game: a
                        .get("game")
                        .map(|v| serde_json::from_value(v.clone()))
                        .transpose()?,
                    mode,
                    // A card and its place in the story share an ID.
                    id: free(&p.id, |x| b.order.iter().any(|o| o.id == x)),
                    parent: parent.into(),
                    page: p.id.clone(),
                    guard: s(a, "guard").into(),
                },
            );
        }
        changed.push(p);
    }

    Ok(changed)
}

/// Link the beats a card shows, and drop links to writing the save removed.
/// Returns the plans this changed and what they lost.
fn link_plans(
    b: &mut Book,
    a: &Value,
    touched: &[String],
    rev: i64,
) -> Result<(Vec<Page>, Vec<String>)> {
    let shown: Vec<Shown> = if a["beats"].is_null() {
        vec![]
    } else {
        serde_json::from_value(a["beats"].clone())?
    };
    let mut relinked = match touched {
        [card] => b.show(card, &shown, rev)?,
        _ => vec![],
    };
    let (unlinked, lost) = b.unlink(touched, rev);
    relinked.extend(unlinked);
    let plans: Vec<Page> = b
        .pages
        .iter()
        .filter(|p| relinked.contains(&p.id))
        .cloned()
        .collect();
    Ok((plans, lost))
}

// Most saves name everything, and then there is nothing to look up.
async fn names_for(db: &mut Db, e: &Edition, a: &Value) -> Result<Names> {
    let bare = |p: &Value| {
        s(p, "id").is_empty()
            || p["parts"]
                .as_array()
                .is_some_and(|l| l.iter().any(|x| s(x, "id").is_empty()))
    };
    if a["script"].is_string()
        || (a["page"].is_object() && bare(&a["page"]))
        || a["pages"].as_array().is_some_and(|l| l.iter().any(bare))
    {
        names(db, &e.product).await
    } else {
        Ok(Names::default())
    }
}
pub async fn write(db: &mut Db, e: &Edition, a: &Value, op: &str) -> Result<Value> {
    let seen = seen(e, a)?;
    ensure!(!e.frozen, "Branch this milestone to edit its contents");
    let (references, mut warnings) = if a["references"].is_null() {
        Default::default()
    } else {
        save_references(db, &a["references"]).await?
    };
    let mut b = book(db, e).await?;
    let before = b.order.clone();
    let known: HashSet<String> = b.unmet().into_iter().map(|u| u.key).collect();
    let mut names = names_for(db, e, a).await?;
    let changed = edits(&mut b, e, a, op, seen, &mut names)?;
    let mut removed = strings(a, "remove_plans")?;
    for id in &removed {
        let plan = b
            .pages
            .iter()
            .find(|p| &p.id == id && p.plan())
            .context("Select a story or experience plan")?;
        unchanged(plan, seen)?;
    }
    for p in &b.pages {
        if !p.plan() && !b.order.iter().any(|o| o.page == p.id) {
            unchanged(p, seen)?;
            removed.push(p.id.clone());
        }
    }
    b.pages.retain(|p| !removed.contains(&p.id));
    let rev = token(db).await?;
    let mut touched = Vec::with_capacity(changed.len());
    for mut p in changed {
        p.scopes.clear();
        p.prepare(&mut names)?;
        ensure!(
            !removed.contains(&p.id),
            "Cannot remove and edit a page together"
        );
        ensure!(
            p.plan() || b.order.iter().any(|x| x.page == p.id),
            "Place each new card on the storyboard"
        );
        ensure!(!touched.contains(&p.id), "Supply each card once");
        if let Some(current) = b.pages.iter().find(|x| x.id == p.id) {
            ensure!(p.plan() == current.plan(), "Plans and cards are separate");
            ensure!(
                p.version == current.version,
                "Card changed. Read the current version before replacing it."
            );
        } else {
            ensure!(p.version == 0, "Only place cards belonging to this edition");
        }
        p.version = rev;
        b.pages.retain(|x| x.id != p.id);
        touched.push(p.id.clone());
        b.pages.push(p);
    }

    for p in b.pages.iter().filter(|p| touched.contains(&p.id)) {
        for id in p
            .references()
            .filter(|id| !b.library.iter().any(|l| l.id == *id))
        {
            if let Some(title) = query_scalar::<_, String>(
                "SELECT title FROM document WHERE edition IS NULL AND id=$1",
            )
            .bind(id)
            .fetch_optional(&mut *db)
            .await?
            {
                anyhow::bail!(
                    "{title} does not apply to this manuscript. Change its scopes first."
                );
            }
        }
    }
    let (plans, lost) = link_plans(&mut b, a, &touched, rev)?;
    b.validate(&kinds(db).await?)?;
    let saved = &b.pages[b.pages.len() - touched.len()..];
    persist(db, Some(&e.id), saved).await?;
    if !plans.is_empty() {
        persist(db, Some(&e.id), &plans).await?;
    }
    if !removed.is_empty() {
        query("DELETE FROM document WHERE edition=$1 AND id=ANY($2)")
            .bind(&e.id)
            .bind(removed)
            .execute(&mut *db)
            .await?;
    }
    if b.order != before {
        query("UPDATE edition SET head=$2,order_version=$2,storyboard=$3 WHERE id=$1")
            .bind(&e.id)
            .bind(rev)
            .bind(Json(&b.order))
            .execute(db)
            .await?;
    } else {
        query("UPDATE edition SET head=$2 WHERE id=$1")
            .bind(&e.id)
            .bind(rev)
            .execute(db)
            .await?;
    }

    // Report conditions in what was saved, and any this save broke elsewhere.
    let placed: Vec<_> = b
        .order
        .iter()
        .filter(|o| touched.contains(&o.page) || !before.contains(o))
        .map(|o| &o.id)
        .collect();
    warnings.extend(lost);
    warnings.extend(
        b.unmet()
            .into_iter()
            .filter(|u| {
                touched.contains(&u.owner) || placed.contains(&&u.owner) || !known.contains(&u.key)
            })
            .map(|u| u.text),
    );
    let mut out =
        json!({"edition":e.id,"head":rev,"pages":saved,"order":b.order,"warnings":warnings});
    if !references.is_empty() {
        out["references"] = receipt(&references);
    }
    if !plans.is_empty() {
        out["plans"] = json!(plans);
    }
    out["placements"] = json!(
        b.order
            .iter()
            .filter(|o| !before.contains(o))
            .collect::<Vec<_>>()
    );
    Ok(out)
}
