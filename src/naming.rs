//! How things in a story are named. A title is a name the author chose. A card in a
//! section that has none is known by its section and its kind. IDs follow from
//! both, so a request can only label what it creates.
use crate::model::*;
use anyhow::{Result, ensure};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
fn items<'a>(v: &'a mut Value, k: &str) -> impl Iterator<Item = &'a mut Value> {
    v.get_mut(k)
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
}
fn swap(v: &mut Value, k: &str, map: &HashMap<String, String>) {
    if let Some(to) = v[k].as_str().and_then(|x| map.get(x)) {
        v[k] = json!(to);
    }
}
fn swap_all(v: &mut Value, k: &str, map: &HashMap<String, String>) {
    for x in items(v, k) {
        if let Some(to) = x.as_str().and_then(|x| map.get(x)) {
            *x = json!(to);
        }
    }
}

impl Book {
    /// The nearest titled section around a placement.
    pub fn section(&self, parent: &str) -> &str {
        let mut at = parent;
        while let Some(o) = self.order.iter().find(|o| o.id == at) {
            match self.page(&o.page) {
                Ok(p) if !p.title.is_empty() => return &p.title,
                _ => at = &o.parent,
            }
        }
        ""
    }
    /// What a card is known by: its folder and stage, then its own title. A plain
    /// folder has no stages, so there the kind tells an untitled card apart.
    pub fn name(&self, p: &Page) -> String {
        let place = self.order.iter().find(|o| o.page == p.id);
        let section = place.map_or("", |o| self.section(&o.parent));
        let stage = place.and_then(|o| self.stage(o));
        if self.folder(p) || (stage.is_none() && !p.title.is_empty()) {
            return p.title.clone();
        }
        let own = if p.title.is_empty() && !p.subject.is_empty() {
            self.page(&p.subject).map_or("", |x| x.title.as_str())
        } else {
            &p.title
        };
        let words = match stage {
            Some(s) if s.many => [section, &s.display, own],
            Some(s) => [section, &s.display, ""],
            None => [section, &p.kind, ""],
        };
        let said: Vec<_> = words.into_iter().filter(|w| !w.is_empty()).collect();
        said.join(": ")
    }
    /// Refuse a new title that names nothing, before other work refers to it.
    /// A title nobody changed stands, so older cards can still be edited. An untitled
    /// card is checked again when it moves, because its section names it.
    pub fn check_titles(&self, was: &Book) -> Result<()> {
        for p in self.pages.iter().filter(|p| !p.plan()) {
            let homes = |b: &Book| -> Vec<String> {
                let places = b.order.iter().filter(|o| o.page == p.id);
                places.map(|o| o.parent.clone()).collect()
            };
            if was.page(&p.id).is_ok_and(|old| old.title == p.title)
                && (!p.title.is_empty() || homes(self) == homes(was))
            {
                continue;
            }
            let kind = &p.kind;
            let places: Vec<_> = self.order.iter().filter(|o| o.page == p.id).collect();
            let stage = places.first().and_then(|o| self.stage(o));
            if stage.is_some_and(|s| !s.many) && !self.folder(p) {
                continue;
            }
            if let Some(s) = stage
                && p.title.is_empty()
            {
                let folder = self.section(&places[0].parent);
                ensure!(
                    !p.subject.is_empty(),
                    "{folder}: {} holds several cards, so title this one with what sets it apart",
                    s.display
                );
                let twin = self.order.iter().any(|o| {
                    (&o.parent, &o.stage) == (&places[0].parent, &places[0].stage)
                        && self.page(&o.page).is_ok_and(|x| {
                            x.id != p.id && x.title.is_empty() && x.subject == p.subject
                        })
                });
                ensure!(
                    !twin,
                    "{} already has a card. Combine the two, or title each with what sets it apart.",
                    self.name(p)
                );
                continue;
            }
            if p.title.is_empty() {
                ensure!(
                    places.iter().all(|o| !self.section(&o.parent).is_empty()),
                    "Give this {kind} a title. Only a card inside a level or section can go without one."
                );
                let twin = self.pages.iter().any(|x| {
                    x.id != p.id
                        && x.kind == p.kind
                        && x.title.is_empty()
                        && self
                            .order
                            .iter()
                            .any(|o| o.page == x.id && places.iter().any(|q| q.parent == o.parent))
                });
                ensure!(
                    !twin,
                    "This section already has an untitled {kind}. Combine the two, or title each with what sets it apart."
                );
                continue;
            }
            let title = p.title.to_lowercase();
            for o in &places {
                let section = self.section(&o.parent);
                let rest = title.strip_prefix(&section.to_lowercase());
                ensure!(
                    section.is_empty()
                        || !rest.is_some_and(|r| {
                            r.is_empty()
                                || r.starts_with(" - ")
                                || r.trim_start()
                                    .starts_with(['•', '·', ':', '|', '/', '(', '–', '—'])
                        }),
                    "\"{}\" repeats the section it is in. Leave title out, and the card is known as {section}: {kind}. Or give it a name of its own.",
                    p.title
                );
            }
            if let Some(other) = self
                .pages
                .iter()
                .find(|x| x.id != p.id && !x.plan() && x.title.to_lowercase() == title)
            {
                anyhow::bail!(
                    "Another card, {}, is already titled \"{}\". If the words only say what sort of card this is, leave title out and it is known by its section and kind. Otherwise say what sets it apart.",
                    other.id,
                    p.title
                );
            }
        }
        Ok(())
    }
}

/// Name everything new in a request from an agent. The IDs it came with are labels
/// that hold the request together. Returns what each label became.
pub fn relabel(a: &mut Value, b: &Book, library: &mut Names, cards: &mut Names) -> Result<Value> {
    // Reads show an untitled card by its derived name. Sent back, that is still no title.
    for k in ["pages", "page"] {
        for v in pages(a, k) {
            let shown = |p: &&Page| p.id == text(v, "id") && p.title.is_empty();
            let echoed = b
                .pages
                .iter()
                .find(shown)
                .is_some_and(|p| b.name(p) == text(v, "title"));
            if echoed {
                v["title"] = json!("");
            }
        }
    }
    let entry_keys: &[&str] = if a["expected"].is_null() {
        &["page", "pages"]
    } else {
        &["references"]
    };
    let mut entries = HashMap::new();
    for k in entry_keys {
        for v in pages(a, k) {
            let label = text(v, "id").to_string();
            if !library.entries.contains(&label) && !given(v) {
                let id = library.name(text(v, "title"), text(v, "kind"), "", true);
                v["id"] = json!(id);
                cards.entries.insert(id.clone());
                keep(&mut entries, label, id)?;
            }
        }
    }
    let (mut made, mut places) = (HashMap::new(), HashMap::new());
    if !a["expected"].is_null() {
        name_story(a, b, cards, &entries, &mut made, &mut places)?;
    }
    for k in ["references", "pages", "page"] {
        for v in pages(a, k) {
            swap(v, "subject", &entries);
            if let Some(time) = v.get_mut("time").filter(|t| t.is_object()) {
                swap(time, "era", &entries);
            }
            for l in items(v, "links") {
                swap(l, "target", &entries);
            }
            for x in items(v, "parts") {
                for key in ["speaker", "learner", "target"] {
                    swap(x, key, &entries);
                }
                if let Some(time) = x.get_mut("time").filter(|t| t.is_object()) {
                    swap(time, "era", &entries);
                }
                swap_all(x, "refs", &entries);
                for l in items(x, "balloons") {
                    swap(l, "speaker", &entries);
                }
                swap(x, "event", &made);
                swap_all(x, "threads", &made);
                swap(x, "destination", &places);
            }
        }
    }
    name_parts(
        a,
        b,
        if a["expected"].is_null() {
            library
        } else {
            cards
        },
    )?;
    let mut named = Map::new();
    for (label, id) in entries.into_iter().chain(made).chain(places) {
        if label != id {
            named.insert(label, json!(id));
        }
    }
    Ok(json!(named))
}
fn pages<'a>(a: &'a mut Value, k: &str) -> Vec<&'a mut Value> {
    match a.get_mut(k) {
        Some(Value::Array(list)) => list.iter_mut().filter(|v| v.is_object()).collect(),
        Some(v) if v.is_object() => vec![v],
        _ => vec![],
    }
}
/// Whether this is an edit, so the save itself can say what is wrong with its ID.
fn given(v: &Value) -> bool {
    v["version"].as_i64().unwrap_or_default() != 0
}
fn keep(map: &mut HashMap<String, String>, label: String, id: String) -> Result<()> {
    ensure!(
        label.is_empty() || map.insert(label.clone(), id).is_none(),
        "Two new things are both labelled {label}"
    );
    Ok(())
}
/// The ID for a new card, from its folder and stage or from its own name.
pub fn id(b: &Book, names: &mut Names, p: &Page, parent: &str, stage: &str) -> String {
    let slot = b.folder_type(parent).and_then(|t| t.stage(stage));
    // A folder has a name of its own wherever it is.
    let Some(s) = slot.filter(|_| !b.folder(p)) else {
        return names.name(&p.title, &p.kind, b.section(parent), false);
    };
    names.slot(
        parent,
        stage,
        own_name(s.many, &p.title, &p.subject, &p.kind),
    )
}
fn own_name<'a>(many: bool, title: &'a str, subject: &'a str, kind: &'a str) -> Option<&'a str> {
    let named = [title, subject, kind].into_iter().find(|x| !x.is_empty());
    many.then_some(named.unwrap_or_default())
}
#[derive(Clone, Default)]
struct Spot {
    index: usize,
    label: String,
    page: String,
    parent: String,
    stage: String,
}
// A card and its place in the story share an ID. Showing it again needs another.
// Folders come before what they hold, because a stage's ID starts with its folder's.
fn name_story(
    a: &mut Value,
    b: &Book,
    names: &mut Names,
    entries: &HashMap<String, String>,
    made: &mut HashMap<String, String>,
    places: &mut HashMap<String, String>,
) -> Result<()> {
    let mut order: Vec<(bool, Spot)> = items(a, "order")
        .enumerate()
        .map(|(index, o)| {
            let get = |k| text(o, k).to_string();
            let (label, page, parent, stage) =
                (get("id"), get("page"), get("parent"), get("stage"));
            let aside = !matches!(text(o, "mode"), "" | "ordered");
            (
                aside,
                Spot {
                    index,
                    label,
                    page,
                    parent,
                    stage,
                },
            )
        })
        .collect();
    order.sort_by_key(|(aside, spot)| (*aside, spot.index));
    let order: Vec<Spot> = order.into_iter().map(|x| x.1).collect();
    let mut cards = HashMap::new();
    for v in pages(a, "pages") {
        cards.insert(text(v, "id").to_string(), v.clone());
    }
    let old = |v: &Value| {
        let label = text(v, "id");
        given(v) || (!label.is_empty() && b.pages.iter().any(|p| p.id == label))
    };
    let known = |id: &str| b.order.iter().any(|o| o.id == id);
    let mut taken: Vec<String> = b.order.iter().map(|o| o.id.clone()).collect();
    let mut placed = vec![];
    for spot in &order {
        let mut page = made.get(&spot.page).unwrap_or(&spot.page).clone();
        if !spot.page.is_empty()
            && !made.contains_key(&spot.page)
            && let Some(v) = cards.get(&spot.page).filter(|v| !old(v))
        {
            page = new_id(v, spot, b, names, entries, &order, &cards, places);
            keep(made, spot.page.clone(), page.clone())?;
        }
        let mut id = spot.label.clone();
        if !known(&id) {
            id = free(&page, |x| taken.iter().any(|t| t == x));
            taken.push(id.clone());
            keep(places, spot.label.clone(), id.clone())?;
        }
        placed.push((spot.index, page, id));
    }
    let mut all: Vec<_> = items(a, "order").collect();
    for (index, page, id) in placed {
        all[index]["page"] = json!(page);
        all[index]["id"] = json!(id);
        swap(all[index], "parent", places);
    }
    // One card takes its place from the request. Plans have none.
    let alone = Spot {
        parent: text(a, "parent").into(),
        stage: text(a, "stage").into(),
        ..Default::default()
    };
    for (k, spot) in [("page", &alone), ("pages", &Spot::default())] {
        for v in pages(a, k) {
            if old(v) {
                continue;
            }
            let label = text(v, "id").to_string();
            let id = if let Some(id) = made.get(&label) {
                id.clone()
            } else {
                let id = new_id(v, spot, b, names, entries, &order, &cards, places);
                keep(made, label, id.clone())?;
                id
            };
            v["id"] = json!(id);
        }
    }
    Ok(())
}
#[allow(clippy::too_many_arguments)]
fn new_id(
    v: &Value,
    spot: &Spot,
    b: &Book,
    names: &mut Names,
    entries: &HashMap<String, String>,
    order: &[Spot],
    cards: &HashMap<String, Value>,
    places: &HashMap<String, String>,
) -> String {
    let above = |label: &str| order.iter().find(|o| !label.is_empty() && o.label == label);
    // The folder's kind and title, from the request or from the story.
    let folder = above(&spot.parent).and_then(|o| cards.get(&o.page));
    let t = match folder {
        Some(v) => b.types.iter().find(|t| t.name == text(v, "kind")),
        None => b.folder_type(&spot.parent),
    };
    let (title, kind, subject) = (text(v, "title"), text(v, "kind"), text(v, "subject"));
    let folder = kind == "Sequence" || b.types.iter().any(|t| t.name == kind);
    if let Some(s) = t.and_then(|t| t.stage(&spot.stage)).filter(|_| !folder) {
        let parent = places.get(&spot.parent).unwrap_or(&spot.parent);
        let subject = entries.get(subject).map_or(subject, String::as_str);
        return names.slot(parent, &s.id, own_name(s.many, title, subject, kind));
    }
    let mut section = b.section(&spot.parent);
    let mut at = spot.parent.as_str();
    // A request can hold a loop, which the save then refuses.
    for _ in 0..order.len() {
        let Some(o) = above(at) else { break };
        let Some(v) = cards.get(&o.page) else {
            section = b.section(at);
            break;
        };
        if !text(v, "title").is_empty() {
            section = text(v, "title");
            break;
        }
        at = &o.parent;
    }
    names.name(title, kind, section, false)
}
/// read_plans lists a shared beat in each of its threads. Sending it back in another
/// one would make a copy.
fn shared_already(b: &Book, page: &str, beat: &str) -> Result<()> {
    for p in b.pages.iter().filter(|p| p.threaded()) {
        let here = |x: &&Part| x.id == beat && x.threads().iter().any(|t| t == page);
        ensure!(
            !p.parts.iter().any(|x| here(&x)),
            "Beat {beat} is shared from {}. Leave it out of {page}, and edit it in {}.",
            p.id,
            p.id
        );
    }
    Ok(())
}
fn name_parts(a: &mut Value, b: &Book, names: &mut Names) -> Result<()> {
    let mut home: HashMap<String, String> = b
        .order
        .iter()
        .map(|o| (o.id.clone(), o.page.clone()))
        .collect();
    home.extend(items(a, "order").map(|o| (text(o, "id").into(), text(o, "page").into())));
    let mut parts: HashMap<String, HashMap<String, String>> = HashMap::new();
    let mut beats: HashMap<String, Vec<String>> = HashMap::new();
    for k in ["references", "pages", "page"] {
        for v in pages(a, k) {
            let page = text(v, "id").to_string();
            let old =
                |names: &Names, id: &str| names.parts.get(id).is_some_and(|p| p.contains(&page));
            let mut here = items(v, "parts")
                .map(|x| text(x, "id").to_string())
                .filter(|id| old(names, id))
                .collect();
            for x in items(v, "parts") {
                let label = text(x, "id").to_string();
                if old(names, &label) {
                    continue;
                }
                shared_already(b, &page, &label)?;
                // The save explains a passage that cannot be read.
                let Ok(part) = serde_json::from_value::<Part>(x.clone()) else {
                    continue;
                };
                let id = names.part(&page, &part, &here);
                here.insert(id.clone());
                x["id"] = json!(id);
                if text(x, "kind") == "beat" && !label.is_empty() {
                    beats.entry(label.clone()).or_default().push(id.clone());
                }
                keep(parts.entry(page.clone()).or_default(), label, id.clone())?;
                names.parts.entry(id).or_default().insert(page.clone());
            }
        }
    }
    for k in ["references", "pages", "page"] {
        for v in pages(a, k) {
            let own = parts.get(text(v, "id")).cloned().unwrap_or_default();
            for x in items(v, "parts") {
                swap(x, "passage", &own);
                if k == "references" {
                    continue;
                }
                // A label means the beat beside it first, then one anywhere in the request.
                for cause in items(x, "because") {
                    let label = cause.as_str().unwrap_or_default();
                    let found = own.get(label).or_else(|| match beats.get(label) {
                        Some(list) if list.len() == 1 => list.first(),
                        _ => None,
                    });
                    if let Some(id) = found {
                        *cause = json!(id);
                    } else {
                        ensure!(
                            !beats.contains_key(label),
                            "Two new beats are both labelled {label}, so because cannot tell which is meant"
                        );
                    }
                }
                if let Some(map) = home.get(text(x, "destination")).and_then(|p| parts.get(p)) {
                    swap_all(x, "passages", map);
                }
            }
        }
    }
    Ok(())
}
