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
    pub context: Vec<String>,
    pub title: String,
    pub world: String,
    pub world_title: String,
    pub removed: bool,
}
pub async fn edition(db: &mut Db, id: &str) -> Result<Edition> {
    query_as("SELECT e.*,p.title,p.context||('world='||p.world) AS context,p.world,w.title AS world_title,p.removed FROM edition e JOIN product p ON e.product=p.id JOIN world w ON p.world=w.id WHERE e.id=$1").bind(id).fetch_optional(db).await?.context("Choose an existing edition")
}
// The edition a manuscript is being worked on in. Never guess between two.
pub async fn in_manuscript(db: &mut Db, a: &Value) -> Result<Value> {
    let id = s(a, "manuscript");
    let all: Vec<(String, String, bool)> =
        query_as("SELECT id,name,frozen FROM edition WHERE product=$1 ORDER BY name,id")
            .bind(id)
            .fetch_all(db)
            .await?;
    ensure!(!all.is_empty(), "There is no manuscript with the ID {id}");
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
pub async fn catalog(db: &mut Db) -> Result<Value> {
    let editions:Vec<Edition>=query_as("SELECT e.*,p.title,p.context||('world='||p.world) AS context,p.world,w.title AS world_title,p.removed FROM edition e JOIN product p ON e.product=p.id JOIN world w ON p.world=w.id ORDER BY p.title,e.frozen,e.name").fetch_all(&mut *db).await?;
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
        json!({"worlds":crate::world::list(db).await?,"manuscripts":manuscripts,"editions":editions,"kinds":kinds,"relations":relations,"cards":TYPES,"blocks":BLOCKS,"plans":PLANS}),
    )
}
pub async fn pages(db: &mut Db, source: &str, revision: i64) -> Result<Vec<Page>> {
    let q=format!("SELECT to_json(t) FROM (
 SELECT p.id,p.version,p.kind,p.title,p.synopsis,p.notes,p.scopes,p.subject,p.removed,
 (SELECT json_build_object('aliases',aliases,'role',role,'voice',voice,'era',era) FROM profile WHERE version=p.version AND page=p.id) profile,coalesce(p.cover,'') AS cover,
 coalesce((SELECT json_agg(to_json(b)) FROM (
 SELECT id,kind,body,speaker,direction,coalesce(art,'') art,crop,caption,cue,guard,refs,destination,passages,event,span,height,
 coalesce((SELECT json_agg(json_build_object('speaker',l.speaker,'body',l.body,'x',l.x,'y',l.y) ORDER BY l.ordinal) FROM balloon l WHERE (l.version,l.page,l.part)=(p.version,p.id,pt.id)),'[]') balloons FROM part pt WHERE version=p.version AND page=p.id ORDER BY ordinal
 ) b),'[]') AS parts,
 coalesce((SELECT json_agg(json_build_object('verb',verb,'target',target,'detail',detail) ORDER BY verb,target) FROM link WHERE version=p.version AND page=p.id),'[]') AS links
 FROM page p JOIN ({source}) q ON p.id=q.page AND p.version=q.version ORDER BY p.title,p.id) t");
    Ok(query_scalar::<_, Json<Page>>(&q)
        .bind(revision)
        .fetch_all(db)
        .await?
        .into_iter()
        .map(|v| v.0)
        .collect())
}
pub async fn library(db: &mut Db) -> Result<Vec<Page>> {
    pages(db, "SELECT * FROM library WHERE $1::bigint=0", 0).await
}
pub async fn book(db: &mut Db, e: &Edition, at: i64) -> Result<Book> {
    let rev = if at == 0 { e.head } else { at };
    if at != 0 {
        ensure!(
            query_scalar::<_, bool>(
                "SELECT EXISTS(SELECT FROM revision WHERE edition=$1 AND id=$2)"
            )
            .bind(&e.id)
            .bind(rev)
            .fetch_one(&mut *db)
            .await?,
            "Revision does not belong to this edition"
        )
    }
    let order = order(db, rev).await?;
    let pages_ = pages(
        db,
        "SELECT page,version FROM placement WHERE revision=$1 UNION SELECT page,version FROM plan_page WHERE revision=$1",
        rev,
    )
    .await?;
    let live = at == 0 && !e.frozen;
    let lib = if live {
        library(db).await?
    } else {
        pages(
            db,
            "SELECT page,version FROM reference_set WHERE revision=$1",
            rev,
        )
        .await?
    };
    let mut b = Book {
        pages: pages_,
        library: lib,
        order,
    };
    if live {
        b.scope(&e.product, &e.context)
    }
    Ok(b)
}
async fn order(db: &mut Db, revision: i64) -> Result<Vec<Place>> {
    Ok(
        query_as("SELECT id,parent,page,guard FROM placement WHERE revision=$1 ORDER BY ordinal")
            .bind(revision)
            .fetch_all(db)
            .await?,
    )
}
async fn revision(
    db: &mut Db,
    edition: &str,
    basis: i64,
    author: &str,
    summary: &str,
) -> Result<i64> {
    Ok(query_scalar("INSERT INTO revision(edition,basis,author,summary) VALUES(NULLIF($1,''),NULLIF($2,0),$3,$4) RETURNING id")
 .bind(edition).bind(basis).bind(author).bind(summary).fetch_one(db).await?)
}
async fn save_page(db: &mut Db, p: &Page) -> Result<()> {
    query("INSERT INTO page VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,''),$8,$9,$10)")
        .bind(p.version)
        .bind(&p.id)
        .bind(&p.kind)
        .bind(&p.title)
        .bind(&p.synopsis)
        .bind(&p.notes)
        .bind(&p.cover)
        .bind(&p.scopes)
        .bind(&p.subject)
        .bind(p.removed)
        .execute(&mut *db)
        .await?;
    if let Some(profile) = &p.profile {
        query("INSERT INTO profile VALUES($1,$2,$3,$4,$5,$6)")
            .bind(p.version)
            .bind(&p.id)
            .bind(&profile.aliases)
            .bind(&profile.role)
            .bind(&profile.voice)
            .bind(&profile.era)
            .execute(&mut *db)
            .await?;
    }
    for (i, b) in p.parts.iter().enumerate() {
        query("INSERT INTO part VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)")
            .bind(p.version)
            .bind(&p.id)
            .bind(&b.id)
            .bind(i as i32)
            .bind(&b.kind)
            .bind(&b.body)
            .bind(&b.speaker)
            .bind(&b.direction)
            .bind(&b.art)
            .bind(&b.crop)
            .bind(&b.caption)
            .bind(&b.cue)
            .bind(&b.guard)
            .bind(&b.refs).bind(&b.destination).bind(&b.passages).bind(&b.event).bind(b.span).bind(b.height)
            .execute(&mut *db)
            .await?;
        for (j, l) in b.balloons.iter().enumerate() {
            query("INSERT INTO balloon VALUES($1,$2,$3,$4,$5,$6,$7,$8)")
                .bind(p.version)
                .bind(&p.id)
                .bind(&b.id)
                .bind(j as i32)
                .bind(&l.speaker)
                .bind(&l.body)
                .bind(l.x)
                .bind(l.y)
                .execute(&mut *db)
                .await?;
        }
    }
    Ok(())
}
async fn save_links(db: &mut Db, p: &Page) -> Result<()> {
    for l in &p.links {
        let ok:bool=query_scalar("SELECT EXISTS(SELECT FROM relation r JOIN library a ON a.page=$3 JOIN page t ON (t.version,t.id)=(a.version,a.page) WHERE r.name=$1 AND (r.source IS NULL OR r.source=$2) AND (r.target IS NULL OR r.target=t.kind))").bind(&l.verb).bind(&p.kind).bind(&l.target).fetch_one(&mut *db).await?;
        if !ok {
            return Err(link_error(db, p, l).await?);
        }
        query("INSERT INTO link VALUES($1,$2,$3,$4,$5)")
            .bind(p.version)
            .bind(&p.id)
            .bind(&l.verb)
            .bind(&l.target)
            .bind(&l.detail)
            .execute(&mut *db)
            .await?;
    }
    Ok(())
}
async fn link_error(db: &mut Db, p: &Page, l: &Link) -> Result<anyhow::Error> {
    let known: Vec<(String, Option<String>, Option<String>)> =
        query_as("SELECT name,source,target FROM relation ORDER BY name")
            .fetch_all(&mut *db)
            .await?;
    let Some((_, source, target)) = known.iter().find(|r| r.0 == l.verb) else {
        let names: Vec<_> = known.iter().map(|r| r.0.as_str()).collect();
        return Ok(anyhow::anyhow!(
            "Unknown relationship {}. Use one of these or define_relationship: {}",
            l.verb,
            names.join(", ")
        ));
    };
    let entry = library(db).await?.into_iter().find(|x| x.id == l.target);
    let Some(entry) = entry else {
        return Ok(anyhow::anyhow!("Missing library entry {}", l.target));
    };
    let any = |k: &Option<String>| k.clone().unwrap_or_else(|| "any entry".into());
    Ok(anyhow::anyhow!(
        "\"{}\" goes from {} to {}, not from {} to {}",
        l.verb,
        any(source),
        any(target),
        p.kind,
        entry.kind
    ))
}
// Check IDs in new scopes, so an entry cannot vanish into a world that is not there.
async fn check_scopes(db: &mut Db, p: &Page, old: Option<&Page>) -> Result<()> {
    for scope in &p.scopes {
        if old.is_some_and(|x| x.scopes.contains(scope)) {
            continue;
        }
        for term in scope.split_whitespace() {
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
    }
    Ok(())
}
// Entries saved together can link to each other in any order.
async fn save_references(
    db: &mut Db,
    list: &Value,
    author: &str,
) -> Result<(Vec<Page>, Vec<String>)> {
    let mut wanted: Vec<Page> = serde_json::from_value(list.clone())?;
    let mut ids = HashSet::new();
    for p in &mut wanted {
        p.prepare()?;
        ensure!(ids.insert(p.id.clone()), "Supply {} once", p.title);
    }
    let before = library(db).await?;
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
    Ok((persist_references(db, wanted, author).await?, warnings))
}
// Links into another world are usually a mistake, except to an inspiration.
fn astray(p: &Page, lib: &[Page], homes: &HashMap<String, String>) -> Vec<String> {
    let worlds = |p: &Page| -> HashSet<String> {
        let terms = p.scopes.iter().flat_map(|g| g.split_whitespace());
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
        p.subject.is_empty(),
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
            && p.scopes
                .iter()
                .all(|g| g == "*" || (!g.trim().is_empty() && condition(g))),
        "Give {} scopes: product=MANUSCRIPT_ID, world=WORLD_ID or *",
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
                b.kind.as_str(),
                "slot" | "screen" | "beat" | "optional" | "outcome"
            ) && b.destination.is_empty()
                && b.event.is_empty(),
            "{} has a {} passage or a story link, which only cards and plans can hold",
            p.title,
            b.kind
        );
        ensure!(
            b.speaker.is_empty()
                || lib
                    .iter()
                    .any(|x| x.id == b.speaker && x.kind == "Character"),
            "A line in {} is spoken by an entry that is not a character",
            p.title
        )
    }
    ensure!(
        !query_scalar::<_, bool>("SELECT EXISTS(SELECT FROM placement WHERE page=$1 UNION ALL SELECT FROM plan_page WHERE page=$1)")
            .bind(&p.id)
            .fetch_one(&mut *db)
            .await?,
        "ID already belongs to a card"
    );
    ensure!(
        !old.is_some_and(|x| !x.scopes.iter().any(|g| g == "*"))
            || !p.scopes.iter().any(|g| g == "*"),
        "To apply an existing entry everywhere, call review_canon and then promote_reference"
    );
    check_scopes(db, p, old).await
}
pub async fn persist_references(
    db: &mut Db,
    mut list: Vec<Page>,
    author: &str,
) -> Result<Vec<Page>> {
    for p in &mut list {
        p.version = revision(db, "", p.version, author, &p.title).await?;
        save_page(db, p).await?;
        query("INSERT INTO library VALUES($1,$2) ON CONFLICT(page) DO UPDATE SET version=excluded.version").bind(&p.id).bind(p.version).execute(&mut *db).await?;
    }
    for p in &list {
        save_links(db, p).await?;
    }
    Ok(list)
}
/// What an author needs to go on editing entries they just supplied.
pub fn receipt(list: &[Page]) -> Value {
    list.iter()
        .map(|p| json!({"id":p.id,"version":p.version,"kind":p.kind,"title":p.title}))
        .collect()
}
pub async fn write_reference(db: &mut Db, a: &Value, author: &str) -> Result<Value> {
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
    let (saved, warnings) = save_references(db, &list, author).await?;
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
async fn snapshot(db: &mut Db, b: &Book, id: &str, rev: i64) -> Result<()> {
    for (i, p) in b.order.iter().enumerate() {
        query("INSERT INTO placement VALUES($1,$2,$3,$4,$5,$6,$7)")
            .bind(rev)
            .bind(&p.id)
            .bind(i as i32)
            .bind(&p.parent)
            .bind(&p.guard)
            .bind(b.page(&p.page)?.version)
            .bind(&p.page)
            .execute(&mut *db)
            .await?;
    }
    for p in b.pages.iter().filter(|p| p.plan()) {
        query("INSERT INTO plan_page VALUES($1,$2,$3)")
            .bind(rev)
            .bind(&p.id)
            .bind(p.version)
            .execute(&mut *db)
            .await?;
    }
    for p in &b.library {
        query("INSERT INTO reference_set VALUES($1,$2,$3)")
            .bind(rev)
            .bind(&p.id)
            .bind(p.version)
            .execute(&mut *db)
            .await?;
    }
    query("UPDATE edition SET head=$2 WHERE id=$1")
        .bind(id)
        .bind(rev)
        .execute(db)
        .await?;
    Ok(())
}
pub fn guard(e: &Edition, a: &Value) -> Result<()> {
    ensure!(
        num(a, "expected") == e.head,
        "This edition changed. Reload and reconcile your draft before saving."
    );
    Ok(())
}
// Writers and agents work on one edition at once. A save conflicts only when the
// material it touches changed after the revision its author read.
pub async fn seen(db: &mut Db, e: &Edition, a: &Value) -> Result<i64> {
    let rev = num(a, "expected");
    ensure!(
        !a["expected"].is_null(),
        "Supply expected, the head of the edition you read"
    );
    ensure!(
        rev == e.head
            || query_scalar::<_, bool>(
                "SELECT EXISTS(SELECT FROM revision WHERE edition=$1 AND id=$2)"
            )
            .bind(&e.id)
            .bind(rev)
            .fetch_one(db)
            .await?,
        "expected is {rev}, which is not a revision of this edition. Use edition.head from read_storyboard, or head from your last save."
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
// Keep cards placed by someone else unless this save rearranges the storyboard.
async fn arrange(db: &mut Db, b: &mut Book, wanted: Vec<Place>, seen: i64) -> Result<()> {
    if wanted == b.order {
        return Ok(());
    }
    let before = order(db, seen).await?;
    if wanted == before {
        return Ok(());
    }
    ensure!(
        before == b.order,
        "The storyboard order changed. Read it again before rearranging."
    );
    for p in &b.pages {
        if !p.plan() && !wanted.iter().any(|o| o.page == p.id) {
            unchanged(p, seen)?;
        }
    }
    b.order = wanted;
    Ok(())
}
pub async fn create(db: &mut Db, a: &Value, author: &str, op: &str) -> Result<Value> {
    let id = uid();
    let (product, name, basis, b) = if op == "start_manuscript" {
        let product = uid();
        let world = required(a, "world")?;
        crate::world::available(db, world).await?;
        let mut ctx = strings(a, "context")?;
        ensure!(
            ctx.iter().all(|g| condition(g)
                && g.split_whitespace().count() == 1
                && !g.starts_with("product=")
                && !g.starts_with("world=")),
            "Context terms must be key=value without spaces, such as medium=interactive-story"
        );
        query("INSERT INTO product(id,title,context,world) VALUES($1,$2,$3,$4)")
            .bind(&product)
            .bind(required(a, "title")?)
            .bind(&ctx)
            .bind(world)
            .execute(&mut *db)
            .await?;
        ctx.push(format!("world={world}"));
        let mut b = Book {
            library: library(db).await?,
            ..Default::default()
        };
        b.scope(&product, &ctx);
        (product, "Draft", 0, b)
    } else {
        let e = edition(db, required(a, "edition")?).await?;
        guard(&e, a)?;
        let at = num(a, "at");
        let b = book(db, &e, at).await?;
        (
            e.product,
            required(a, "name")?,
            if at == 0 { e.head } else { at },
            b,
        )
    };
    query("INSERT INTO edition(id,product,name,frozen) VALUES($1,$2,$3,$4)")
        .bind(&id)
        .bind(&product)
        .bind(name)
        .bind(op == "freeze_milestone")
        .execute(&mut *db)
        .await?;
    let rev = revision(db, &id, basis, author, name).await?;
    snapshot(db, &b, &id, rev).await?;
    Ok(json!({"edition":id,"head":rev,"manuscript":product}))
}
pub async fn write(db: &mut Db, e: &Edition, a: &Value, author: &str, op: &str) -> Result<Value> {
    let seen = seen(db, e, a).await?;
    ensure!(!e.frozen, "Branch this milestone to edit its contents");
    let (references, mut warnings) = if a["references"].is_null() {
        Default::default()
    } else {
        save_references(db, &a["references"], author).await?
    };
    let mut b = book(db, e, 0).await?;
    let before = b.order.clone();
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
    } else if op == "remove_plan" {
        let id = required(a, "page_id")?;
        let plan = b
            .pages
            .iter()
            .find(|p| p.id == id && p.plan())
            .context("Select a story or experience plan")?;
        unchanged(plan, seen)?;
        b.pages.retain(|p| p.id != id);
    } else if op == "arrange_storyboard" {
        changed = serde_json::from_value(a.get("pages").cloned().unwrap_or(json!([])))?;
        if !a["order"].is_null() {
            let wanted = serde_json::from_value(a["order"].clone())?;
            arrange(db, &mut b, wanted, seen).await?;
        }
    } else {
        let mut p: Page = serde_json::from_value(a["page"].clone())?;
        if let Some(source) = a["script"].as_str() {
            ensure!(p.parts.is_empty(), "Supply parts or script");
            p.parts = script(source, &b.library)?;
        }
        p.prepare()?;
        if !p.plan() && !b.pages.iter().any(|x| x.id == p.id) {
            let parent = s(a, "parent");
            let index = if parent.is_empty() {
                b.order.len()
            } else {
                b.after_subtree(parent)?
            };
            b.order.insert(
                index,
                Place {
                    id: uid(),
                    parent: parent.into(),
                    page: p.id.clone(),
                    guard: s(a, "guard").into(),
                },
            );
        }
        changed.push(p);
    }
    let here: HashSet<String> = b.library.iter().map(|p| p.id.clone()).collect();
    let summary = if !s(a, "summary").is_empty() {
        s(a, "summary")
    } else {
        changed
            .first()
            .map_or("Arrange storyboard", |p| p.title.as_str())
    };
    let rev = revision(db, &e.id, e.head, author, summary).await?;
    let mut touched = vec![];
    for mut p in changed {
        p.prepare()?;
        ensure!(
            p.plan() || b.order.iter().any(|x| x.page == p.id),
            "Place each new card on the storyboard"
        );
        ensure!(!touched.contains(&p.id), "Supply each card once");
        if let Some(current) = b.pages.iter().find(|x| x.id == p.id) {
            ensure!(
                p.version == current.version,
                "Card changed. Read the current version before replacing it."
            );
        } else {
            ensure!(p.version == 0, "Only place cards belonging to this edition");
        }
        p.version = rev;
        save_page(db, &p).await?;
        save_links(db, &p).await?;
        b.pages.retain(|x| x.id != p.id);
        touched.push(p.id.clone());
        b.pages.push(p);
    }
    b.pages
        .retain(|p| p.plan() || b.order.iter().any(|x| x.page == p.id));
    b.library = library(db).await?;
    for page in b.pages.iter().filter(|p| touched.contains(&p.id)) {
        for id in page.references().filter(|id| !here.contains(*id)) {
            if let Some(entry) = b.library.iter().find(|x| x.id == id) {
                anyhow::bail!(
                    "{} does not apply to this manuscript. Use an entry from read_library with this edition, or change its scopes first.",
                    entry.title
                );
            }
        }
    }
    b.validate()?;
    let placed: Vec<_> = b
        .order
        .iter()
        .filter(|o| touched.contains(&o.page) || !before.contains(o))
        .collect();
    warnings.extend(b.warnings(&touched, &placed));
    let mut out = json!({"edition":e.id,"head":rev,"pages":b.pages.iter().filter(|p|touched.contains(&p.id)).collect::<Vec<_>>(),"order":b.order,"warnings":warnings});
    if !references.is_empty() {
        out["references"] = receipt(&references);
    }
    out["placements"] = json!(
        b.order
            .iter()
            .filter(|o| !before.contains(o))
            .collect::<Vec<_>>()
    );
    b.scope(&e.product, &e.context);
    snapshot(db, &b, &e.id, rev).await?;
    Ok(out)
}
