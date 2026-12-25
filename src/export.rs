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

fn manuscript_part(book: &Book, b: &Part, assets: &mut BTreeSet<String>) -> Result<Option<Value>> {
    if matches!(
        b.kind(),
        "note" | "outcome" | "beat" | "screen" | "slot" | "requirement" | "unit"
    ) {
        return Ok(None);
    }
    if !crate::composition::written(b) {
        return Ok(None);
    }
    let image = matches!(b.kind(), "panel" | "image");
    if !b.art().is_empty() {
        assets.insert(b.art().into());
    }
    let name = |id: &str| -> String {
        if id.is_empty() {
            String::new()
        } else {
            book.page(id)
                .map_or_else(|_| String::new(), |p| p.title.clone())
        }
    };
    let mut obj = serde_json::Map::new();
    obj.insert("id".into(), json!(b.id));
    obj.insert("kind".into(), json!(b.kind()));
    if !image {
        obj.insert("body".into(), json!(b.body));
    }
    if !b.caption().is_empty() {
        obj.insert("caption".into(), json!(b.caption()));
    }
    if !b.alt().is_empty() {
        obj.insert("alt".into(), json!(b.alt()));
    }
    if !b.art().is_empty() {
        obj.insert("art".into(), json!(b.art()));
    }
    if !b.crop().is_empty() {
        obj.insert("crop".into(), json!(b.crop()));
    }
    if !b.treatment().is_empty() {
        obj.insert("treatment".into(), json!(b.treatment()));
    }
    if !b.passage().is_empty() {
        obj.insert("passage".into(), json!(b.passage()));
    }
    if !b.anchor().is_empty() {
        obj.insert("anchor".into(), json!(b.anchor()));
    }
    if !b.category().is_empty() {
        obj.insert("category".into(), json!(b.category()));
    }
    if !b.display().is_empty() {
        obj.insert("display".into(), json!(b.display()));
    }
    if !b.speaker().is_empty() {
        obj.insert("speaker".into(), json!(b.speaker()));
        obj.insert("speaker_name".into(), json!(name(b.speaker())));
    }
    if !b.direction().is_empty() {
        obj.insert("direction".into(), json!(b.direction()));
    }
    if !b.balloons().is_empty() {
        let lines: Vec<_> = b
            .balloons()
            .iter()
            .map(|l| {
                json!({
                    "speaker": l.speaker,
                    "speaker_name": name(&l.speaker),
                    "body": l.body,
                    "x": l.x,
                    "y": l.y,
                })
            })
            .collect();
        obj.insert("balloons".into(), json!(lines));
    }
    if b.kind() == "panel" {
        let (span, height) = b.dimensions();
        obj.insert("span".into(), json!(span));
        obj.insert("height".into(), json!(height));
    }
    if !b.refs.is_empty() {
        obj.insert("refs".into(), json!(b.refs));
    }
    if !b.guard.is_empty() {
        obj.insert("guard".into(), json!(b.guard));
    }
    if matches!(b.kind(), "option" | "optional") && !b.cue.is_empty() {
        obj.insert("cue".into(), json!(b.cue));
    }
    Ok(Some(Value::Object(obj)))
}

fn manuscript_parts(book: &Book, p: &Page, assets: &mut BTreeSet<String>) -> Result<Vec<Value>> {
    let mut out = vec![];
    for b in &p.parts {
        if let Some(v) = manuscript_part(book, b, assets)? {
            out.push(v);
        }
    }
    Ok(out)
}

pub fn project_manuscript(
    book: &Book,
    kinds: &[PageKind],
    e: &Edition,
) -> Result<(Value, BTreeSet<String>)> {
    let mut assets = BTreeSet::new();
    let mut nodes = vec![];
    for o in book.order.iter().filter(|o| o.mode != Mode::Unplaced) {
        let p = book.page(&o.page)?;
        if p.plan() || book.is_gameplay(p) {
            continue;
        }
        if !p.cover.is_empty() {
            assets.insert(p.cover.clone());
        }
        if !p.audio.is_empty() {
            assets.insert(p.audio.clone());
        }
        let parts = manuscript_parts(book, p, &mut assets)?;
        nodes.push(json!({
            "placement_id": o.id,
            "parent_id": o.parent,
            "stage": o.stage,
            "mode": o.mode,
            "is_folder": book.folder(p),
            "page_id": p.id,
            "version": p.version,
            "kind": p.kind,
            "layout": layout(kinds, &p.kind),
            "title": p.title,
            "derived_title": book.name(p),
            "fields": p.fields,
            "cover": p.cover,
            "audio": p.audio,
            "subject": p.subject,
            "time": p.time,
            "parts": parts,
        }));
    }

    let mut library = vec![];
    let mut eras = vec![];
    for p in book
        .library
        .iter()
        .filter(|p| !p.removed && p.kind != crate::world::GUIDE)
    {
        if !p.cover.is_empty() {
            assets.insert(p.cover.clone());
        }
        let parts = manuscript_parts(book, p, &mut assets)?;
        let entry = json!({
            "id": p.id,
            "version": p.version,
            "kind": p.kind,
            "title": p.title,
            "synopsis": p.synopsis,
            "cover": p.cover,
            "fields": p.fields,
            "profile": p.profile,
            "time": p.time,
            "links": p.links,
            "parts": parts,
        });
        if p.kind == "Era" {
            eras.push((
                p.time.as_ref().and_then(|t| t.order).unwrap_or(i64::MAX),
                p.title.clone(),
                json!({
                    "id": p.id,
                    "title": p.title,
                    "synopsis": p.synopsis,
                    "time": p.time,
                    "fields": p.fields,
                }),
            ));
        }
        library.push(entry);
    }
    eras.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    let eras: Vec<Value> = eras.into_iter().map(|(_, _, v)| v).collect();

    Ok((
        json!({
            "format": 1,
            "kind": "manuscript",
            "world": e.world,
            "world_title": e.world_title,
            "manuscript": e.product,
            "title": e.title,
            "edition": e.id,
            "edition_name": e.name,
            "head": e.head,
            "frozen": e.frozen,
            "sync": {
                "write_tool": "revise_passage",
                "edition": e.id,
                "expected": e.head,
                "writable": !e.frozen,
            },
            "folder_types": book.types,
            "eras": eras,
            "nodes": nodes,
            "library": library,
            "assets": assets,
        }),
        assets,
    ))
}

async fn stream_record(
    app: &App,
    payload_id: &str,
    payload: &Value,
    assets: &BTreeSet<String>,
    a: &Value,
    include_assets: bool,
) -> Result<Value> {
    let index = usize::try_from(num(a, "record"))?;
    let offset = usize::try_from(num(a, "offset"))?;
    let asset_count = if include_assets { assets.len() } else { 0 };
    let (id, mime, bytes) = if index == 0 {
        (
            payload_id,
            "application/json".into(),
            serde_json::to_vec(payload)?,
        )
    } else {
        ensure!(include_assets, "Unknown asset record");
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
    } else if index < asset_count {
        v["next"] = json!({"record":index+1,"offset":0});
    }
    Ok(v)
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
    stream_record(app, "campaign", &story, &assets, a, true).await
}

pub async fn manuscript_chunk(app: &App, a: &Value) -> Result<Value> {
    let mut db = app.pool.begin().await?;
    let scoped;
    let a = if s(a, "manuscript").is_empty() {
        a
    } else {
        scoped = in_manuscript(&mut db, a).await?;
        &scoped
    };
    let e = edition(
        &mut db,
        required(a, "edition").context("Supply manuscript, or edition for a particular version")?,
    )
    .await?;
    let book = book(&mut db, &e).await?;
    let all_kinds = book.kinds(kinds(&mut db).await?);
    let (doc, assets) = project_manuscript(&book, &all_kinds, &e)?;
    db.commit().await?;
    let include_assets = a["include_assets"] != false;
    stream_record(app, "manuscript", &doc, &assets, a, include_assets).await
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
    #[test]
    fn manuscript_export_keeps_stable_ids_and_strips_private_material() -> Result<()> {
        let pages: Vec<Page> = serde_json::from_value(json!([
            {"id":"age-1","kind":"Sequence","title":"Age One","version":3,"parts":[]},
            {
                "id":"ch-1","kind":"Prose","title":"Terrace Momiou","version":5,
                "notes":"Private editorial note",
                "purpose":{"wants":"Reveal accord","obstacle":"Silence","change":"Truth out"},
                "time":{"era":"era-thaw","order":53},
                "parts":[
                    {"id":"p1","kind":"paragraph","body":"Seven drafts sat beneath the ice."},
                    {"id":"a1","kind":"annotation","passage":"p1","anchor":"Seven drafts","category":"skepticism","display":"margin","body":"Actually eleven."},
                    {"id":"i1","kind":"image","art":"img-1","body":"Private art brief","caption":"The fractured terrace.","alt":"Ice terrace","treatment":"plate"},
                    {"id":"n1","kind":"note","body":"Private inline note"}
                ]
            },
            {"id":"gp-1","kind":"Gameplay","title":"Combat Plan","version":2,"parts":[{"id":"r1","kind":"requirement","body":"Private mechanic"}]},
            {"id":"draft-1","kind":"Prose","title":"Unplaced Draft","version":2,"parts":[{"id":"u1","kind":"paragraph","body":"Do not ship"}]},
            {"id":"t-1","kind":"Thread","title":"Accord","version":2,"parts":[{"id":"b1","kind":"beat","body":"Private beat"}]}
        ]))?;
        let order: Vec<Place> = serde_json::from_value(json!([
            {"id":"age-1","page":"age-1","parent":"","mode":"ordered","guard":""},
            {"id":"ch-1","page":"ch-1","parent":"age-1","mode":"ordered","guard":""},
            {"id":"gp-1","page":"gp-1","parent":"age-1","mode":"ordered","guard":""},
            {"id":"draft-1","page":"draft-1","parent":"","mode":"unplaced","guard":""}
        ]))?;
        let library: Vec<Page> = serde_json::from_value(json!([
            {"id":"era-thaw","kind":"Era","title":"The Great Thaw","version":1,"time":{"order":1,"end":27},"parts":[]},
            {"id":"accord","kind":"Faction","title":"Flipper Accord","version":2,"fields":{"Culture":"Aurora Stack"},"notes":"Private library note","cover":"img-2","parts":[{"id":"lp1","kind":"paragraph","body":"Pressed-ice compact."},{"id":"ln1","kind":"note","body":"Private ref note"}]},
            {"id":"guide-1","kind":"Writing guide","title":"Style Guide","version":1,"parts":[{"id":"g1","kind":"paragraph","body":"Private writing advice"}]}
        ]))?;
        let b = Book {
            types: vec![],
            pages,
            order,
            library,
            page_kinds: vec![],
        };
        let e = Edition {
            id: "book-draft".into(),
            head: 12,
            name: "Draft".into(),
            frozen: false,
            product: "book".into(),
            order_version: 12,
            title: "The Ice Remembers".into(),
            world: "berg".into(),
            world_title: "The Berg".into(),
            removed: false,
        };
        let (doc, assets) = project_manuscript(&b, &[], &e)?;
        assert_eq!(doc["format"], 1);
        assert_eq!(doc["head"], 12);
        assert_eq!(doc["sync"]["write_tool"], "revise_passage");
        assert_eq!(doc["sync"]["expected"], 12);
        assert_eq!(doc["sync"]["writable"], true);
        assert_eq!(doc["nodes"].as_array().unwrap().len(), 2);
        assert_eq!(doc["nodes"][1]["page_id"], "ch-1");
        assert_eq!(doc["nodes"][1]["parts"].as_array().unwrap().len(), 3);
        assert_eq!(doc["nodes"][1]["parts"][0]["id"], "p1");
        assert_eq!(doc["nodes"][1]["parts"][1]["passage"], "p1");
        assert_eq!(doc["nodes"][1]["parts"][2]["treatment"], "plate");
        assert!(doc["nodes"][1]["parts"][2].get("body").is_none());
        assert_eq!(doc["eras"][0]["id"], "era-thaw");
        assert_eq!(doc["library"].as_array().unwrap().len(), 2);
        assert_eq!(assets, BTreeSet::from(["img-1".into(), "img-2".into()]));
        let raw = doc.to_string();
        assert!(!raw.contains("Private"));
        assert!(!raw.contains("Do not ship"));
        assert!(!raw.contains("Style Guide"));
        assert_eq!(project_manuscript(&b, &[], &e)?.0, doc);
        Ok(())
    }
}
