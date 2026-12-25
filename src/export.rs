//! A frozen campaign is a sequence of content-addressed records. Each request
//! reads just the record in progress, keeping Lambda responses below ALB limits.
use crate::{App, model::*, review, store::*};
use anyhow::{Context, Result, ensure};
use base64::{Engine, prelude::BASE64_STANDARD};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

struct Project<'a> {
    book: &'a Book,
    kinds: &'a [PageKind],
    names: BTreeMap<String, String>,
    cast: BTreeMap<String, Value>,
    assets: BTreeSet<String>,
}
impl Project<'_> {
    fn person(&mut self, id: &str) -> Result<String> {
        if id.is_empty() {
            return Ok(String::new());
        }
        let p = self.book.page(id)?;
        let key = self.names.get(id).cloned().unwrap_or_else(|| id.to_owned());
        if p.kind == "Character" {
            if !p.cover.is_empty() {
                self.assets.insert(p.cover.clone());
            }
            self.cast
                .insert(key.clone(), json!({"name":p.title,"portrait":p.cover}));
        }
        Ok(key)
    }
    fn passage(&mut self, b: &Part, guard: String) -> Result<Value> {
        let mut v = serde_json::to_value(b)?;
        let data = v.as_object_mut().unwrap();
        data.retain(|k, _| {
            matches!(
                k.as_str(),
                "id" | "kind"
                    | "caption"
                    | "direction"
                    | "alt"
                    | "crop"
                    | "treatment"
                    | "passage"
                    | "anchor"
                    | "category"
                    | "display"
                    | "span"
                    | "height"
                    | "art"
                    | "game"
            )
        });
        if !b.art().is_empty() {
            self.assets.insert(b.art().into());
        }
        if !b.speaker().is_empty() {
            v["speaker"] = json!(self.person(b.speaker())?);
        }
        if !b.balloons().is_empty() {
            let mut lines = vec![];
            for l in b.balloons() {
                lines.push(
                    json!({"speaker":self.person(&l.speaker)?,"text":l.body,"x":l.x,"y":l.y}),
                );
            }
            v["balloons"] = json!(lines);
        }
        if !matches!(b.kind(), "panel" | "image") {
            v["text"] = json!(b.body);
        }
        if matches!(b.kind(), "option" | "optional") {
            v["sets"] = json!(b.cue);
        }
        v["guard"] = json!(guard);
        Ok(v)
    }
    fn page(&mut self, o: &Place, ids: &[String], extra: &str) -> Result<Value> {
        let p = self.book.page(&o.page)?;
        let mut parts = vec![];
        let mut stage = "";
        let mut fields = &p.fields;
        let mut audio = p.audio.as_str();
        let empty = BTreeMap::new();
        if !ids.is_empty() && !p.parts.first().is_some_and(|x| ids.contains(&x.id)) {
            fields = &empty;
            audio = "";
        }
        if !audio.is_empty() {
            self.assets.insert(audio.into());
        }
        for b in &p.parts {
            if b.kind() == "screen" {
                stage = &b.guard;
                continue;
            }
            if (!ids.is_empty() && !ids.contains(&b.id))
                || matches!(
                    b.kind(),
                    "note" | "outcome" | "beat" | "requirement" | "unit"
                )
            {
                continue;
            }
            let guard = format!("{stage} {}", b.guard).trim().to_string();
            if b.kind() == "slot" {
                let source = self
                    .book
                    .order
                    .iter()
                    .find(|x| x.id == b.destination())
                    .context("Missing linked page")?;
                ensure!(
                    self.book.page(&source.page)?.kind != "Mission",
                    "Nested missions cannot be included"
                );
                let nested = self.page(source, b.passages(), &guard)?;
                for mut part in nested["parts"].as_array().unwrap().clone() {
                    part["guard"] =
                        json!(format!("{} {}", s(&nested, "guard"), s(&part, "guard")).trim());
                    parts.push(part);
                }
            } else if crate::composition::written(b) {
                parts.push(self.passage(b, guard)?);
            }
        }
        let game = self.book.game(o);
        let guard = self
            .book
            .conditions(o)
            .into_iter()
            .chain([extra])
            .collect::<Vec<_>>()
            .join(" ");
        Ok(
            json!({"id":o.id,"kind":p.kind,"layout":layout(self.kinds,&p.kind),"game":game,"fields":fields,"audio":audio,
    "subject":self.person(&p.subject)?,"parts":parts,"guard":guard.trim()}),
        )
    }
}

fn project(
    book: &Book,
    kinds: &[PageKind],
    edition: &str,
    experience: &str,
) -> Result<(Value, BTreeSet<String>)> {
    let plan = book.page(experience)?;
    ensure!(plan.kind == "Experience", "Select an Experience");
    let mut out = Project {
        book,
        kinds,
        names: BTreeMap::new(),
        cast: BTreeMap::new(),
        assets: BTreeSet::new(),
    };
    let mut levels = vec![];
    let mut ids = BTreeSet::new();
    for o in book.order.iter().filter(|o| o.mode == Mode::Ordered) {
        let p = book.page(&o.page)?;
        let g = book.game(o);
        if !g.key.is_empty() {
            if !p.subject.is_empty() {
                ensure!(
                    out.names.get(&p.subject).is_none_or(|v| v == &g.key),
                    "Conflicting character keys"
                );
                if out.names.insert(p.subject.clone(), g.key.clone()).is_none() {
                    ensure!(ids.insert(g.key.clone()), "Duplicate game key {}", g.key);
                }
            }
            if layout(kinds, &p.kind) == "Mission" {
                ensure!(ids.insert(g.key.clone()), "Duplicate level {}", g.key);
                let mut parents = vec![o.id.clone()];
                let mut next = &o.parent;
                while !next.is_empty() {
                    parents.push(next.clone());
                    next = &book
                        .order
                        .iter()
                        .find(|x| &x.id == next)
                        .context("Missing parent")?
                        .parent;
                }
                levels.push(
                    json!({"id":g.key,"title":g.title,"location":g.location,"parents":parents}),
                );
            }
        }
    }
    ensure!(
        !levels.is_empty(),
        "Put each Mission in a typed folder, or give it a game key in Placement"
    );
    let has = |id: &str| levels.iter().any(|l| l["id"] == id);
    let mut screens = vec![];
    let mut inputs = BTreeSet::new();
    let mut consumes = BTreeSet::new();
    let mut included = BTreeSet::new();
    for group in plan.parts.chunk_by(|_, b| b.kind() != "screen") {
        let screen = &group[0];
        let g = screen
            .game
            .as_ref()
            .with_context(|| format!("Assign a game stage to {}", screen.body))?;
        ensure!(
            !g.stage.is_empty()
                && if matches!(g.stage.as_str(), "opening" | "ending") {
                    g.level.is_empty()
                } else {
                    has(&g.level)
                },
            "Invalid stage or level for {}",
            screen.body
        );
        let mut pages = vec![];
        for slot in &group[1..] {
            let o = book
                .order
                .iter()
                .find(|x| x.id == slot.destination() && x.mode == Mode::Ordered)
                .context("Missing ordered screen source")?;
            included.insert(&o.id);
            pages.push(out.page(o, slot.passages(), &slot.guard)?);
        }
        for b in group {
            if let Some(g) = &b.game {
                inputs.extend(&g.inputs);
                consumes.extend(&g.consumes);
            }
        }
        screens.push(json!({"id":screen.id,"level":g.level,"stage":g.stage,"guard":screen.guard,"pages":pages}));
    }
    let mut journal = vec![];
    let mut banter = vec![];
    let mut discoveries = vec![];
    let mut outcomes = vec![];
    for o in &book.order {
        if o.mode == Mode::Unplaced {
            continue;
        }
        let page = book.page(&o.page)?;
        if layout(kinds, &page.kind) == "Gameplay" {
            continue;
        }
        let game = book.game(o);
        ensure!(
            game.after.is_empty() || has(&game.after),
            "Unknown preceding level on {}",
            book.name(page)
        );
        if o.mode == Mode::Unordered {
            let mut item = out.page(o, &[], "")?;
            item["parent"] = json!(o.parent);
            if game.banter {
                banter.push(item)
            } else {
                discoveries.push(item)
            }
            continue;
        }
        if !page.subject.is_empty() {
            journal.push(out.page(o, &[], "")?);
        }
        if included.contains(&o.id) || !page.subject.is_empty() {
            let mut stage = "";
            for b in &page.parts {
                if b.kind() == "screen" {
                    stage = &b.guard;
                }
                if let Some(g) = &b.game {
                    inputs.extend(&g.inputs);
                    consumes.extend(&g.consumes);
                }
                if b.kind() == "outcome" {
                    let guard = book
                        .conditions(o)
                        .into_iter()
                        .chain([stage, &b.guard])
                        .collect::<Vec<_>>()
                        .join(" ");
                    outcomes.push(json!({"sets":b.cue,"guard":guard.trim()}));
                }
            }
        }
    }
    let assets = out.assets;
    Ok((
        json!({"format":1,"edition":edition,"experience":experience,"levels":levels,"screens":screens,
 "journal":journal,"banter":banter,"discoveries":discoveries,"cast":out.cast,"outcomes":outcomes,
 "inputs":inputs,"consumes":consumes,"assets":assets}),
        assets,
    ))
}

pub async fn chunk(app: &App, a: &Value) -> Result<Value> {
    let mut db = app.pool.begin().await?;
    let e = edition(&mut db, required(a, "edition")?).await?;
    ensure!(e.frozen, "Freeze a copy before exporting");
    let book = book(&mut db, &e).await?;
    let (story, assets) = project(
        &book,
        &book.kinds(kinds(&mut db).await?),
        &e.id,
        required(a, "experience")?,
    )?;
    db.commit().await?;
    let index = usize::try_from(num(a, "record"))?;
    let offset = usize::try_from(num(a, "offset"))?;
    let (id, mime, bytes) = if index == 0 {
        (
            "campaign",
            "application/json".into(),
            serde_json::to_vec(&story)?,
        )
    } else {
        let id = assets
            .iter()
            .nth(index - 1)
            .context("Unknown asset record")?;
        let (mime, bytes) = review::asset(app, id).await?;
        (id.as_str(), mime, bytes)
    };
    let line = format!(
        "{}\n",
        json!({"id":id,"mime":mime,"sha256":format!("{:x}",Sha256::digest(&bytes)),"data":BASE64_STANDARD.encode(bytes)})
    );
    ensure!(offset < line.len(), "Invalid offset");
    let end = (offset + 480000).min(line.len());
    let mut v = json!({"chunk":&line[offset..end]});
    if end < line.len() {
        v["next"] = json!({"record":index,"offset":end});
    } else if index < assets.len() {
        v["next"] = json!({"record":index+1,"offset":0});
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_limits_material_to_selected_audience_parts() -> Result<()> {
        let pages = serde_json::from_value(json!([
          {"id":"plan","kind":"Experience","parts":[
           {"id":"a","kind":"screen","body":"Private title","game":{"stage":"gameplay","level":"one"}},
           {"kind":"slot","destination":"start","passages":["a","b"]}]},
          {"id":"mission","kind":"Mission","parts":[{"kind":"objective","id":"a","body":"Open it.","game":{"key":"latch"}},{"kind":"note","id":"b","body":"Private note"},{"kind":"paragraph","id":"c","body":"Private draft"}]}
        ]))?;
        let order =
            serde_json::from_value(json!([{"page":"mission","id":"start","game":{"key":"one"}}]))?;
        let b = Book {
            types: vec![],
            pages,
            order,
            library: vec![Page {
                id: "s".into(),
                kind: "Character".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let (data, _) = project(&b, &[], "copy", "plan")?;
        assert_eq!(
            data["screens"][0]["pages"][0]["parts"][0]["text"],
            "Open it."
        );
        assert!(!data.to_string().contains("Private"));
        assert_eq!(project(&b, &[], "copy", "plan")?.0, data);
        Ok(())
    }
}
