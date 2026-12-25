use crate::{model::*, naming};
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
    let folder: bool =
        query_scalar("SELECT EXISTS(SELECT FROM folder_type WHERE lower(name)=lower($1))")
            .bind(name)
            .fetch_one(&mut *db)
            .await?;
    ensure!(!folder, "{name} is already a folder type in a manuscript");
    Ok(json!({"kind":name,"layout":base,"fields":fields}))
}
/// The tiers a character's importance can name, most important first.
async fn importance(db: &mut Db) -> Result<Vec<Value>> {
    list(
        db,
        "SELECT to_jsonb(i) FROM importance i WHERE $1='' OR id=$1 ORDER BY rank,name",
        "",
    )
    .await
}
/// Add a tier, or change or remove the one with this ID. Characters hold the ID,
/// so a new name or rank applies to them without an edit.
pub async fn define_importance(db: &mut Db, a: &Value) -> Result<Value> {
    let tiers = importance(db).await?;
    let id = s(a, "id");
    let old = tiers.iter().find(|t| s(t, "id") == id);
    ensure!(
        id.is_empty() || old.is_some(),
        "There is no importance tier {id}. Leave out id to add one."
    );
    if a["removed"] == true {
        required(a, "id")?;
        let used: Vec<String> = query_scalar("SELECT title FROM document WHERE edition IS NULL AND NOT removed AND profile->>'importance'=$1 ORDER BY title")
            .bind(id)
            .fetch_all(&mut *db)
            .await?;
        ensure!(
            used.is_empty(),
            "Give these characters another importance first: {}",
            used.join(", ")
        );
        // A deleted character can still be restored, without the tier.
        query("UPDATE document SET profile=profile-'importance' WHERE edition IS NULL AND profile->>'importance'=$1")
            .bind(id)
            .execute(&mut *db)
            .await?;
        query("DELETE FROM importance WHERE id=$1")
            .bind(id)
            .execute(&mut *db)
            .await?;
        return Ok(json!({"id":id,"removed":true}));
    }
    let kept = |key: &str| {
        if a[key].is_null() {
            old.map(|t| &t[key])
        } else {
            Some(&a[key])
        }
    };
    let name = kept("name")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    ensure!(!name.is_empty(), "Give the tier a name");
    let rank = kept("rank")
        .and_then(Value::as_i64)
        .and_then(|n| i32::try_from(n).ok())
        .context("Give the tier a whole number as its rank. Lower ranks come first.")?;
    let description = kept("description")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim();
    ensure!(
        !tiers
            .iter()
            .any(|t| s(t, "id") != id && s(t, "name").to_lowercase() == name.to_lowercase()),
        "{name} is already an importance tier"
    );
    let id = if id.is_empty() {
        free(&slug(name, 12, "tier"), |x| {
            tiers.iter().any(|t| s(t, "id") == x)
        })
    } else {
        id.to_string()
    };
    query("INSERT INTO importance VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,rank=excluded.rank,description=excluded.description")
        .bind(&id)
        .bind(name)
        .bind(rank)
        .bind(description)
        .execute(&mut *db)
        .await?;
    Ok(json!({"id":id,"name":name,"rank":rank,"description":description}))
}
pub async fn catalog(db: &mut Db) -> Result<Value> {
    let formats = page_kinds(&kinds(db).await?, "")?;
    let editions:Vec<Edition>=query_as("SELECT e.id,e.product,e.name,e.frozen,e.head,e.order_version,p.title,p.world,w.title AS world_title,p.removed FROM edition e JOIN product p ON e.product=p.id JOIN world w ON p.world=w.id ORDER BY p.title,e.frozen,e.name").fetch_all(&mut *db).await?;
    let kind_rows: Vec<(String, Vec<String>)> =
        query_as("SELECT name,fields FROM kind ORDER BY name")
            .fetch_all(&mut *db)
            .await?;
    let kinds: Vec<String> = kind_rows.iter().map(|(n, _)| n.clone()).collect();
    let kind_fields: std::collections::BTreeMap<String, Vec<String>> = kind_rows
        .into_iter()
        .filter(|(_, f)| !f.is_empty())
        .collect();
    let relations: Vec<Json<Value>> =
        query_scalar("SELECT to_json(r) FROM relation r ORDER BY name")
            .fetch_all(&mut *db)
            .await?;
    let manuscripts: Vec<Json<Value>> = query_scalar("SELECT to_json(t) FROM (SELECT p.id,p.title,p.world,(SELECT count(*) FROM finding f JOIN edition e ON e.id=f.edition WHERE e.product=p.id AND f.status='open') AS open_comments FROM product p WHERE NOT p.removed ORDER BY p.title,p.id) t")
        .fetch_all(&mut *db)
        .await?;
    Ok(
        json!({"worlds":crate::world::list(db).await?,"manuscripts":manuscripts,"editions":editions,"kinds":kinds,"kind_fields":kind_fields,"relations":relations,"importance":importance(db).await?,"formats":formats,"plans":PLANS}),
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
    let rows = query_scalar::<_, Json<Place>>("SELECT jsonb_build_object('id',id,'page',page,'parent',coalesce(parent,''),
 'stage',coalesce(stage,''),'mode',mode,'guard',guard,'game',game) FROM placement WHERE edition=$1 ORDER BY ordinal")
        .bind(&e.id)
        .fetch_all(db)
        .await?;
    Ok(rows.into_iter().map(|x| x.0).collect())
}
async fn folder_types(db: &mut Db, e: &Edition) -> Result<Vec<FolderType>> {
    let rows = query_scalar::<_, Json<FolderType>>("SELECT jsonb_build_object('name',t.name,'fields',t.fields,'stages',
 (SELECT jsonb_agg(jsonb_build_object('id',s.id,'display',s.display,'kinds',s.kinds,'many',s.many) ORDER BY s.ordinal)
 FROM stage s WHERE (s.edition,s.folder_type)=(t.edition,t.name))) FROM folder_type t WHERE t.edition=$1 ORDER BY t.ordinal")
        .bind(&e.id)
        .fetch_all(db)
        .await?;
    Ok(rows.into_iter().map(|x| x.0).collect())
}
// The places, and the folder types when those change. The database checks the links
// between them when the save commits.
async fn persist_order(db: &mut Db, edition: &str, b: &Book, types: bool) -> Result<()> {
    query("DELETE FROM placement WHERE edition=$1")
        .bind(edition)
        .execute(&mut *db)
        .await?;
    if types {
        query("DELETE FROM folder_type WHERE edition=$1")
            .bind(edition)
            .execute(&mut *db)
            .await?;
        query("INSERT INTO folder_type(edition,name,ordinal,fields) SELECT $1,t->>'name',n,ARRAY(SELECT jsonb_array_elements_text(t->'fields'))
 FROM jsonb_array_elements($2) WITH ORDINALITY x(t,n)")
            .bind(edition)
            .bind(Json(&b.types))
            .execute(&mut *db)
            .await?;
        query("INSERT INTO stage(edition,folder_type,id,ordinal,display,kinds,many)
 SELECT $1,t->>'name',s->>'id',n,s->>'display',ARRAY(SELECT jsonb_array_elements_text(s->'kinds')),(s->>'many')::boolean
 FROM jsonb_array_elements($2) t CROSS JOIN LATERAL jsonb_array_elements(t->'stages') WITH ORDINALITY x(s,n)")
            .bind(edition)
            .bind(Json(&b.types))
            .execute(&mut *db)
            .await?;
    }
    let rows: Vec<Value> = b
        .order
        .iter()
        .map(|o| {
            let mut v = json!(o);
            v["folder_type"] = json!(b.folder_type(&o.id).map(|t| &t.name));
            v["holder"] = json!(b.folder_type(&o.parent).map(|t| &t.name));
            v["many"] = json!(b.stage(o).map(|s| s.many));
            v
        })
        .collect();
    query("INSERT INTO placement(edition,id,page,parent,ordinal,mode,guard,game,folder_type,holder,stage,many)
 SELECT $1,o->>'id',o->>'page',nullif(o->>'parent',''),n,o->>'mode',o->>'guard',nullif(o->'game','null'),
 o->>'folder_type',o->>'holder',nullif(o->>'stage',''),(o->>'many')::boolean
 FROM jsonb_array_elements($2) WITH ORDINALITY x(o,n)")
        .bind(edition)
        .bind(Json(rows))
        .execute(db)
        .await?;
    Ok(())
}
pub async fn book(db: &mut Db, e: &Edition) -> Result<Book> {
    let page_kinds = kinds(db).await?;
    let order = order(db, e).await?;
    let types = folder_types(db, e).await?;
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
        types,
        order,
        pages,
        library,
        page_kinds,
    })
}

pub fn entry_header(p: &Page) -> Value {
    json!({
        "id": p.id,
        "version": p.version,
        "kind": p.kind,
        "title": p.title,
        "synopsis": p.synopsis,
        "cover": p.cover,
        "audio": p.audio,
        "scopes": p.scopes,
        "removed": p.removed,
        "profile": p.profile,
        "fields": p.fields,
        "time": p.time,
        "links": p.links,
        "stats": { "parts": p.parts.len() }
    })
}

async fn library_headers_sql(
    db: &mut Db,
    scopes: Option<&[String]>,
    ids: &[String],
) -> Result<Vec<Value>> {
    let rows = query_scalar::<_, Json<Value>>(
        "SELECT (to_jsonb(d)-'key'-'edition'-'parts'-'notes') || jsonb_build_object(
 'cover',coalesce(d.cover,''),'audio',coalesce(d.audio,''),
 'links',coalesce((SELECT jsonb_agg(to_jsonb(l)-'document' ORDER BY verb,target)
 FROM document_link l WHERE document=d.key),'[]'),
 'stats',jsonb_build_object('parts',jsonb_array_length(d.parts)))
 FROM document d WHERE edition IS NULL AND
 ($1::text[] IS NULL OR scopes && $1 OR id=ANY($2)) ORDER BY title,id",
    )
    .bind(scopes)
    .bind(ids)
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|x| x.0).collect())
}

async fn library_part_refs(db: &mut Db, ids: &[String]) -> Result<Vec<String>> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let rows: Vec<String> = query_scalar(
        "SELECT DISTINCT r FROM document d, jsonb_array_elements(d.parts) p, LATERAL (
 SELECT jsonb_array_elements_text(coalesce(p->'refs','[]'::jsonb)) AS r
 UNION ALL SELECT p->>'speaker'
 UNION ALL SELECT p->>'target'
 UNION ALL SELECT p->'time'->>'era'
 UNION ALL SELECT b->>'speaker' FROM jsonb_array_elements(coalesce(p->'balloons','[]'::jsonb)) b
) refs WHERE d.edition IS NULL AND d.id=ANY($1) AND r IS NOT NULL AND r<>''",
    )
    .bind(ids)
    .fetch_all(db)
    .await?;
    Ok(rows)
}

pub async fn library_headers_scoped(
    db: &mut Db,
    scopes: &[String],
    seed_ids: &[String],
) -> Result<Vec<Value>> {
    let mut result = library_headers_sql(db, Some(scopes), seed_ids).await?;
    let mut seen: HashSet<String> = result
        .iter()
        .filter_map(|v| v["id"].as_str().map(String::from))
        .collect();
    let mut start = 0;
    loop {
        let batch_ids: Vec<String> = result[start..]
            .iter()
            .filter_map(|v| v["id"].as_str().map(String::from))
            .collect();
        let mut missing = Vec::new();
        for v in &result[start..] {
            if let Some(links) = v["links"].as_array() {
                for l in links {
                    if let Some(t) = l["target"].as_str()
                        && !t.is_empty()
                        && seen.insert(t.to_owned())
                    {
                        missing.push(t.to_owned());
                    }
                }
            }
            if let Some(era) = v["time"]["era"].as_str()
                && !era.is_empty()
                && seen.insert(era.to_owned())
            {
                missing.push(era.to_owned());
            }
        }
        for r in library_part_refs(db, &batch_ids).await? {
            if seen.insert(r.clone()) {
                missing.push(r);
            }
        }
        if missing.is_empty() {
            break;
        }
        start = result.len();
        result.extend(library_headers_sql(db, Some(&[]), &missing).await?);
    }
    Ok(result)
}

pub async fn library_headers_all(db: &mut Db) -> Result<Vec<Value>> {
    library_headers_sql(db, None, &[]).await
}

fn page_stats(b: &Book, p: &Page) -> Value {
    let mut words = 0usize;
    let mut lines = 0usize;
    let mut panels = 0usize;
    let mut options = 0usize;
    let mut goals = 0usize;
    let mut units = 0usize;
    let mut rules = 0usize;
    let mut branches = false;
    let mut speakers = Vec::<String>::new();
    let mut spoken = std::collections::BTreeMap::<String, usize>::new();
    let mut refs = Vec::<String>::new();
    let mut guards = Vec::<String>::new();
    let mut part_kinds = Vec::<String>::new();
    let push_uniq = |list: &mut Vec<String>, s: &str| {
        if !s.is_empty() && !list.iter().any(|x| x == s) {
            list.push(s.to_owned());
        }
    };
    for part in &p.parts {
        let k = part.kind();
        push_uniq(&mut part_kinds, k);
        words += part.body.split_whitespace().count();
        match k {
            "line" => lines += 1,
            "panel" => panels += 1,
            "option" => {
                options += 1;
                branches = true;
            }
            "success" => branches = true,
            "objective" => goals += 1,
            "unit" => units += 1,
            "requirement" => rules += 1,
            _ => {}
        }
        if !part.speaker().is_empty() {
            push_uniq(&mut speakers, part.speaker());
            *spoken.entry(part.speaker().to_owned()).or_default() += 1;
            push_uniq(&mut refs, part.speaker());
        }
        for bl in part.balloons() {
            if !bl.speaker.is_empty() {
                push_uniq(&mut speakers, &bl.speaker);
                *spoken.entry(bl.speaker.clone()).or_default() += 1;
                push_uniq(&mut refs, &bl.speaker);
            }
        }
        if !part.target().is_empty() {
            push_uniq(&mut refs, part.target());
        }
        for r in &part.refs {
            push_uniq(&mut refs, r);
        }
        if let Some(t) = part.time() {
            push_uniq(&mut refs, &t.era);
        }
        if !part.guard.is_empty() {
            for term in part
                .guard
                .split_whitespace()
                .filter_map(ways)
                .flatten()
                .map(|w| format!("{}={}", w.key, w.value))
            {
                push_uniq(&mut guards, &term);
            }
        }
    }
    let gameplay = if b.is_gameplay(p) {
        b.gameplay_items(p)
    } else {
        vec![]
    };
    json!({
        "parts": p.parts.len(),
        "words": words,
        "lines": lines,
        "panels": panels,
        "options": options,
        "goals": goals,
        "units": units,
        "rules": rules,
        "branches": branches,
        "speakers": speakers,
        "spoken": spoken,
        "refs": refs,
        "guards": guards,
        "part_kinds": part_kinds,
        "gameplay": gameplay
    })
}

fn page_header(b: &Book, p: &Page) -> Value {
    let display = b.name(p);
    let mut v = json!({
        "id": p.id,
        "version": p.version,
        "kind": p.kind,
        "title": p.title,
        "synopsis": p.synopsis,
        "cover": p.cover,
        "audio": p.audio,
        "subject": p.subject,
        "removed": p.removed,
        "purpose": p.purpose,
        "time": p.time,
        "fields": p.fields,
        "links": p.links,
        "stats": page_stats(b, p),
    });
    if display != p.title && !display.is_empty() {
        v["display"] = json!(display);
    }
    if b.is_gameplay(p) {
        v["author_only"] = json!(true);
    }
    v
}

fn plan_header(p: &Page) -> Value {
    let mut beats_at = Vec::<String>::new();
    for part in &p.parts {
        let dest = part.destination();
        if !dest.is_empty() && !beats_at.iter().any(|x| x == dest) {
            beats_at.push(dest.to_owned());
        }
    }
    json!({
        "id": p.id,
        "version": p.version,
        "kind": p.kind,
        "title": p.title,
        "synopsis": p.synopsis,
        "subject": p.subject,
        "time": p.time,
        "links": p.links,
        "beats_at": beats_at,
        "stats": { "parts": p.parts.len() }
    })
}

struct OutcomeGroup {
    key: String,
    title: String,
    items: Vec<(String, String)>,
}

fn outcomes_index(b: &Book) -> Value {
    let mut groups: Vec<OutcomeGroup> = vec![];
    let mut add = |term: &str, title: String, label: String| {
        let Some((key, _)) = term.split_once('=') else {
            return;
        };
        if let Some(group) = groups.iter_mut().find(|g| g.key == key) {
            if !group.items.iter().any(|(t, _)| t == term) {
                group.items.push((term.to_owned(), label));
            }
        } else {
            groups.push(OutcomeGroup {
                key: key.to_owned(),
                title,
                items: vec![(term.to_owned(), label)],
            });
        }
    };
    for p in &b.pages {
        for x in &p.parts {
            if SETTERS.contains(&x.kind()) && !x.cue.is_empty() {
                let title = match x.kind() {
                    "optional" => format!("Optional goals: {}", p.title),
                    "outcome" => format!("Results: {}", p.title),
                    _ => p.title.clone(),
                };
                add(&x.cue, title, x.body.clone());
            }
            if matches!(x.kind(), "success" | "failure") {
                add(
                    "result=success",
                    "A mission ends".into(),
                    "Succeeded".into(),
                );
                add("result=failure", "A mission ends".into(), "Failed".into());
            }
        }
    }
    for guard in b.order.iter().map(|o| o.guard.as_str()).chain(
        b.pages
            .iter()
            .flat_map(|p| p.parts.iter().map(|x| x.guard.as_str())),
    ) {
        for w in guard.split_whitespace().filter_map(ways).flatten() {
            let term = format!("{}={}", w.key, w.value);
            add(
                &term,
                format!("Set by the game: {}", w.key),
                w.value.to_owned(),
            );
        }
    }
    json!(
        groups
            .into_iter()
            .map(|g| json!({
                "key": g.key,
                "title": g.title,
                "items": g.items.into_iter().map(|(term, label)| json!({"term": term, "label": label})).collect::<Vec<_>>()
            }))
            .collect::<Vec<_>>()
    )
}

pub async fn read_index(db: &mut Db, a: &Value) -> Result<Value> {
    if s(a, "edition").is_empty() && !s(a, "world").is_empty() {
        return crate::world::read(db, a).await;
    }
    let e = edition(
        db,
        required(a, "edition").context("Supply manuscript, edition or world")?,
    )
    .await?;
    let within = s(a, "within");
    let page_kinds = kinds(db).await?;
    let mut b = Book {
        page_kinds,
        order: order(db, &e).await?,
        types: folder_types(db, &e).await?,
        pages: documents(db, Some(&e.id), None, &[]).await?,
        library: vec![],
    };
    let mut lib_headers = if e.frozen {
        let pinned: Vec<Page> =
            query_scalar::<_, Json<Vec<Page>>>("SELECT pinned FROM edition WHERE id=$1")
                .bind(&e.id)
                .fetch_one(&mut *db)
                .await?
                .0;
        pinned.iter().map(entry_header).collect::<Vec<_>>()
    } else {
        let seed_ids: Vec<String> = b
            .pages
            .iter()
            .flat_map(Page::references)
            .map(String::from)
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        library_headers_scoped(
            db,
            &[
                "*".into(),
                format!("world={}", e.world),
                format!("product={}", e.product),
            ],
            &seed_ids,
        )
        .await?
    };
    // Minimal id+title stubs for Book::name and Book::gameplay_items resolution.
    b.library = lib_headers
        .iter()
        .map(|v| Page {
            id: s(v, "id").to_owned(),
            title: s(v, "title").to_owned(),
            kind: s(v, "kind").to_owned(),
            ..Default::default()
        })
        .collect();
    let outcomes = outcomes_index(&b);
    if !within.is_empty() {
        let keep: HashSet<String> = b.within(within)?.into_iter().map(String::from).collect();
        b.order.retain(|o| keep.contains(&o.id));
        let order_ref = &b.order;
        b.pages.retain(|p| {
            if p.plan() {
                p.parts.iter().any(|x| keep.contains(x.destination()))
            } else {
                order_ref.iter().any(|o| o.page == p.id)
            }
        });
        let used_refs: HashSet<String> = b
            .pages
            .iter()
            .flat_map(Page::references)
            .map(String::from)
            .collect();
        lib_headers.retain(|v| used_refs.contains(s(v, "id")));
    }
    let gaps = b.gaps();
    let pages: Vec<Value> = b
        .pages
        .iter()
        .filter(|p| !p.plan())
        .map(|p| page_header(&b, p))
        .collect();
    let plans: Vec<Value> = b
        .pages
        .iter()
        .filter(|p| p.plan())
        .map(plan_header)
        .collect();
    let mut findings = crate::review::findings(db, &e).await?;
    if !within.is_empty() {
        let kept_ids: HashSet<&str> = b.pages.iter().map(|p| p.id.as_str()).collect();
        findings.retain(|f| kept_ids.contains(s(f, "page")));
    }
    let mut v = json!({
        "edition": e,
        "types": b.types,
        "gaps": gaps,
        "outcomes": outcomes,
        "findings": findings,
        "pages": pages,
        "plans": plans,
        "library": lib_headers,
    });
    v[crate::order_key(within)] = json!(b.order);
    Ok(v)
}

pub async fn read_pages(db: &mut Db, a: &Value) -> Result<Value> {
    let raw_ids = strings(a, "ids")?;
    let mut ids = Vec::new();
    for id in raw_ids {
        if !id.is_empty() && !ids.iter().any(|x| x == &id) {
            ids.push(id);
        }
    }
    ensure!(!ids.is_empty(), "Supply at least one ID in ids");
    ensure!(
        ids.len() <= 25,
        "Request at most 25 pages at a time (requested {})",
        ids.len()
    );
    let mut pages = Vec::new();
    let mut library = Vec::new();
    let ed_id = s(a, "edition");
    if !ed_id.is_empty() {
        let e = edition(db, ed_id).await?;
        let ed_rows = query_scalar::<_, Json<Page>>(
            "SELECT (to_jsonb(d)-'key'-'edition') || jsonb_build_object(
 'cover',coalesce(d.cover,''),'audio',coalesce(d.audio,''),'links',coalesce((SELECT jsonb_agg(to_jsonb(l)-'document' ORDER BY verb,target)
 FROM document_link l WHERE document=d.key),'[]'))
 FROM document d WHERE edition=$1 AND id=ANY($2)",
        )
        .bind(&e.id)
        .bind(&ids)
        .fetch_all(&mut *db)
        .await?;
        pages.extend(ed_rows.into_iter().map(|x| x.0));
        let found_pages: HashSet<&str> = pages.iter().map(|p| p.id.as_str()).collect();
        let rest: Vec<String> = ids
            .iter()
            .filter(|id| !found_pages.contains(id.as_str()))
            .cloned()
            .collect();
        if !rest.is_empty() {
            if e.frozen {
                let pinned: Vec<Page> =
                    query_scalar::<_, Json<Vec<Page>>>("SELECT pinned FROM edition WHERE id=$1")
                        .bind(&e.id)
                        .fetch_one(&mut *db)
                        .await?
                        .0;
                library.extend(pinned.into_iter().filter(|p| rest.contains(&p.id)));
            } else {
                library.extend(documents(db, None, Some(&[]), &rest).await?);
            }
        }
    } else {
        library.extend(documents(db, None, Some(&[]), &ids).await?);
    }
    let found: HashSet<&str> = pages
        .iter()
        .chain(&library)
        .map(|p| p.id.as_str())
        .collect();
    let missing: Vec<&str> = ids
        .iter()
        .map(String::as_str)
        .filter(|id| !found.contains(*id))
        .collect();
    Ok(json!({
        "pages": pages,
        "library": library,
        "missing": missing,
    }))
}

fn snippet_around(text: &str, needle: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let byte_idx = lower.find(needle)?;
    let prefix_chars = lower[..byte_idx].chars().count();
    let needle_chars = needle.chars().count();
    let chars: Vec<char> = text.chars().collect();
    let start = prefix_chars.saturating_sub(40);
    let end = (prefix_chars + needle_chars + 80).min(chars.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(&chars[start..end]);
    if end < chars.len() {
        out.push('…');
    }
    Some(out.split_whitespace().collect::<Vec<_>>().join(" "))
}

fn search_page(
    p: &Page,
    library: bool,
    placement: Option<&str>,
    title: &str,
    needle: &str,
    hits: &mut Vec<Value>,
) {
    let mut header_text = vec![p.title.as_str(), p.synopsis.as_str()];
    if let Some(prof) = &p.profile {
        header_text.extend([
            prof.aliases.as_str(),
            prof.role.as_str(),
            prof.voice.as_str(),
            prof.era.as_str(),
        ]);
    }
    header_text.extend(p.fields.values().map(String::as_str));
    let joined = header_text.join(" ");
    if let Some(snip) = snippet_around(&joined, needle) {
        hits.push(json!({
            "id": p.id,
            "library": library,
            "kind": p.kind,
            "title": title,
            "placement": placement,
            "snippet": snip,
        }));
    }
    for part in &p.parts {
        let mut text = vec![part.body.as_str(), part.caption(), part.anchor()];
        for bl in part.balloons() {
            text.push(bl.body.as_str());
        }
        let body = text
            .into_iter()
            .filter(|x| !x.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if let Some(snip) = snippet_around(&body, needle) {
            hits.push(json!({
                "id": p.id,
                "library": library,
                "kind": p.kind,
                "title": title,
                "placement": placement,
                "part_id": part.id,
                "speaker": (!part.speaker().is_empty()).then_some(part.speaker()),
                "snippet": snip,
            }));
        }
    }
}

pub async fn search(db: &mut Db, a: &Value) -> Result<Value> {
    let needle = required(a, "query")?.to_lowercase();
    let scope = s(a, "scope");
    ensure!(
        matches!(scope, "" | "all" | "cards" | "library"),
        "Choose scope all, cards or library"
    );
    let kind = s(a, "kind");
    let limit = a["limit"]
        .as_u64()
        .map(|n| n as usize)
        .unwrap_or(25)
        .clamp(1, 50);
    let mut hits = Vec::new();
    let ed_id = s(a, "edition");
    if !ed_id.is_empty() {
        let e = edition(db, ed_id).await?;
        let b = book(db, &e).await?;
        if matches!(scope, "" | "all" | "cards") {
            let mut seen_pages = HashSet::new();
            for o in &b.order {
                if !seen_pages.insert(o.page.as_str()) {
                    continue;
                }
                if let Ok(p) = b.page(&o.page)
                    && (kind.is_empty() || p.kind.eq_ignore_ascii_case(kind))
                {
                    let name = b.name(p);
                    search_page(p, false, Some(&o.id), &name, &needle, &mut hits);
                }
            }
            for p in &b.pages {
                if p.plan() && (kind.is_empty() || p.kind.eq_ignore_ascii_case(kind)) {
                    search_page(p, false, None, &p.title, &needle, &mut hits);
                }
            }
        }
        if matches!(scope, "" | "all" | "library") {
            for p in &b.library {
                if !p.removed && (kind.is_empty() || p.kind.eq_ignore_ascii_case(kind)) {
                    search_page(p, true, None, &p.title, &needle, &mut hits);
                }
            }
        }
    } else {
        let world_id = required(a, "world").context("Supply manuscript, edition or world")?;
        let mut scopes = vec!["*".to_string()];
        if world_id != "general" {
            scopes.push(format!("world={world_id}"));
        }
        let lib = scoped(db, &scopes, &[]).await?;
        for p in &lib {
            if !p.removed && (kind.is_empty() || p.kind.eq_ignore_ascii_case(kind)) {
                search_page(p, true, None, &p.title, &needle, &mut hits);
            }
        }
    }
    let total = hits.len();
    hits.truncate(limit);
    Ok(json!({ "hits": hits, "total": total }))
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
    query("INSERT INTO document(edition,id,version,kind,title,synopsis,notes,cover,subject,removed,scopes,profile,purpose,time,parts,fields,audio)
 SELECT $1,id,version,kind,title,synopsis,notes,nullif(cover,''),subject,removed,scopes,profile,purpose,time,parts,fields,nullif(audio,'')
 FROM jsonb_populate_recordset(null::document,$2)
 ON CONFLICT (edition,id) DO UPDATE SET version=excluded.version,kind=excluded.kind,title=excluded.title,
 synopsis=excluded.synopsis,notes=excluded.notes,cover=excluded.cover,subject=excluded.subject,
 removed=excluded.removed,scopes=excluded.scopes,profile=excluded.profile,purpose=excluded.purpose,time=excluded.time,parts=excluded.parts,fields=excluded.fields,audio=excluded.audio")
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
    let kind_fields: Option<Vec<String>> = query_scalar("SELECT fields FROM kind WHERE name=$1")
        .bind(&p.kind)
        .fetch_optional(&mut *db)
        .await?;
    let Some(allowed_fields) = kind_fields else {
        anyhow::bail!(
            "{} is not a library kind, so {} cannot use it. The studio tool lists kinds, and define_kind adds one.",
            p.kind,
            p.title
        );
    };
    ensure!(
        p.subject.is_empty() && p.audio.is_empty() && p.purpose.is_none(),
        "Link reader entries from the storyboard"
    );
    for key in p.fields.keys() {
        ensure!(
            allowed_fields.contains(key),
            "{} has no field {key}. Declare library fields with define_kind.",
            p.kind
        );
    }
    if let Some(profile) = &p.profile {
        ensure!(
            p.kind == "Character" || (profile.role.is_empty() && profile.voice.is_empty()),
            "Role and voice belong to characters"
        );
        if !profile.importance.is_empty() {
            ensure!(p.kind == "Character", "Importance belongs to characters");
            let tiers = importance(db).await?;
            ensure!(
                tiers.iter().any(|t| s(t, "id") == profile.importance),
                "{} has the unknown importance {}. Use one of: {}. define_importance adds one.",
                p.title,
                profile.importance,
                tiers
                    .iter()
                    .map(|t| s(t, "id"))
                    .collect::<Vec<_>>()
                    .join(", ")
            );
        }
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
                "slot" | "screen" | "beat" | "optional" | "outcome" | "requirement" | "unit"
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
    let mut named = a.clone();
    let mut labels = Value::Null;
    if a["agent"] == true {
        let mut library = names(db, "").await?;
        labels = naming::relabel(
            &mut named,
            &Book::default(),
            &mut library,
            &mut Names::default(),
        )?;
    }
    let a = &named;
    let list = if one {
        json!([a["page"]])
    } else {
        a["pages"].clone()
    };
    let (saved, warnings) = save_references(db, &list).await?;
    let mut out = if one {
        json!(saved[0])
    } else {
        json!({"entries":receipt(&saved),"named":labels})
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
        "expected is {rev}. Use edition.head from read_index."
    );
    Ok(rev)
}
pub fn unchanged(p: &Page, seen: i64) -> Result<()> {
    ensure!(
        p.version <= seen,
        "{} changed. Read the current version before replacing it.",
        p.label()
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
    query("INSERT INTO edition(id,product,name,frozen,head,order_version,pinned) VALUES($1,$2,$3,$4,$5,$5,$6)")
 .bind(&id).bind(&product).bind(name).bind(frozen).bind(head).bind(frozen.then_some(Json(&b.library))).execute(&mut *db).await?;
    for p in &mut b.pages {
        p.version = head;
    }
    persist(db, Some(&id), &b.pages).await?;
    persist_order(db, &id, &b, true).await?;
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
            p.id = naming::id(b, names, &p, s(a, "parent"), s(a, "stage"));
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
                    stage: s(a, "stage").into(),
                    page: p.id.clone(),
                    guard: s(a, "guard").into(),
                },
            );
        }
        changed.push(p);
    }

    Ok(changed)
}

// A stage that takes one kind says what a new card in it is.
fn fill_kinds(b: &Book, changed: &mut [Page]) {
    for i in 0..changed.len() {
        if !changed[i].kind.is_empty() {
            continue;
        }
        let Some(o) = b.order.iter().find(|o| o.page == changed[i].id) else {
            continue;
        };
        // The folder can be new in the same save.
        let folder = b.order.iter().find(|x| x.id == o.parent).map(|x| &x.page);
        let kind = changed
            .iter()
            .chain(&b.pages)
            .find(|p| Some(&p.id) == folder)
            .map(|p| &p.kind);
        let t = b.types.iter().find(|t| Some(&t.name) == kind);
        if let Some([only]) = t.and_then(|t| t.stage(&o.stage)).map(|s| &s.kinds[..]) {
            changed[i].kind = only.clone();
        }
    }
}

/// Add, replace or remove a folder type. A change that would leave a card without a
/// place, or in one that does not take it, is refused.
pub async fn define_folder_type(db: &mut Db, e: &Edition, a: &Value) -> Result<Value> {
    let seen = seen(e, a)?;
    ensure!(!e.frozen, "Branch this milestone to edit its contents");
    ensure!(
        e.order_version <= seen,
        "The storyboard order changed. Read it again before changing its folders."
    );
    let mut b = book(db, e).await?;
    let name = required(a, "name")?;
    let at = b.types.iter().position(|t| t.name == name);
    if a["remove"] == true {
        let at = at.with_context(|| format!("There is no folder type {name}"))?;
        let used = b.pages.iter().filter(|p| p.kind == name).count();
        ensure!(
            used == 0,
            "{used} folders are a {name}. Change them to Sequence first."
        );
        b.types.remove(at);
    } else {
        let t = FolderType {
            name: name.into(),
            fields: strings(a, "fields")?,
            stages: serde_json::from_value(a["stages"].clone())
                .context("Supply stages, each with id, display and kinds")?,
        };
        match at {
            Some(i) => b.types[i] = t,
            None => b.types.push(t),
        }
    }
    b.settle();
    b.validate(&b.kinds(kinds(db).await?))?;
    let rev = token(db).await?;
    persist_order(db, &e.id, &b, true).await?;
    query("UPDATE edition SET head=$2,order_version=$2 WHERE id=$1")
        .bind(&e.id)
        .bind(rev)
        .execute(db)
        .await?;
    Ok(json!({"edition":e.id,"head":rev,"folder_types":b.types,"gaps":b.gaps()}))
}

/// Link the beats a card shows, keep the beats that a removed plan shared, and drop
/// links to what the save removed. Returns the plans this changed and what they lost.
fn link_plans(
    b: &mut Book,
    a: &Value,
    touched: &[String],
    orphans: Vec<Part>,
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
    relinked.extend(b.rehome(orphans, rev));
    let (unlinked, lost) = b.unlink(touched, rev);
    relinked.extend(unlinked);
    let plans: Vec<Page> = b
        .pages
        .iter()
        .filter(|p| relinked.contains(&p.id) && !touched.contains(&p.id))
        .cloned()
        .collect();
    Ok((plans, lost))
}

/// Beats this save wrote that say nothing led to them, for the agent who knows why.
fn uncaused(b: &Book, was: &Book, touched: &[String]) -> Option<String> {
    let before: HashMap<&str, &str> = was
        .pages
        .iter()
        .filter(|p| p.threaded())
        .flat_map(|p| p.parts.iter().map(|x| (x.id.as_str(), x.body.as_str())))
        .collect();
    let list: Vec<_> = b
        .uncaused()
        .into_iter()
        .filter(|(p, x)| {
            touched.contains(&p.id) && before.get(x.id.as_str()) != Some(&x.body.as_str())
        })
        .map(|(p, x)| format!("{} in {}", x.id, p.title))
        .collect();
    (!list.is_empty()).then(|| {
        format!(
            "Nothing is said to have led to: {}. Set because on each to the ID of the earlier beat that caused it, in any thread. If nothing in the story did, ask whether the beat belongs, or leave it.",
            list.join("; ")
        )
    })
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
/// A save from an agent. The studio names what is new, and a title has to name
/// something. People type titles a letter at a time, so the workbench is not checked.
pub async fn write_as_agent(db: &mut Db, e: &Edition, a: &Value, op: &str) -> Result<Value> {
    if op == "revise_passage" {
        return write(db, e, a, op).await;
    }
    let mut a = a.clone();
    let was = book(db, e).await?;
    let mut library = names(db, "").await?;
    let mut cards = names(db, &e.product).await?;
    let named = naming::relabel(&mut a, &was, &mut library, &mut cards)?;
    let mut out = write(db, e, &a, op).await?;
    let e = edition(db, &e.id).await?;
    book(db, &e).await?.check_titles(&was)?;
    out["named"] = named;
    Ok(out)
}
async fn advance(
    db: &mut Db,
    e: &Edition,
    b: &Book,
    moved: bool,
    folders: bool,
    rev: i64,
) -> Result<()> {
    if moved || folders {
        persist_order(db, &e.id, b, false).await?;
    }
    query("UPDATE edition SET head=$2,order_version=CASE WHEN $3 THEN $2 ELSE order_version END WHERE id=$1")
        .bind(&e.id)
        .bind(rev)
        .bind(moved)
        .execute(db)
        .await?;
    Ok(())
}
pub async fn save(db: &mut Db, e: &Edition, a: &Value, op: &str) -> Result<Value> {
    if op == "define_folder_type" {
        define_folder_type(db, e, a).await
    } else if a["agent"] == true {
        write_as_agent(db, e, a, op).await
    } else {
        write(db, e, a, op).await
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
    let was = (a["agent"] == true).then(|| b.clone());
    let known: HashSet<String> = b.unmet().into_iter().map(|u| u.key).collect();
    let mut names = names_for(db, e, a).await?;
    let mut changed = edits(&mut b, e, a, op, seen, &mut names)?;
    fill_kinds(&b, &mut changed);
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
    let orphans: Vec<Part> = b
        .pages
        .iter()
        .filter(|p| p.threaded() && removed.contains(&p.id))
        .flat_map(|p| p.parts.iter().cloned())
        .collect();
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
    let (plans, lost) = link_plans(&mut b, a, &touched, orphans, rev)?;
    b.settle();
    // The cards need not be sent again just because their stages now name them.
    warnings.extend(was.as_ref().and_then(|was| uncaused(&b, was, &touched)));
    for mut p in was.map(|was| b.renamed(&was)).unwrap_or_default() {
        if !touched.contains(&p.id) {
            unchanged(&p, seen)?;
            touched.push(p.id.clone());
        }
        p.version = rev;
        b.pages.retain(|x| x.id != p.id);
        b.pages.push(p);
    }
    b.validate(&b.kinds(kinds(db).await?))?;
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
    // A folder can also change type, which its places record.
    let folders = saved.iter().any(|p| b.folder(p));
    advance(db, e, &b, b.order != before, folders, rev).await?;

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
