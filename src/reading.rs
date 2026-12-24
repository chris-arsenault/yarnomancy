//! Blind readings. A reader gets the story up to one stop at a time, and
//! writes down what they made of it before the next.
use crate::{analysis, composition, model::*, store::*};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sqlx::{query, query_as, query_scalar, types::Json};

#[derive(sqlx::FromRow)]
struct Reading {
    id: String,
    edition: String,
    name: String,
    head: i64,
    route: Vec<String>,
    stops: Vec<String>,
    opened: i32,
}
const COLUMNS: &str = "SELECT id,edition,name,head,route,stops,opened FROM reading";
const ASK: &str = "Before going on, call continue_reading again with happening (what is going on and who wants what), wondering (the questions you hold, strongest first) and expecting (what comes next and how it ends, with how sure you are). Add stumbled and held to quote what lost you and what gripped you.";

pub async fn run(db: &mut Db, e: &Edition, a: &Value, op: &str) -> Result<Value> {
    match op {
        "check_story" => Ok(analysis::check(&book(db, e).await?)),
        "follow_choice" => analysis::follow(&book(db, e).await?, a),
        "start_reading" => start(db, e, a).await,
        _ => list(db, e, a).await,
    }
}
async fn start(db: &mut Db, e: &Edition, a: &Value) -> Result<Value> {
    let b = book(db, e).await?;
    let route = if a["route"].is_null() {
        analysis::longest(&b)
    } else {
        composition::route(&b, a)?
    };
    let stops = analysis::check_stops(&b, &route, &strings(a, "stops")?)?;
    let id = uid();
    let name = match s(a, "name").trim() {
        "" => "Blind reading",
        name => name,
    };
    query("INSERT INTO reading(id,edition,name,head,route,stops) VALUES($1,$2,$3,$4,$5,$6)")
        .bind(&id)
        .bind(&e.id)
        .bind(name)
        .bind(e.head)
        .bind(&route)
        .bind(&stops)
        .execute(db)
        .await?;
    Ok(
        json!({"reading":id,"name":name,"route":route,"stops":stops,"connect":format!("/mcp?reading={id}"),
        "next":"Give a fresh reader the reading ID and nothing else. They call continue_reading until it says done. Connecting to the connect address gives them only the tools a reader needs."}),
    )
}
/// The writing between the last stop and this one, as the audience sees it.
fn section(b: &Book, r: &Reading, stop: usize) -> Result<Vec<Value>> {
    let upto = |id: &str| -> Result<Vec<Value>> {
        composition::reading(b, &json!({"placement":id,"route":r.route}))
            .context("The story changed and this reading no longer fits it. Start another.")
    };
    let skip = match stop {
        0 => 0,
        n => upto(&r.stops[n - 1])?.len(),
    };
    Ok(upto(&r.stops[stop])?
        .into_iter()
        .skip(skip)
        .map(|v| json!({"kind":v["kind"],"passages":v["passages"]}))
        .collect())
}
pub async fn proceed(db: &mut Db, a: &Value, author: &str) -> Result<Value> {
    let id = required(a, "reading")?;
    let mut r: Reading = query_as(&format!("{COLUMNS} WHERE id=$1 FOR UPDATE"))
        .bind(id)
        .fetch_optional(&mut *db)
        .await?
        .with_context(|| format!("There is no reading {id}"))?;
    let given = ["happening", "wondering", "expecting", "stumbled", "held"]
        .iter()
        .any(|k| !s(a, k).trim().is_empty());
    let total = r.stops.len();
    if r.opened > 0 && given {
        let taken = query("INSERT INTO reading_note(reading,stop,author,happening,wondering,expecting,stumbled,held) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING")
            .bind(id).bind(r.opened).bind(author)
            .bind(required(a, "happening")?).bind(required(a, "wondering")?).bind(required(a, "expecting")?)
            .bind(s(a, "stumbled")).bind(s(a, "held"))
            .execute(&mut *db).await?;
        ensure!(taken.rows_affected() == 1, "This reading is finished");
        if r.opened as usize == total {
            return Ok(
                json!({"done":true,"next":"Every stop has its notes. Retell the story from memory in a few sentences, and say where the causes were unclear."}),
            );
        }
        r.opened += 1;
    } else if r.opened == 0 {
        ensure!(!given, "Open the first part before describing it");
        r.opened = 1;
    }
    query("UPDATE reading SET opened=$2 WHERE id=$1")
        .bind(id)
        .bind(r.opened)
        .execute(&mut *db)
        .await?;
    let e = edition(db, &r.edition).await?;
    let b = book(db, &e).await?;
    let story = section(&b, &r, r.opened as usize - 1)?;
    Ok(json!({"stop":r.opened,"of":total,"story":story,"next":ASK}))
}
/// Finished and unfinished readings, beside what the plans meant to leave open.
async fn list(db: &mut Db, e: &Edition, a: &Value) -> Result<Value> {
    let all: Vec<Reading> = query_as(&format!(
        "{COLUMNS} WHERE edition=$1 AND ($2='' OR id=$2) ORDER BY created DESC,id"
    ))
    .bind(&e.id)
    .bind(s(a, "reading"))
    .fetch_all(&mut *db)
    .await?;
    let b = book(db, e).await?;
    let mut out = vec![];
    for r in all {
        let notes: Vec<Json<Value>> = query_scalar(
            "SELECT to_jsonb(n)-'reading'-'created' FROM reading_note n WHERE reading=$1 ORDER BY stop",
        )
        .bind(&r.id)
        .fetch_all(&mut *db)
        .await?;
        let stops: Vec<_> = r
            .stops
            .iter()
            .enumerate()
            .map(|(i, id)| {
                let title = b
                    .order
                    .iter()
                    .find(|o| &o.id == id)
                    .and_then(|o| b.page(&o.page).ok())
                    .map(|p| p.title.as_str());
                let note = notes.iter().find(|n| n["stop"] == i + 1).map(|n| &n.0);
                json!({"placement":id,"title":title,"planned_questions":analysis::open_after(&b, id, &r.route),"notes":note})
            })
            .collect();
        out.push(
            json!({"reading":r.id,"name":r.name,"route":r.route,"edited_since":r.head != e.head,
            "done":notes.len() == r.stops.len(),"stops":stops}),
        );
    }
    Ok(json!(out))
}
