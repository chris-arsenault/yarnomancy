mod model;
mod review;
mod store;
mod tools;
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
use sqlx::{PgPool, postgres::PgPoolOptions, query};
use std::{env, sync::Arc};
use store::*;
use subtle::ConstantTimeEq;
use tower_http::services::ServeDir;

struct App {
    pool: PgPool,
    token: Option<String>,
    art: Option<(aws_sdk_s3::Client, String)>,
    ai: tokio::sync::OnceCell<aws_sdk_bedrockruntime::Client>,
    http: reqwest::Client,
}
type Shared = Arc<App>;

async fn run(app: &App, name: &str, a: &Value, client: &str) -> Result<Value> {
    let author = if s(a, "author").trim().is_empty() {
        client
    } else {
        s(a, "author")
    };
    if name == "upload_art" {
        return review::upload(app, a).await;
    }
    if name == "ask_editor" {
        return review::ask(app, a, author).await;
    }
    if name == "read_art" {
        use base64::{Engine, prelude::BASE64_STANDARD};
        let (mime, data) = review::asset(app, required(a, "id")?).await?;
        return Ok(json!({"mime":mime,"base64":BASE64_STANDARD.encode(data)}));
    }
    let mut db = app.pool.begin().await?;
    if matches!(
        name,
        "studio"
            | "read_edition"
            | "read_library"
            | "read_review_findings"
            | "prepare_scene"
            | "read_experience"
            | "read_history"
            | "read_storyboard"
    ) {
        query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            .execute(&mut *db)
            .await?;
    } else {
        query("SELECT pg_advisory_xact_lock(5604821)")
            .execute(&mut *db)
            .await?;
    }
    let result = match name {
        "studio" => catalog(&mut db).await?,
        "start_product" | "branch_edition" | "freeze_milestone" => {
            create(&mut db, a, author, name).await?
        }
        "write_reference" => save_reference(&mut db, a, author).await?,
        "read_library" => {
            let items = if s(a, "edition").is_empty() {
                library(&mut db).await?
            } else {
                let e = edition(&mut db, s(a, "edition")).await?;
                book(&mut db, &e, num(a, "at")).await?.library
            };
            let q = s(a, "query").to_lowercase();
            json!(
                items
                    .iter()
                    .filter(|x| json!(x).to_string().to_lowercase().contains(&q))
                    .collect::<Vec<_>>()
            )
        }
        "define_kind" => {
            query("INSERT INTO kind VALUES($1)")
                .bind(required(a, "name")?)
                .execute(&mut *db)
                .await?;
            catalog(&mut db).await?
        }
        "define_relationship" => {
            query("INSERT INTO relation VALUES($1,NULLIF($2,''),NULLIF($3,''))")
                .bind(required(a, "name")?)
                .bind(s(a, "source"))
                .bind(s(a, "target"))
                .execute(&mut *db)
                .await?;
            catalog(&mut db).await?
        }
        _ => {
            let e = edition(&mut db, required(a, "edition")?).await?;
            match name {
                "write_card" | "arrange_storyboard" | "revise_passage" => {
                    write(&mut db, &e, a, author, name).await?
                }
                "read_history" => json!(
                    list(
                        &mut db,
                        "SELECT to_json(r) FROM revision r WHERE edition=$1 ORDER BY id DESC",
                        &e.id
                    )
                    .await?
                ),
                "read_review_findings" => json!(review::findings(&mut db, &e).await?),
                "comment_on_story" | "reply_to_finding" => {
                    review::discuss(&mut db, &e, a, author, name).await?
                }
                "read_edition" | "read_storyboard" | "prepare_scene" | "read_experience" => {
                    let at = num(a, "at");
                    let b = book(&mut db, &e, at).await?;
                    match name {
                        "read_experience" => json!(review::reading(&b, a)?),
                        "read_storyboard" => {
                            json!({"edition":e,"order":b.order,"pages":b.pages.iter().map(|p|json!({"title":p.title,"id":p.id,"version":p.version,"kind":p.kind,"synopsis":p.synopsis})).collect::<Vec<_>>()})
                        }
                        "prepare_scene" => {
                            let n = b
                                .order
                                .iter()
                                .position(|p| p.id == s(a, "placement"))
                                .context("Select a scene placement")?;
                            let page = b.page(&b.order[n].page)?;
                            let nearby = b.order[n.saturating_sub(1)..(n + 2).min(b.order.len())]
                                .iter()
                                .map(|p| b.page(&p.page))
                                .collect::<Result<Vec<_>>>()?;
                            let refs = b
                                .library
                                .iter()
                                .filter(|x| {
                                    page.references().any(|r| r == x.id)
                                        || x.kind == "Writing guide"
                                })
                                .collect::<Vec<_>>();
                            let comments = review::findings(&mut db, &e)
                                .await?
                                .into_iter()
                                .filter(|x| x["page"] == page.id)
                                .collect::<Vec<_>>();
                            json!({"edition":e,"page":page,"context":nearby,"references":refs,"findings":comments})
                        }
                        _ => {
                            let mut v = json!({"edition":e,"book":b,"at":if at==0{e.head}else{at}});
                            if at == 0 {
                                v["findings"] = json!(review::findings(&mut db, &e).await?);
                                v["discussion"]=json!(list(&mut db,"SELECT to_json(d) FROM discussion d WHERE edition=$1 ORDER BY id",&e.id).await?);
                            }
                            v
                        }
                    }
                }
                _ => anyhow::bail!("Unknown operation {name}"),
            }
        }
    };
    if a["preview"] == true {
        db.rollback().await?;
    } else {
        db.commit().await?;
    }
    Ok(result)
}

async fn api(State(app): State<Shared>, Path(op): Path<String>, Json(a): Json<Value>) -> Response {
    match run(&app, &op, &a, "Writer").await {
        Ok(v) => Json(v).into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"error":err.to_string()})),
        )
            .into_response(),
    }
}
async fn asset(State(app): State<Shared>, Path(id): Path<String>) -> Response {
    match review::asset(&app, &id).await {
        Ok((mime, data)) => ([(header::CONTENT_TYPE, mime)], data).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}
async fn check(State(app): State<Shared>, req: Request, next: Next) -> Response {
    if let Some(token) = &app.token {
        let given = req
            .headers()
            .get(header::AUTHORIZATION)
            .and_then(|x| x.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or_default();
        if !bool::from(given.as_bytes().ct_eq(token.as_bytes())) {
            return StatusCode::UNAUTHORIZED.into_response();
        }
    } else {
        let host = req
            .headers()
            .get(header::HOST)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        if !matches!(host.split(':').next(), Some("localhost" | "127.0.0.1")) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    next.run(req).await
}
#[tokio::main]
async fn main() -> Result<()> {
    let lambda = env::var_os("AWS_LAMBDA_RUNTIME_API").is_some();
    let token = env::var("STUDIO_TOKEN").ok().filter(|x| !x.is_empty());
    ensure!(!lambda || token.is_some(), "Lambda requires STUDIO_TOKEN");
    let pool = PgPoolOptions::new()
        .max_connections(if lambda { 2 } else { 8 })
        .connect(&env::var("DATABASE_URL")?)
        .await?;
    let mut tx = pool.begin().await?;
    query("SELECT pg_advisory_xact_lock(5604821)")
        .execute(&mut *tx)
        .await?;
    sqlx::raw_sql(include_str!("schema.sql"))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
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
    let state = Arc::new(App {
        pool,
        token,
        art,
        ai: Default::default(),
        http: reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(90))
            .build()?,
    });
    let router = Router::new()
        .route("/api/{op}", post(api))
        .route("/assets/{id}", get(asset))
        .route("/mcp", post(tools::rpc))
        .layer(DefaultBodyLimit::max(5_500_000))
        .route_layer(middleware::from_fn_with_state(state.clone(), check))
        .fallback_service(ServeDir::new("web/dist"))
        .with_state(state);
    if lambda {
        lambda_http::run(router)
            .await
            .map_err(|e| anyhow::anyhow!(e.to_string()))?;
    } else {
        let port = env::var("PORT").unwrap_or_else(|_| "4180".into());
        let listener = tokio::net::TcpListener::bind(format!("127.0.0.1:{port}")).await?;
        println!("Yarnomancy http://{}", listener.local_addr()?);
        axum::serve(listener, router).await?;
    }
    Ok(())
}
