use crate::{model::*, store::*};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sqlx::{query, query_scalar, types::Json};

pub const GUIDE: &str = "Writing guide";

pub async fn list(db: &mut Db) -> Result<Vec<Value>> {
    Ok(
        query_scalar::<_, Json<Value>>("SELECT to_json(w) FROM world w ORDER BY title,id")
            .fetch_all(db)
            .await?
            .into_iter()
            .map(|x| x.0)
            .collect(),
    )
}
async fn create(db: &mut Db, a: &Value) -> Result<Value> {
    let known: Vec<String> = query_scalar("SELECT id FROM world UNION SELECT 'general'")
        .fetch_all(&mut *db)
        .await?;
    let id = free(&slug(s(a, "title"), 12, "world"), |x| {
        known.iter().any(|k| k == x)
    });
    query("INSERT INTO world(id,title) VALUES($1,$2)")
        .bind(&id)
        .bind(required(a, "title")?)
        .execute(db)
        .await?;
    Ok(json!({"world":id}))
}
async fn find(db: &mut Db, id: &str) -> Result<Value> {
    list(db)
        .await?
        .into_iter()
        .find(|w| w["id"] == id)
        .context("Choose an existing world")
}
pub async fn available(db: &mut Db, id: &str) -> Result<()> {
    ensure!(
        find(db, id).await?["removed"] == false,
        "Restore this world first"
    );
    Ok(())
}
fn title(a: &Value) -> Result<Option<&str>> {
    if a["title"].is_null() {
        Ok(None)
    } else {
        required(a, "title").map(Some)
    }
}
async fn update(db: &mut Db, a: &Value) -> Result<Value> {
    let id = required(a, "world")?;
    find(db, id).await?;
    let title = title(a)?;
    let removed = a["removed"].as_bool();
    if removed == Some(true) {
        let used: bool =
            query_scalar("SELECT EXISTS(SELECT FROM product WHERE world=$1 AND NOT removed)")
                .bind(id)
                .fetch_one(&mut *db)
                .await?;
        ensure!(!used, "Move or delete the manuscripts in this world first");
    }
    query("UPDATE world SET title=coalesce($2,title),removed=coalesce($3,removed) WHERE id=$1")
        .bind(id)
        .bind(title)
        .bind(removed)
        .execute(&mut *db)
        .await?;
    find(db, id).await
}
async fn update_manuscript(db: &mut Db, a: &Value) -> Result<Value> {
    let id = required(a, "manuscript")?;
    let title = title(a)?;
    let removed = a["removed"].as_bool();
    let current: String = query_scalar("SELECT world FROM product WHERE id=$1")
        .bind(id)
        .fetch_optional(&mut *db)
        .await?
        .context("Choose an existing manuscript")?;
    let world = if s(a, "world").is_empty() {
        current.as_str()
    } else {
        s(a, "world")
    };
    if world != current || removed == Some(false) {
        available(db, world).await?;
    }
    query("UPDATE product SET title=coalesce($2,title),world=$3,removed=coalesce($4,removed) WHERE id=$1")
        .bind(id)
        .bind(title)
        .bind(world)
        .bind(removed)
        .execute(&mut *db)
        .await?;
    Ok(json!({"manuscript":id,"world":world}))
}
// Knowledge that belongs to a world as a whole, or to everything for "general".
async fn knowledge(db: &mut Db, id: &str) -> Result<Book> {
    let mut scopes = vec!["*".to_string()];
    if id != "general" {
        find(db, id).await?;
        scopes.push(format!("world={id}"))
    }
    Ok(Book {
        library: scoped(db, &scopes, &[]).await?,
        ..Default::default()
    })
}
/// Library entry headers that match a request. Never returns full article bodies.
pub fn entries(library: &[Page], a: &Value) -> Value {
    let (query, kind) = (s(a, "query"), s(a, "kind"));
    let limit = a["limit"].as_u64().map(|n| n as usize);
    let iter = library
        .iter()
        .filter(|p| kind.is_empty() || p.kind.eq_ignore_ascii_case(kind))
        .filter(|p| p.matches(query))
        .map(entry_header);
    match limit {
        Some(n) => iter.take(n).collect(),
        None => iter.collect(),
    }
}
pub async fn read(db: &mut Db, a: &Value) -> Result<Value> {
    let id = required(a, "world")?;
    let world = if id == "general" {
        json!({"id":"general","title":"General"})
    } else {
        find(db, id).await?
    };
    let manuscripts: Vec<Json<Value>> = query_scalar(
        "SELECT json_build_object('manuscript',id,'title',title) FROM product WHERE world=$1 AND NOT removed ORDER BY title",
    )
    .bind(id)
    .fetch_all(&mut *db)
    .await?;
    let library = if s(a, "query").is_empty() {
        let mut scopes = vec!["*".to_string()];
        if id != "general" {
            scopes.push(format!("world={id}"));
        }
        let kind = s(a, "kind");
        let limit = a["limit"].as_u64().map(|n| n as usize);
        let rows = library_headers_scoped(db, &scopes, &[]).await?;
        let iter = rows
            .into_iter()
            .filter(|v| kind.is_empty() || s(v, "kind").eq_ignore_ascii_case(kind));
        match limit {
            Some(n) => json!(iter.take(n).collect::<Vec<_>>()),
            None => json!(iter.collect::<Vec<_>>()),
        }
    } else {
        let book = knowledge(db, id).await?;
        entries(&book.library, a)
    };
    Ok(json!({"world":world,"manuscripts":manuscripts,"library":library}))
}
pub fn guide_scope(p: &Page, product: &str, world: &str) -> Option<(u8, &'static str)> {
    if p.kind != GUIDE || p.removed {
        return None;
    }
    if p.scopes.iter().any(|g| g == "*") {
        Some((2, "general"))
    } else if p.scopes.contains(&format!("product={product}")) {
        Some((0, "manuscript"))
    } else if p.scopes.contains(&format!("world={world}")) {
        Some((1, "world"))
    } else {
        None
    }
}
// Writers author guides as library entries. The nearest advice comes first, so a
// manuscript's own guide is read before the general one it refines.
async fn guides(db: &mut Db, a: &Value) -> Result<Value> {
    let (b, product, world) = if s(a, "edition").is_empty() {
        let id = required(a, "world").context("Supply manuscript, edition or world")?;
        (knowledge(db, id).await?, String::new(), id.to_string())
    } else {
        let e = edition(db, s(a, "edition")).await?;
        (book(db, &e).await?, e.product, e.world)
    };
    let mut found: Vec<_> = b
        .library
        .iter()
        .filter_map(|p| guide_scope(p, &product, &world).map(|scope| (p, scope)))
        .filter(|(p, _)| p.matches(s(a, "query")))
        .map(|(p, scope)| {
            let text = p
                .parts
                .iter()
                .filter(|x| x.kind() != "note" && !x.body.trim().is_empty())
                .map(|x| match x.kind() {
                    "heading" => format!("## {}", x.body),
                    _ => x.body.clone(),
                })
                .collect::<Vec<_>>()
                .join("\n\n");
            (p, scope, text)
        })
        .collect();
    found.sort_by_key(|(p, scope, _)| (scope.0, p.title.to_lowercase()));
    Ok(json!(
        found
            .iter()
            .map(|(p,scope, text)| json!({"id":p.id,"version":p.version,"title":p.title,"use_when":p.synopsis,"applies_to":scope.1,"text":text}))
            .collect::<Vec<_>>()
    ))
}

pub async fn run(db: &mut Db, name: &str, a: &Value) -> Result<Value> {
    match name {
        "create_world" => create(db, a).await,
        "update_world" => update(db, a).await,
        "update_manuscript" => update_manuscript(db, a).await,
        "read_world" => read(db, a).await,
        _ => guides(db, a).await,
    }
}
