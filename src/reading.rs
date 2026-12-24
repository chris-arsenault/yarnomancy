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
    performance: Option<Json<Value>>,
}
const COLUMNS: &str = "SELECT id,edition,name,head,route,stops,opened,performance FROM reading";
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
    let requested = strings(a, "stops")?;
    let (stops, performance) = if s(a, "experience").is_empty() {
        ensure!(
            a["encounters"].is_null(),
            "Specify an experience for encounters"
        );
        (analysis::check_stops(&b, &route, &requested)?, None)
    } else {
        let (ids, program) = performance(&b, a, &route, &requested)?;
        (ids, Some(Json(program)))
    };
    let id = numbered(db, "reading", "reading_number").await?;
    let name = match s(a, "name").trim() {
        "" => "Blind reading",
        name => name,
    };
    query("INSERT INTO reading(id,edition,name,head,route,stops,performance) VALUES($1,$2,$3,$4,$5,$6,$7)")
        .bind(&id)
        .bind(&e.id)
        .bind(name)
        .bind(e.head)
        .bind(&route)
        .bind(&stops)
        .bind(performance)
        .execute(db)
        .await?;
    Ok(
        json!({"reading":id,"name":name,"route":route,"stops":stops,"connect":format!("/mcp?reading={id}"),
        "next":"Give a fresh reader the reading ID and nothing else. They call continue_reading until it says done. Connecting to the connect address gives them only the tools a reader needs."}),
    )
}
// Keep annotations and downstream screens out of the reader response.
fn performance(
    b: &Book,
    a: &Value,
    route: &[String],
    requested: &[String],
) -> Result<(Vec<String>, Value)> {
    let experience = required(a, "experience")?;
    let plan = b.page(experience)?;
    let screens = composition::experience(b, &json!({"experience":experience,"route":route}))?;
    let mut extras = if a["encounters"].is_null() {
        serde_json::Map::new()
    } else {
        a["encounters"]
            .as_object()
            .context("Map screens to placement lists")?
            .clone()
    };
    let mut seen = std::collections::HashSet::new();
    let mut completed = std::collections::HashSet::new();
    let (mut ids, mut sections, mut story) = (vec![], vec![], vec![]);
    let mut previous = "";
    for screen in screens {
        let id = required(&screen, "screen")?;
        let part = plan
            .parts
            .iter()
            .find(|p| p.id == id)
            .context("Unknown screen")?;
        let level = part.game.as_ref().map_or("", |g| g.level.as_str());
        if level != previous && !previous.is_empty() {
            completed.insert(previous);
        }
        previous = level;
        story.push(json!({"kind":"screen","passages":screen["passages"]}));
        if let Some(items) = extras.remove(id) {
            for item in serde_json::from_value::<Vec<String>>(items)? {
                ensure!(seen.insert(item.clone()), "Repeated encounter {item}");
                let place = b
                    .order
                    .iter()
                    .find(|p| p.id == item && p.mode == Mode::Unordered)
                    .context("Choose a banter or discovery placement")?;
                let scope = b.within(&place.parent)?;
                let present = b.order.iter().any(|p| {
                    scope.contains(p.id.as_str())
                        && p.game
                            .as_ref()
                            .is_some_and(|g| !level.is_empty() && g.key == level)
                });
                let after = place.game.as_ref().map_or("", |g| g.after.as_str());
                ensure!(
                    (place.parent.is_empty()
                        || present
                        || screen["sources"].as_array().is_some_and(|v| v
                            .iter()
                            .any(|source| source.as_str().is_some_and(|s| scope.contains(s)))))
                        && (after.is_empty() || completed.contains(after))
                        && active(&b.conditions(place).join(" "), route),
                    "{item} is unavailable on {id}"
                );
                let p = b.page(&place.page)?;
                let passages = composition::audience(b, p, route)?;
                ensure!(!passages.is_empty(), "{item} is empty on this route");
                story.push(json!({"kind":p.kind,"passages":passages}));
            }
        }
        if requested.is_empty() || requested.get(ids.len()).is_some_and(|x| x == id) {
            ids.push(id.to_string());
            let source = screen["sources"].as_array().and_then(|v| v.last());
            sections.push(json!({"source":source,"title":part.body,"story":story}));
            story.clear();
            if requested.len() == ids.len() {
                break;
            }
        }
    }
    ensure!(
        extras.is_empty(),
        "Choose encounters on screens in this reading"
    );
    ensure!(
        !ids.is_empty() && (requested.is_empty() || requested == ids),
        "Give screen stops in order on this route"
    );
    Ok((ids, json!({"experience":experience,"sections":sections})))
}
/// The writing between the last stop and this one, as the audience sees it.
fn section(b: &Book, r: &Reading, stop: usize) -> Result<Vec<Value>> {
    if let Some(program) = &r.performance {
        return Ok(serde_json::from_value(
            program["sections"][stop]["story"].clone(),
        )?);
    }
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
                let frame = r.performance.as_ref().map(|v| &v["sections"][i]);
                let title = b
                    .order
                    .iter()
                    .find(|o| &o.id == id)
                    .and_then(|o| b.page(&o.page).ok())
                    .map(|p| p.title.as_str());
                let note = notes.iter().find(|n| n["stop"] == i + 1).map(|n| &n.0);
                let source=frame.and_then(|v|v["source"].as_str()).unwrap_or(id);
                let title=frame.and_then(|v|v["title"].as_str()).filter(|x|!x.is_empty()).or(title).unwrap_or(id);
                json!({"placement":source,"screen":frame.map(|_|id),"title":title,"planned_questions":analysis::open_after(&b, source, &r.route),"notes":note})
            })
            .collect();
        out.push(
            json!({"reading":r.id,"experience":r.performance.as_ref().map(|p|&p["experience"]),"name":r.name,"route":r.route,"edited_since":r.head != e.head,
            "done":notes.len() == r.stops.len(),"stops":stops}),
        );
    }
    Ok(json!(out))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn screen_stops_can_include_or_omit_eligible_exchanges() -> Result<()> {
        let pages = serde_json::from_value(json!([
          {"id":"plan","kind":"Experience","parts":[
           {"id":"a","kind":"screen","body":"Private title","game":{"stage":"gameplay","level":"one"}},
           {"kind":"slot","destination":"start"},
           {"id":"b","kind":"screen","game":{"stage":"gameplay","level":"two"}},
           {"kind":"slot","destination":"finish"}]},
          {"id":"intro","kind":"Scene","parts":[{"kind":"paragraph","body":"Morning."}]},
          {"id":"last","kind":"Scene","parts":[{"kind":"paragraph","body":"Evening."}]},
          {"id":"aside","kind":"Dialogue","parts":[{"kind":"line","speaker":"s","body":"A cup of tea?"},{"kind":"note","body":"Private note"}]}
        ]))?;
        let order = serde_json::from_value(json!([
            {"page":"intro","id":"start","game":{"key":"one"}},
            {"page":"last","id":"finish","game":{"key":"two"}},
            {"page":"aside","id":"talk","mode":"unordered","game":{"banter":true,"anywhere":true,"after":"one"}}
        ]))?;
        let b = Book {
            pages,
            order,
            library: vec![Page {
                id: "s".into(),
                kind: "Character".into(),
                ..Default::default()
            }],
        };
        let (_, plain) = performance(&b, &json!({"experience":"plan"}), &[], &[])?;
        assert_eq!(plain["sections"][0]["story"].as_array().unwrap().len(), 1);
        assert!(!plain.to_string().contains("tea"));
        let include = |id: &str| json!({"experience":"plan","encounters":{(id):["talk"]}});
        assert!(performance(&b, &include("a"), &[], &[]).is_err());
        let (_, with) = performance(&b, &include("b"), &[], &["b".into()])?;
        let shown = &with["sections"][0]["story"];
        assert_eq!(shown[2]["passages"][0]["text"], "A cup of tea?");
        assert!(!shown.to_string().contains("Private"));
        Ok(())
    }
}
