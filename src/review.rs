use crate::{App, model::*, store::*};
use anyhow::{Context, Result, ensure};
use base64::{Engine, prelude::BASE64_STANDARD as B64};
use serde_json::{Value, json};
use sqlx::{query, query_scalar, types::Json};
use std::io::Cursor;

const STATES: [&str; 4] = ["open", "ready", "resolved", "rejected"];
pub async fn findings(db: &mut Db, e: &Edition) -> Result<Vec<Value>> {
    list(db,"SELECT to_json(t) FROM (SELECT f.*, (SELECT json_agg(r ORDER BY r.id) FROM response r WHERE r.finding=f.id) AS replies FROM finding f WHERE edition=$1 ORDER BY edit_token DESC,id)t",&e.id).await
}
// Comments across a manuscript's editions, or across every manuscript.
pub async fn search(db: &mut Db, a: &Value) -> Result<Vec<Value>> {
    let (e, m, status) = (s(a, "edition"), s(a, "manuscript"), s(a, "status"));
    if !e.is_empty() {
        edition(db, e).await?;
    }
    if !m.is_empty() {
        let known: bool = query_scalar("SELECT EXISTS(SELECT FROM product WHERE id=$1)")
            .bind(m)
            .fetch_one(&mut *db)
            .await?;
        ensure!(known, "There is no manuscript {m}");
    }
    ensure!(
        status.is_empty() || STATES.contains(&status),
        "Unknown review status"
    );
    Ok(query_scalar::<_, Json<Value>>("SELECT to_json(t) FROM (SELECT f.*,p.id AS manuscript,p.title AS manuscript_title,(SELECT json_agg(r ORDER BY r.id) FROM response r WHERE r.finding=f.id) AS replies FROM finding f JOIN edition e ON e.id=f.edition JOIN product p ON p.id=e.product WHERE ($1='' OR e.id=$1) AND ($2='' OR p.id=$2) AND ($3='' OR f.status=$3) AND (NOT p.removed OR $1<>'' OR $2<>'') ORDER BY p.title,f.edition,f.edit_token DESC,f.id) t")
        .bind(e)
        .bind(m)
        .bind(status)
        .fetch_all(db)
        .await?
        .into_iter()
        .map(|x| x.0)
        .collect())
}
pub async fn discuss(db: &mut Db, e: &Edition, a: &Value, author: &str, op: &str) -> Result<Value> {
    let msg = s(a, "body").trim();
    let id = if op == "comment_on_story" {
        required(a, "body")?;
        let seen = seen(e, a)?;
        let b = book(db, e).await?;
        let place = s(a, "placement");
        let page = s(a, "page_id");
        let part = s(a, "part_id");
        let through = s(a, "through");
        let region: Vec<i32> =
            serde_json::from_value(a.get("region").cloned().unwrap_or(json!([])))?;
        ensure!(rect(&region), "Invalid image region");
        if !place.is_empty() {
            ensure!(
                b.order.iter().any(|p| p.id == place && p.page == page),
                "Select a placement on this edition"
            );
        }
        if !page.is_empty() {
            let p = b.page(page)?;
            if b.pages.iter().any(|x| x.id == page) {
                unchanged(p, seen)?;
            }
            for target in [part, through] {
                ensure!(
                    target.is_empty() || p.parts.iter().any(|x| x.id == target),
                    "Select a passage on the card"
                );
            }
        } else {
            ensure!(part.is_empty() && through.is_empty(), "Select a card");
        }
        let reference = b.library.iter().find(|p| p.id == page).map(|p| p.version);
        if let Some(v) = reference {
            ensure!(
                num(a, "reference_version") == v,
                "Reference changed. Read its current version before commenting."
            );
        }
        let id = numbered(db, "comment", "comment_number").await?;
        query("INSERT INTO finding VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open',$11)")
            .bind(&id)
            .bind(&e.id)
            .bind(e.head)
            .bind(place)
            .bind(page)
            .bind(part)
            .bind(through)
            .bind(s(a, "quote"))
            .bind(region)
            .bind(s(a, "round"))
            .bind(reference)
            .execute(&mut *db)
            .await?;
        id
    } else {
        let id = required(a, "finding")?;
        let state = required(a, "status")?;
        ensure!(STATES.contains(&state), "Unknown review status");
        let result=query("UPDATE finding SET status=$3 WHERE edition=$1 AND id=$2 AND (SELECT max(id) FROM response WHERE finding=$2)=$4").bind(&e.id).bind(id).bind(state).bind(num(a,"last")).execute(&mut *db).await?;
        ensure!(
            result.rows_affected() == 1,
            "Discussion changed. Read the latest replies."
        );
        id.into()
    };
    let reply: i64 =
        query_scalar("INSERT INTO response(finding,author,body) VALUES($1,$2,$3) RETURNING id")
            .bind(&id)
            .bind(author)
            .bind(msg)
            .fetch_one(db)
            .await?;
    Ok(json!({"finding":id,"last":reply}))
}
pub fn expiry() -> Result<aws_sdk_s3::presigning::PresigningConfig> {
    Ok(aws_sdk_s3::presigning::PresigningConfig::expires_in(
        std::time::Duration::from_secs(300),
    )?)
}
pub async fn stage(app: &App, size: i64) -> Result<Value> {
    let (s3, bucket) = app
        .art
        .as_ref()
        .context("Use upload_art with base64 for local artwork")?;
    ensure!(
        (1..=3_500_000).contains(&size),
        "Choose a file under 3.5 MB"
    );
    let stage = uid();
    let req = s3
        .put_object()
        .bucket(bucket)
        .key(format!("staging/{stage}"))
        .content_length(size)
        .presigned(expiry()?)
        .await?;
    Ok(json!({"stage":stage,"url":req.uri()}))
}
pub async fn upload(app: &App, a: &Value, audio: bool) -> Result<Value> {
    let bytes = if let Some(stage) = a["stage"].as_str() {
        ensure!(valid_id(stage), "Invalid upload ID");
        let (s3, bucket) = app.art.as_ref().context("Use base64 for local artwork")?;
        let obj = s3
            .get_object()
            .bucket(bucket)
            .key(format!("staging/{stage}"))
            .range("bytes=0-3500000")
            .send()
            .await?;
        obj.body.collect().await?.into_bytes().to_vec()
    } else {
        B64.decode(required(a, "base64")?)?
    };
    ensure!(bytes.len() <= 3_500_000, "Files must be under 3.5 MB");
    let (mime, w, h) = if audio {
        let mime = if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE") {
            "audio/wav"
        } else if bytes.starts_with(b"OggS")
            && (bytes.windows(8).any(|w| w == b"OpusHead")
                || bytes.windows(6).any(|w| w == b"vorbis"))
        {
            "audio/ogg"
        } else if bytes.starts_with(b"ID3")
            || (bytes.first() == Some(&0xff) && bytes.get(1).is_some_and(|x| x & 0xe6 == 0xe2))
        {
            "audio/mpeg"
        } else {
            anyhow::bail!("Choose an MP3, WAV or Ogg recording")
        };
        (mime, 0, 0)
    } else {
        let fmt = image::guess_format(&bytes)?;
        let mime = match fmt {
            image::ImageFormat::Jpeg => "image/jpeg",
            image::ImageFormat::Png => "image/png",
            image::ImageFormat::WebP => "image/webp",
            _ => anyhow::bail!("Choose PNG, JPEG or WebP"),
        };
        let (w, h) = image::ImageReader::new(Cursor::new(&bytes))
            .with_guessed_format()?
            .into_dimensions()?;
        ensure!(
            u64::from(w) * u64::from(h) <= 24000000,
            "Choose an image up to 24 megapixels"
        );
        image::load_from_memory(&bytes)?;
        (mime, w, h)
    };
    let mut db = app.pool.acquire().await?;
    let id = numbered(
        &mut db,
        if audio { "recording" } else { "art" },
        "asset_number",
    )
    .await?;
    let key = uid();
    let local = if let Some((s3, bucket)) = &app.art {
        s3.put_object()
            .bucket(bucket)
            .key(&key)
            .content_type(mime)
            .body(bytes.into())
            .send()
            .await
            .context("S3 upload failed")?;
        None
    } else {
        Some(bytes)
    };
    query("INSERT INTO asset(id,mime,bytes,key) VALUES($1,$2,$3,$4)")
        .bind(&id)
        .bind(mime)
        .bind(local)
        .bind(key)
        .execute(&mut *db)
        .await?;
    if audio {
        return Ok(json!({"id":id,"mime":mime}));
    }
    Ok(json!({"id":id,"width":w,"height":h,"mime":mime}))
}
pub async fn asset(app: &App, id: &str) -> Result<(String, Vec<u8>)> {
    let (mime, bytes, key): (String, Option<Vec<u8>>, String) =
        sqlx::query_as("SELECT mime,bytes,coalesce(key,id) FROM asset WHERE id=$1")
            .bind(id)
            .fetch_optional(&app.pool)
            .await?
            .with_context(|| format!("There is no picture or recording {id}"))?;
    if let Some(data) = bytes {
        return Ok((mime, data));
    }
    let (s3, bucket) = app.art.as_ref().context("Configure the asset bucket")?;
    let result = s3.get_object().bucket(bucket).key(key).send().await?;
    Ok((mime, result.body.collect().await?.into_bytes().to_vec()))
}
pub fn crop_image(bytes: &[u8], crop: &[i32]) -> Result<Vec<u8>> {
    ensure!(
        rect(crop),
        "Use [left, top, width, height] in percent within the image"
    );
    let mut img = image::load_from_memory(bytes)?;
    if let [x, y, w, h] = crop {
        let (a, b) = (img.width(), img.height());
        img = img.crop_imm(
            *x as u32 * a / 100,
            *y as u32 * b / 100,
            (*w as u32 * a / 100).max(1),
            (*h as u32 * b / 100).max(1),
        );
    }
    let mut out = Cursor::new(Vec::new());
    img.thumbnail(800, 800)
        .to_rgb8()
        .write_to(&mut out, image::ImageFormat::Jpeg)?;
    Ok(out.into_inner())
}
