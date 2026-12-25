mod export;
use yarnomancy::{model, naming};
mod analysis;
mod composition;
mod reading;
mod reference;
mod review;
mod store;
mod tools;
mod world;
use anyhow::{Context, Result, ensure};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use model::*;
use serde_json::{Value, json};
use sqlx::{PgPool, postgres::PgPoolOptions, query, query_scalar};
use std::{env, net::Ipv4Addr, sync::Arc};
use store::*;

use tower_http::services::ServeDir;

struct App {
    pool: PgPool,
    origin: Option<axum::http::HeaderValue>,
    art: Option<(aws_sdk_s3::Client, String)>,
    bind: Ipv4Addr,
}
type Shared = Arc<App>;

const RDS_CA_BUNDLE: &[u8] = include_bytes!("../certs/rds-global-bundle.pem");

// Ahara's ALB validates both web and agent tokens. Use the forwarded identity
// for attribution on the shared studio, including calls made through an API key.
#[derive(Clone)]
struct Actor(Option<String>);
fn ahara_account(req: &Request) -> Option<String> {
    use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
    let jwt = req.headers().get(header::AUTHORIZATION)?.to_str().ok()?;
    let claims: Value =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(jwt.split('.').nth(1)?).ok()?).ok()?;
    let sub = claims["sub"].as_str()?.trim();
    if sub.is_empty() {
        return None;
    }
    Some(
        claims["username"]
            .as_str()
            .filter(|x| !x.trim().is_empty())
            .unwrap_or(sub)
            .to_owned(),
    )
}
async fn read_art(app: &App, a: &Value) -> Result<Value> {
    use base64::{Engine, prelude::BASE64_STANDARD};
    let (mut mime, mut data) = review::asset(app, required(a, "id")?).await?;
    ensure!(mime.starts_with("image/"), "Select an image");
    if let Some(crop) = a.get("crop") {
        let crop: Vec<i32> = serde_json::from_value(crop.clone())?;
        if !crop.is_empty() {
            data = review::crop_image(&data, &crop)?;
            mime = "image/jpeg".into();
        }
    }
    if app.origin.is_some() && data.len() > 600_000 {
        data = review::crop_image(&data, &[])?;
        mime = "image/jpeg".into();
    }
    Ok(json!({"mime":mime,"base64":BASE64_STANDARD.encode(data)}))
}
async fn run(app: &App, name: &str, a: &Value, client: &str, actor: Actor) -> Result<Value> {
    if name == "export_campaign" {
        return export::chunk(app, a).await;
    }
    if name == "export_manuscript" {
        return export::manuscript_chunk(app, a).await;
    }
    if name == "read_manual" {
        return tools::manual(s(a, "topic"));
    }
    ensure!(
        a["at"].is_null(),
        "Choose an edition by ID instead of an autosave"
    );
    let author = if s(a, "author").trim().is_empty() {
        client
    } else {
        s(a, "author")
    };
    if name == "stage_art" {
        return review::stage(app, num(a, "size")).await;
    }
    if matches!(name, "upload_art" | "upload_audio") {
        return review::upload(app, a, name == "upload_audio").await;
    }
    if name == "read_art" {
        return read_art(app, a).await;
    }
    let mut db = app.pool.begin().await?;
    let edition_write = matches!(
        name,
        "write_card"
            | "revise_passage"
            | "arrange_storyboard"
            | "define_folder_type"
            | "comment_on_story"
            | "reply_to_finding"
            | "start_reading"
            | "continue_reading"
    ) && a["references"].is_null();
    if tools::read_only(name) {
        query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            .execute(&mut *db)
            .await?;
    } else if edition_write {
        // Concurrent manuscripts may edit independently. Library changes need
        // a stable view of the whole studio while checking cross-links.
        query("SELECT pg_advisory_xact_lock_shared(5604821)")
            .execute(&mut *db)
            .await?;
    } else {
        query("SELECT pg_advisory_xact_lock(5604821)")
            .execute(&mut *db)
            .await?;
    }
    // Comments can be read across editions. Everything else works on one.
    let scoped;
    let a = if s(a, "manuscript").is_empty()
        || matches!(name, "update_manuscript" | "read_review_findings")
    {
        a
    } else {
        scoped = in_manuscript(&mut db, a).await?;
        &scoped
    };
    if edition_write {
        query("SELECT id FROM edition WHERE id=$1 FOR UPDATE")
            .bind(s(a, "edition"))
            .execute(&mut *db)
            .await?;
    }
    let byline = actor.0.map(|account| format!("{author} · {account}"));
    let mut result = dispatch(&mut db, name, a, byline.as_deref().unwrap_or(author)).await?;
    if a["preview"] == true {
        db.rollback().await?;
        preview(&mut result);
    } else {
        db.commit().await?;
    }
    Ok(result)
}

fn preview(result: &mut Value) {
    // Nothing here was saved, so leave out what a later save would refer to.
    if let Some(out) = result.as_object_mut() {
        out.remove("head");
        out.remove("version");
        for list in ["pages", "references", "entries"] {
            for page in out
                .get_mut(list)
                .and_then(Value::as_array_mut)
                .into_iter()
                .flatten()
            {
                page.as_object_mut().map(|p| p.remove("version"));
            }
        }
        out.insert("preview".into(), json!(true));
        out.insert(
                "note".into(),
                json!("Nothing was saved. IDs you supplied will stay the same. IDs you left out are assigned again when you save."),
            );
    }
}

async fn api(
    State(app): State<Shared>,
    Path(op): Path<String>,
    axum::Extension(actor): axum::Extension<Actor>,
    Json(a): Json<Value>,
) -> Response {
    match run(&app, &op, &a, "Writer", actor).await {
        Ok(v) => Json(v).into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"error":err.to_string()})),
        )
            .into_response(),
    }
}
async fn asset(State(app): State<Shared>, Path(id): Path<String>) -> Response {
    if let Some((s3, bucket)) = &app.art {
        let Ok(Some(key)) =
            query_scalar::<_, String>("SELECT coalesce(key,id) FROM asset WHERE id=$1")
                .bind(&id)
                .fetch_optional(&app.pool)
                .await
        else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Ok(config) = review::expiry() else {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        };
        return match s3
            .get_object()
            .bucket(bucket)
            .key(key)
            .presigned(config)
            .await
        {
            Ok(req) => Json(json!({"url": req.uri()})).into_response(),
            Err(_) => StatusCode::BAD_GATEWAY.into_response(),
        };
    }
    match review::asset(&app, &id).await {
        Ok((mime, data)) => ([(header::CONTENT_TYPE, mime)], data).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}
async fn check(State(app): State<Shared>, mut req: Request, next: Next) -> Response {
    if let Some(origin) = &app.origin {
        // The shared ALB authenticates all routed requests. OPTIONS is served
        // by the platform preflight Lambda.
        let mut response = if let Some(account) = ahara_account(&req) {
            req.extensions_mut().insert(Actor(Some(account)));
            next.run(req).await
        } else {
            StatusCode::UNAUTHORIZED.into_response()
        };
        response
            .headers_mut()
            .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin.clone());
        return response;
    } else {
        let host = req
            .headers()
            .get(header::HOST)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        let name = host.split(':').next().unwrap_or_default();
        if !(name.parse::<Ipv4Addr>() == Ok(app.bind)
            || app.bind.is_loopback() && name == "localhost")
        {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    req.extensions_mut().insert(Actor(None));
    next.run(req).await
}
#[tokio::main]
async fn main() -> Result<()> {
    let lambda = env::var_os("AWS_LAMBDA_RUNTIME_API").is_some();
    let origin = if lambda {
        Some(env::var("APP_BASE_URL")?.parse()?)
    } else {
        None
    };
    let pool = if lambda && env::var_os("DATABASE_URL").is_none() {
        let options = sqlx::postgres::PgConnectOptions::new()
            .host(&env::var("DB_HOST")?)
            .port(env::var("DB_PORT")?.parse()?)
            .database(&env::var("DB_NAME")?)
            .username(&env::var("DB_USERNAME")?)
            .password(&env::var("DB_PASSWORD")?)
            .ssl_mode(sqlx::postgres::PgSslMode::VerifyFull)
            .ssl_root_cert_from_pem(RDS_CA_BUNDLE.to_vec());
        PgPoolOptions::new()
            .max_connections(2)
            .connect_with(options)
            .await?
    } else {
        let pool = PgPoolOptions::new()
            .max_connections(8)
            .connect(&env::var("DATABASE_URL")?)
            .await?;
        let mut tx = pool.begin().await?;
        query("SELECT pg_advisory_xact_lock(5604821)")
            .execute(&mut *tx)
            .await?;
        if !query_scalar::<_, bool>("SELECT to_regclass('document') IS NOT NULL")
            .fetch_one(&mut *tx)
            .await?
        {
            for migration in [
                include_str!("../db/migrations/001_studio.sql"),
                include_str!("../db/migrations/002_composition.sql"),
                include_str!("../db/migrations/003_removed.sql"),
                include_str!("../db/migrations/004_worlds.sql"),
                include_str!("../db/migrations/005_working_pages.sql"),
            ] {
                sqlx::raw_sql(migration).execute(&mut *tx).await?;
            }
        }
        if !query_scalar::<_, bool>("SELECT to_regclass('page_kind') IS NOT NULL")
            .fetch_one(&mut *tx)
            .await?
        {
            sqlx::raw_sql(include_str!("../db/migrations/006_page_kinds.sql"))
                .execute(&mut *tx)
                .await?;
        }
        if !query_scalar::<_, bool>("SELECT to_regclass('reading') IS NOT NULL")
            .fetch_one(&mut *tx)
            .await?
        {
            sqlx::raw_sql(include_str!("../db/migrations/007_readings.sql"))
                .execute(&mut *tx)
                .await?;
        }
        if !query_scalar::<_,bool>("SELECT EXISTS (SELECT FROM pg_attribute WHERE attrelid='reading'::regclass AND attname='performance' AND NOT attisdropped)").fetch_one(&mut *tx).await? {
            sqlx::raw_sql(include_str!("../db/migrations/008_experience_readings.sql")).execute(&mut *tx).await?;
        }
        if !query_scalar::<_, bool>("SELECT to_regclass('renamed') IS NOT NULL")
            .fetch_one(&mut *tx)
            .await?
        {
            sqlx::raw_sql(include_str!("../db/migrations/009_slugs.sql"))
                .execute(&mut *tx)
                .await?;
        }
        if !query_scalar::<_, bool>("SELECT to_regclass('folder_type') IS NOT NULL")
            .fetch_one(&mut *tx)
            .await?
        {
            sqlx::raw_sql(include_str!("../db/migrations/010_folders.sql"))
                .execute(&mut *tx)
                .await?;
        }
        if !query_scalar::<_, bool>(
            "SELECT EXISTS (SELECT FROM pg_attribute WHERE attrelid='document'::regclass AND attname='time' AND NOT attisdropped)",
        )
        .fetch_one(&mut *tx)
        .await?
        {
            sqlx::raw_sql(include_str!("../db/migrations/011_narrative_extensions.sql"))
                .execute(&mut *tx)
                .await?;
        }
        if !query_scalar::<_, bool>("SELECT to_regclass('importance') IS NOT NULL")
            .fetch_one(&mut *tx)
            .await?
        {
            sqlx::raw_sql(include_str!("../db/migrations/012_importance.sql"))
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        pool
    };
    let art = if let Ok(bucket) = env::var("ASSET_BUCKET") {
        Some((
            aws_sdk_s3::Client::new(
                &aws_config::load_defaults(aws_config::BehaviorVersion::latest()).await,
            ),
            bucket,
        ))
    } else {
        ensure!(!lambda, "Lambda requires ASSET_BUCKET");
        None
    };
    let bind: Ipv4Addr = env::var("BIND_ADDR")
        .unwrap_or_else(|_| "127.0.0.1".into())
        .parse()?;
    ensure!(
        bind.is_loopback() || bind.is_private(),
        "Bind to a private LAN or loopback address"
    );
    let state = Arc::new(App {
        pool,
        origin,
        art,
        bind,
    });
    let router = Router::new()
        .route("/api/{op}", post(api))
        .route("/assets/{id}", get(asset))
        .route("/mcp", post(tools::rpc))
        .layer(DefaultBodyLimit::max(if lambda {
            768 * 1024
        } else {
            5_500_000
        }))
        .route_layer(middleware::from_fn_with_state(state.clone(), check))
        .with_state(state);
    if lambda {
        lambda_http::run(router)
            .await
            .map_err(|e| anyhow::anyhow!(e.to_string()))?;
    } else {
        let port: u16 = env::var("PORT")
            .unwrap_or_else(|_| "26004".into())
            .parse()?;
        let listener = tokio::net::TcpListener::bind((bind, port)).await?;
        println!("Yarnomancy http://{}", listener.local_addr()?);
        axum::serve(listener, router.fallback_service(ServeDir::new("web/dist"))).await?;
    }
    Ok(())
}

async fn find_entries(db: &mut Db, a: &Value) -> Result<Value> {
    let mut items = if s(a, "edition").is_empty() {
        library(db).await?
    } else {
        let e = edition(db, s(a, "edition")).await?;
        book(db, &e).await?.library
    };
    items.retain(|x| !x.removed);
    Ok(world::entries(&items, a))
}
async fn define(db: &mut Db, a: &Value, op: &str) -> Result<Value> {
    if op == "define_kind" {
        let name = required(a, "name")?;
        let has_fields = !a["fields"].is_null();
        let fields = strings(a, "fields")?;
        let mut unique = std::collections::HashSet::new();
        ensure!(
            fields
                .iter()
                .all(|f| !f.is_empty() && f.trim() == f && unique.insert(f.to_lowercase())),
            "Give every field a distinct, non-empty label"
        );
        let exists: bool = query_scalar("SELECT EXISTS(SELECT FROM kind WHERE name=$1)")
            .bind(name)
            .fetch_one(&mut *db)
            .await?;
        if exists {
            ensure!(has_fields, "{name} is already a kind");
            let stray: Option<String> = query_scalar(
                "SELECT k FROM document d, jsonb_object_keys(d.fields) k WHERE d.edition IS NULL AND d.kind=$1 AND NOT (k = ANY($2)) LIMIT 1",
            )
            .bind(name)
            .bind(&fields)
            .fetch_optional(&mut *db)
            .await?;
            if let Some(k) = stray {
                anyhow::bail!("Entries of kind {name} still use the field {k}");
            }
            query("UPDATE kind SET fields=$2 WHERE name=$1")
                .bind(name)
                .bind(&fields)
                .execute(&mut *db)
                .await?;
            return Ok(json!({"kind":name,"fields":fields}));
        }
        query("INSERT INTO kind(name,fields) VALUES($1,$2)")
            .bind(name)
            .bind(&fields)
            .execute(&mut *db)
            .await?;
        return Ok(json!({"kind":name,"fields":fields}));
    }

    let name = required(a, "name")?;
    let kinds: Vec<String> = query_scalar("SELECT name FROM kind ORDER BY name")
        .fetch_all(&mut *db)
        .await?;
    for kind in [s(a, "source"), s(a, "target")] {
        ensure!(
            kind.is_empty() || kinds.iter().any(|k| k == kind),
            "Unknown kind {kind}. Kinds: {}",
            kinds.join(", ")
        );
    }
    let made =
        query("INSERT INTO relation VALUES($1,NULLIF($2,''),NULLIF($3,'')) ON CONFLICT DO NOTHING")
            .bind(name)
            .bind(s(a, "source"))
            .bind(s(a, "target"))
            .execute(&mut *db)
            .await?;
    ensure!(
        made.rows_affected() == 1,
        "{name} is already a relationship"
    );
    Ok(json!({"relationship":name,"source":a["source"],"target":a["target"]}))
}
async fn dispatch(db: &mut Db, name: &str, a: &Value, author: &str) -> Result<Value> {
    Ok(match name {
        "studio" => catalog(db).await?,
        "read_page_kinds" => page_kinds(&kinds(db).await?, s(a, "kind"))?,
        "define_page_kind" => define_page_kind(db, a).await?,
        "create_world" | "update_world" | "update_manuscript" | "read_world" | "read_guides" => {
            world::run(db, name, a).await?
        }
        "start_manuscript" | "branch_edition" | "freeze_milestone" => create(db, a, name).await?,
        "write_reference" => write_reference(db, a).await?,
        "read_library" => find_entries(db, a).await?,
        "read_review_findings" => json!(review::search(db, a).await?),
        "continue_reading" => reading::proceed(db, a, author).await?,
        "define_kind" | "define_relationship" => define(db, a, name).await?,
        "define_importance" => define_importance(db, a).await?,
        _ => {
            let e = edition(
                db,
                required(a, "edition")
                    .context("Supply manuscript, or edition for a particular version")?,
            )
            .await?;
            match name {
                "write_card" | "arrange_storyboard" | "revise_passage" | "define_folder_type" => {
                    save(db, &e, a, name).await?
                }
                "read_character" | "read_world_entry" | "read_journal" => {
                    let b = book(db, &e).await?;
                    if name == "read_journal" {
                        reference::journal(&b, a)?
                    } else {
                        let mut out =
                            reference::inspect(&b, required(a, "id")?, name == "read_character")?;
                        out["head"] = json!(e.head);
                        out
                    }
                }
                "compare_exchange" => composition::compare(db, &e, a).await?,
                "read_discoveries" => json!(composition::discoveries(&book(db, &e).await?, a)?),
                "read_story" => composition::text(&book(db, &e).await?, &e, s(a, "within"))?,
                "check_story" | "follow_choice" | "start_reading" | "read_readings" => {
                    reading::run(db, &e, a, name).await?
                }
                "read_plans" => composition::story(&book(db, &e).await?, a)?,
                "comment_on_story" | "reply_to_finding" => {
                    review::discuss(db, &e, a, author, name).await?
                }
                "read_edition" | "read_storyboard" | "prepare_scene" | "read_experience" => {
                    read_view(db, &e, name, a).await?
                }
                _ => anyhow::bail!("Unknown operation {name}"),
            }
        }
    })
}
/// Keep one part of the story, the plans that use it and the entries it names.
fn narrow(b: &mut Book, within: &str) -> Result<()> {
    if within.is_empty() {
        return Ok(());
    }
    let keep: Vec<String> = b.within(within)?.into_iter().map(String::from).collect();
    b.order.retain(|o| keep.contains(&o.id));
    let order = &b.order;
    b.pages.retain(|p| {
        if p.plan() {
            p.parts
                .iter()
                .any(|x| keep.iter().any(|id| id == x.destination()))
        } else {
            order.iter().any(|o| o.page == p.id)
        }
    });
    let pages = &b.pages;
    b.library
        .retain(|x| pages.iter().any(|p| p.references().any(|r| r == x.id)));
    Ok(())
}
// Saving a partial order would remove everything else, so it has another name.
pub fn order_key(within: &str) -> &'static str {
    if within.is_empty() {
        "order"
    } else {
        "placements"
    }
}
async fn read_view(db: &mut Db, e: &Edition, name: &str, a: &Value) -> Result<Value> {
    if name == "read_storyboard" {
        return storyboard(db, e, s(a, "within")).await;
    }
    let mut b = book(db, e).await?;
    Ok(match name {
        "read_experience" if !s(a, "experience").is_empty() => {
            json!(composition::experience(&b, a)?)
        }
        "read_experience" => json!(composition::reading(&b, a)?),
        "prepare_scene" => {
            let n = b
                .order
                .iter()
                .position(|p| p.id == s(a, "placement"))
                .context("Select a scene placement")?;
            let page = b.page(&b.order[n].page)?;
            let nearby = |forward| {
                b.neighbors(n, forward)
                    .into_iter()
                    .map(|p| {
                        let terms = b.conditions(p).join(" ");
                        Ok(json!({"placement":p.id,"only_if":terms,"page":b.page(&p.page)?}))
                    })
                    .collect::<Result<Vec<_>>>()
            };
            let (before, after) = (nearby(false)?, nearby(true)?);
            let folder = if b.order[n].parent.is_empty() {
                None
            } else {
                b.order
                    .iter()
                    .find(|o| o.id == b.order[n].parent)
                    .map(|o| {
                        let fp = b.page(&o.page)?;
                        Ok::<_, anyhow::Error>(json!({
                            "placement": o.id,
                            "page_id": fp.id,
                            "kind": fp.kind,
                            "title": fp.title,
                            "synopsis": fp.synopsis,
                            "fields": fp.fields
                        }))
                    })
                    .transpose()?
            };
            let gameplay_places = b.gameplay_for(&b.order[n].id);
            let gameplay: Vec<Value> = gameplay_places
                .iter()
                .map(|o| {
                    Ok(json!({
                        "placement": o.id,
                        "only_if": b.conditions(o).join(" "),
                        "page": b.page(&o.page)?
                    }))
                })
                .collect::<Result<Vec<_>>>()?;
            let mut ref_ids: std::collections::HashSet<&str> = page.references().collect();
            for o in &gameplay_places {
                if let Ok(gp) = b.page(&o.page) {
                    ref_ids.extend(gp.references());
                }
            }
            let refs = b
                .library
                .iter()
                .filter(|x| {
                    let guide = world::guide_scope(x, &e.product, &e.world).is_some();
                    if guide {
                        a["guides"] != false
                    } else {
                        ref_ids.contains(x.id.as_str())
                    }
                })
                .collect::<Vec<_>>();
            let comments = review::findings(db, e)
                .await?
                .into_iter()
                .filter(|x| x["page"] == page.id)
                .collect::<Vec<_>>();
            let uses = b
                .pages
                .iter()
                .filter(|p| {
                    p.parts
                        .iter()
                        .any(|part| part.destination() == b.order[n].id)
                })
                .collect::<Vec<_>>();
            json!({"edition":e,"placement":b.order[n],"page":page,"folder":folder,"gameplay":gameplay,"used_by":uses,"only_if":b.conditions(&b.order[n]).join(" "),"before":before,"after":after,"knowledge":analysis::before(&b, n),"references":refs,"findings":comments})
        }
        _ => {
            let view = s(a, "view");
            ensure!(
                matches!(view, "" | "editorial" | "manuscript" | "continuity"),
                "Choose manuscript, continuity or editorial"
            );
            let editorial = matches!(view, "" | "editorial");
            let within = s(a, "within");
            narrow(&mut b, within)?;
            if view == "manuscript" {
                let hidden: std::collections::HashSet<String> = b
                    .pages
                    .iter()
                    .filter(|p| p.plan() || b.is_gameplay(p))
                    .map(|p| p.id.clone())
                    .collect();
                b.pages.retain(|p| !hidden.contains(&p.id));
                b.order.retain(|o| !hidden.contains(&o.page));
            }
            if !editorial {
                b.forget_removed();
                for page in &mut b.pages {
                    page.notes.clear();
                    page.synopsis.clear();
                    page.purpose = None;
                    page.parts.retain(|part| part.kind() != "note");
                }
            }
            let mut v = json!({"edition":e,"book":b});
            if !within.is_empty() {
                v["book"]["order"].take();
                v["book"][order_key(within)] = json!(b.order);
            }
            if view == "manuscript" {
                v["book"]["library"] = json!(
                    b.library
                        .iter()
                        .filter(|p| p.kind == "Character")
                        .map(|p| json!({"id":p.id,"title":p.title}))
                        .collect::<Vec<_>>()
                );
            }
            if editorial {
                let mut comments = review::findings(db, e).await?;
                comments.retain(|f| within.is_empty() || b.pages.iter().any(|p| f["page"] == p.id));
                v["findings"] = json!(comments);
            }
            v
        }
    })
}
