use crate::{model::*, store::*};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};

// Only project fields that appear to the audience. A screen can draw from
// several placements. A mission can in turn embed individual scenes.
struct Reader<'a> {
    book: &'a Book,
    route: Vec<String>,
    visible: Vec<&'a Place>,
}
impl Reader<'_> {
    fn passage(&self, part: &Part) -> Result<Vec<Value>> {
        if !active(&part.guard, &self.route)
            || matches!(
                part.kind(),
                "screen" | "note" | "beat" | "outcome" | "requirement" | "unit"
            )
        {
            return Ok(vec![]);
        }
        if part.kind() == "slot" {
            let Some(place) = self.visible.iter().find(|p| p.id == part.destination()) else {
                return Ok(vec![]);
            };
            let source = self.book.page(&place.page)?;
            return self.material(source, part.passages());
        }
        let image = matches!(part.kind(), "panel" | "image");
        // Drafts can hold passages nobody has written or drawn yet.
        if !written(part) {
            return Ok(vec![]);
        }
        let name = |id: &str| -> Result<String> {
            Ok(if id.is_empty() {
                String::new()
            } else {
                self.book.page(id)?.title.clone()
            })
        };
        let speech = part
            .balloons()
            .iter()
            .map(|l| Ok(json!({"speaker":name(&l.speaker)?,"text":l.body,"x":l.x,"y":l.y})))
            .collect::<Result<Vec<_>>>()?;
        Ok(vec![
            json!({"id":part.id,"kind":part.kind(),"speaker":name(part.speaker())?,
                "text":if image{part.caption()}else{&part.body},
                "caption":if goal(part){part.caption()}else{""},
                "direction":if part.kind()=="line"{part.direction()}else{""},
                "alt":part.alt(),"art":if image{part.art()}else{""},"crop":part.crop(),"treatment":part.treatment(),
                "passage":part.passage(),"anchor":part.anchor(),"category":part.category(),"display":part.display(),
                "span":part.dimensions().0,"height":part.dimensions().1,"balloons":speech,
                "sets":goal(part).then_some(&part.cue),
                "chosen":goal(part).then(||self.route.contains(&part.cue))
            }),
        ])
    }
    fn material(&self, page: &Page, ids: &[String]) -> Result<Vec<Value>> {
        if self.book.is_gameplay(page) {
            return Ok(vec![]);
        }
        let mut result = vec![];
        if ids.is_empty() || page.parts.first().is_some_and(|b| ids.contains(&b.id)) {
            for (label, text) in &page.fields {
                if !text.is_empty() {
                    result.push(json!({"kind":"field","label":label,"text":text}));
                }
            }
            if !page.audio.is_empty() {
                result.push(json!({"kind":"audio","audio":page.audio}));
            }
        }
        let mut shown = true;
        for b in &page.parts {
            if b.kind() == "screen" {
                shown = active(&b.guard, &self.route)
            }
            if shown && (ids.is_empty() || ids.contains(&b.id)) {
                result.extend(self.passage(b)?);
            }
        }
        // Dossier and lore cards add to the reader's journal.
        if !page.subject.is_empty() {
            for passage in &mut result {
                passage["about"] = json!(page.subject);
            }
        }
        Ok(result)
    }
    // Whether what follows depends on how a mission ends.
    fn ends(&self, part: &Part) -> bool {
        if part.kind() == "slot" {
            return self
                .visible
                .iter()
                .find(|p| p.id == part.destination())
                .and_then(|p| self.book.page(&p.page).ok())
                .is_some_and(|p| {
                    p.parts
                        .iter()
                        .filter(|b| part.passages().is_empty() || part.passages().contains(&b.id))
                        .any(|b| self.ends(b))
                });
        }
        written(part)
            && part
                .guard
                .split_whitespace()
                .filter_map(ways)
                .flatten()
                .any(|w| w.key == "result")
    }
}
pub fn written(part: &Part) -> bool {
    if matches!(part.kind(), "panel" | "image") {
        !(part.art().is_empty() && part.caption().trim().is_empty() && part.balloons().is_empty())
    } else if part.kind() == "unit" {
        !(part.target().is_empty() && part.body.trim().is_empty())
    } else {
        !part.body.trim().is_empty()
    }
}
// A choice or a side goal, with a line under it saying what is at stake.
fn goal(part: &Part) -> bool {
    matches!(part.kind(), "option" | "optional")
}
/// The route in a request, with the outcomes that follow from it.
pub fn route(book: &Book, a: &Value) -> Result<Vec<String>> {
    let route = strings(a, "route")?;
    book.check_route(&route)?;
    Ok(book.resolve(&route))
}
pub fn audience(b: &Book, p: &Page, route: &[String]) -> Result<Vec<Value>> {
    Reader {
        book: b,
        route: route.to_vec(),
        visible: b.visible(route),
    }
    .material(p, &[])
}
// A discovery is available when its level and its own condition are visible.
// It never advances the story or sets outcomes merely by existing.
pub fn discoveries(b: &Book, a: &Value) -> Result<Vec<Value>> {
    let route = route(b, a)?;
    let within = b.within(s(a, "within"))?;
    let completed = strings(a, "completed")?;
    let reader = Reader {
        book: b,
        visible: b.visible(&route),
        route,
    };
    let mut out = vec![];
    for place in &b.order {
        if place.mode != Mode::Unordered
            || {
                let g = b.game(place);
                g.banter && a["banter"] != true
                    || !g.after.is_empty() && !completed.contains(&g.after)
            }
            || (!place.parent.is_empty() && !within.contains(place.id.as_str()))
            || !active(&place.guard, &reader.route)
            || (!place.parent.is_empty() && !reader.visible.iter().any(|x| x.id == place.parent))
        {
            continue;
        }
        let page = b.page(&place.page)?;
        let passages = reader.material(page, &[])?;
        if !passages.is_empty() {
            out.push(json!({"placement":place.id,"parent":place.parent,"game":Some(b.game(place)).filter(|g|*g!=PlacementGame::default()),"page_id":page.id,"kind":page.kind,"subject":page.subject,"passages":passages}));
        }
    }
    Ok(out)
}
fn window_screens(all: Vec<Value>, book: &Book, a: &Value) -> Value {
    let total = all.len();
    let cursor = a["cursor"].as_u64().unwrap_or(0) as usize;
    let limit = a["limit"].as_u64().unwrap_or(5).clamp(1, 10) as usize;
    let toc: Vec<Value> = all
        .iter()
        .enumerate()
        .map(|(index, item)| {
            let page_id = s(item, "page_id");
            let title = if !page_id.is_empty() {
                book.page(page_id).map(|p| book.name(p)).unwrap_or_default()
            } else {
                s(item, "screen").to_owned()
            };
            json!({
                "index": index,
                "placement": item["placement"],
                "page_id": item["page_id"],
                "kind": item["kind"],
                "screen": item["screen"],
                "sources": item["sources"],
                "title": title,
                "ends": item["ends"],
            })
        })
        .collect();
    let mut screens = Vec::new();
    let mut bytes = 0usize;
    let budget = 200_000usize;
    for item in all.into_iter().skip(cursor).take(limit) {
        let size = item.to_string().len();
        if !screens.is_empty() && bytes + size > budget {
            break;
        }
        bytes += size;
        screens.push(item);
    }
    let next_idx = cursor + screens.len();
    let next = (next_idx < total).then_some(next_idx);
    json!({
        "screens": screens,
        "toc": toc,
        "cursor": cursor,
        "next": next,
        "total": total,
    })
}

pub fn reading_window(b: &Book, a: &Value) -> Result<Value> {
    Ok(window_screens(reading(b, a)?, b, a))
}
pub fn experience_window(book: &Book, a: &Value) -> Result<Value> {
    Ok(window_screens(experience(book, a)?, book, a))
}

/// The story in order, a card or one of its screens at a time.
pub fn reading(b: &Book, a: &Value) -> Result<Vec<Value>> {
    // Without a placement, read to the end.
    let end = s(a, "placement");
    let route = route(b, a)?;
    let part_of = b.within(s(a, "within"))?;
    let r = Reader {
        book: b,
        visible: b.visible(&route),
        route,
    };
    let mut out = vec![];
    let mut empty = vec![];
    for place in &r.visible {
        let before = out.len();
        let page = b.page(&place.page)?;
        if page.parts.is_empty() {
            let passages = r.material(page, &[])?;
            if part_of.contains(place.id.as_str()) && !passages.is_empty() {
                out.push(json!({"placement":place.id,"page_id":page.id,"kind":page.kind,"passages":passages}));
            }
        }
        for group in page.parts.chunk_by(|_, next| next.kind() != "screen") {
            let screen = (group[0].kind() == "screen").then_some(&group[0]);
            if !part_of.contains(place.id.as_str())
                || screen.is_some_and(|x| !active(&x.guard, &r.route))
            {
                continue;
            }
            let ids: Vec<_> = group.iter().map(|x| x.id.clone()).collect();
            let passages = r.material(page, &ids)?;
            let ends = group.iter().any(|x| x.kind() != "screen" && r.ends(x));
            if ends || !passages.is_empty() {
                out.push(json!({"placement":place.id,"page_id":page.id,"kind":page.kind,"screen":screen.map(|x|&x.id),"passages":passages,"ends":ends.then_some(true)}));
            }
        }
        if before == out.len()
            && part_of.contains(place.id.as_str())
            && b.order.iter().any(|o| {
                o.mode == Mode::Unordered && o.parent == place.id && active(&o.guard, &r.route)
            })
        {
            empty.push((before, *place));
        }
        if place.id == end {
            break;
        }
    }
    ensure!(
        end.is_empty() || r.visible.iter().any(|p| p.id == end),
        "That point is outside this route"
    );
    // Give a level containing only finds a place to open them.
    for (at, place) in empty.into_iter().rev() {
        let group = b.within(&place.id)?;
        if !out[at..]
            .iter()
            .any(|s| group.contains(s["placement"].as_str().unwrap_or_default()))
        {
            out.insert(at,json!({"placement":place.id,"page_id":place.page,"kind":b.page(&place.page)?.kind,"passages":[]}));
        }
    }
    Ok(out)
}
pub fn experience(book: &Book, a: &Value) -> Result<Vec<Value>> {
    let route = route(book, a)?;
    let r = Reader {
        book,
        visible: book.visible(&route),
        route,
    };
    let id = required(a, "experience")?;
    let plan = book
        .pages
        .iter()
        .find(|p| p.id == id)
        .context("Select an experience in this edition")?;
    ensure!(plan.kind == "Experience", "Choose an experience");
    let end = s(a, "screen");
    let only = s(a, "within");
    ensure!(
        only.is_empty()
            || plan
                .parts
                .iter()
                .any(|p| p.kind() == "screen" && p.id == only),
        "With experience, within is the ID of one of its screens"
    );
    let mut out = vec![];
    for group in plan.parts.chunk_by(|_, next| next.kind() != "screen") {
        let screen = &group[0];
        if !active(&screen.guard, &r.route) {
            continue;
        }
        let mut passages = vec![];
        let mut sources = vec![];
        for b in &group[1..] {
            let material = r.passage(b)?;
            if !material.is_empty() && b.kind() == "slot" {
                sources.push(b.destination());
            }
            passages.extend(material)
        }
        let ends = group[1..].iter().any(|b| r.ends(b));
        if (ends || !passages.is_empty()) && (only.is_empty() || only == screen.id) {
            out.push(json!({"screen":screen.id,"sources":sources,"passages":passages,"ends":ends.then_some(true)}));
        }
        if screen.id == end {
            return Ok(out);
        }
    }
    ensure!(end.is_empty(), "Select a screen on this route");
    Ok(out)
}

/// One card or folder of the manuscript as writing, every branch included.
pub fn text(book: &Book, e: &Edition, within: &str) -> Result<Value> {
    ensure!(
        !within.trim().is_empty(),
        "Supply within (a card or folder placement ID from read_index)"
    );
    let part_of = book.within(within)?;
    ensure!(
        part_of.len() <= 25,
        "That folder has {} placements (limit 25). Pass a narrower within folder, or use read_index and read_pages.",
        part_of.len()
    );
    let name = |id: &str| book.page(id).map_or("", |p| p.title.as_str());
    let passage = |x: &Part| {
        let image = matches!(x.kind(), "panel" | "image");
        let speech: Vec<_> = x
            .balloons()
            .iter()
            .map(|l| json!({"speaker":name(&l.speaker),"text":l.body}))
            .collect();
        json!({"id":x.id,"kind":x.kind(),"speaker":name(x.speaker()),"direction":x.direction(),
            "text":if image{x.caption()}else{&x.body},"alt":x.alt(),"brief":if image{&x.body}else{""},"treatment":x.treatment(),
            "passage":x.passage(),"anchor":x.anchor(),"category":x.category(),"display":x.display(),
            "framing":x.shot()[0],"angle":x.shot()[1],"focus":x.shot()[2],
            "balloons":speech,"only_if":x.guard,"caption":if goal(x){x.caption()}else{""},"sets":if SETTERS.contains(&x.kind()){&x.cue}else{""},"shows":x.destination(),
            "cue":if x.kind()=="requirement"{&x.cue}else{""},"target":x.target(),"target_name":name(x.target()),"count":x.count(),"role":x.unit_role(),"refs":x.refs})
    };
    let mut cards = book
        .order
        .iter()
        .filter(|o| part_of.contains(o.id.as_str()))
        .map(|o| {
            let p = book.page(&o.page)?;
            let passages: Vec<_> = p
                .parts
                .iter()
                .filter(|x| x.kind() != "note")
                .map(passage)
                .collect();
            Ok(
                json!({"placement":o.id,"page_id":p.id,"kind":p.kind,"title":book.name(p),"author_only":book.is_gameplay(p).then_some(true),"mode":o.mode,"parent":o.parent,"fields":p.fields,"audio":p.audio,"time":p.time,
                "only_if":book.conditions(o).join(" "),"passages":passages}),
            )
        })
        .collect::<Result<Vec<_>>>()?;
    let discoveries: Vec<_> = cards
        .iter()
        .filter(|v| v["mode"] == "unordered")
        .cloned()
        .collect();
    let unplaced: Vec<_> = cards
        .iter()
        .filter(|v| v["mode"] == "unplaced")
        .cloned()
        .collect();
    cards.retain(|v| v["mode"] == "ordered");
    Ok(
        json!({"title":e.title,"manuscript":e.product,"edition":e.id,"head":e.head,"cards":cards,"discoveries":discoveries,"unplaced":unplaced}),
    )
}
/// Beats on the other end of a cause, with the plan that holds each.
fn linked(book: &Book, wanted: impl Fn(&Part) -> bool) -> Vec<Value> {
    let plans = book.pages.iter().filter(|p| p.plan());
    plans
        .flat_map(|p| p.parts.iter().map(move |b| (p, b)))
        .filter(|(_, b)| wanted(b))
        .map(|(p, b)| json!({"beat":b.id,"plan":p.id,"text":b.body}))
        .collect()
}
pub fn story(book: &Book, a: &Value) -> Result<Value> {
    let route = route(book, a)?;
    let order = book.visible(&route);
    let mut result = vec![];
    let include_writing = !s(a, "id").is_empty();
    for page in book
        .pages
        .iter()
        .filter(|p| p.plan() && (s(a, "id").is_empty() || s(a, "id") == p.id))
    {
        let mut last = None;
        let mut steps = vec![];
        for (home, step) in book.beats(page) {
            let at = order.iter().position(|p| p.id == step.destination());
            let gap = last
                .zip(at)
                .map(|(a, b): (usize, usize)| b.abs_diff(a).saturating_sub(1));
            if at.is_some() {
                last = at
            }
            let mut intersections = vec![];
            for other in book.pages.iter().filter(|p| p.id != page.id && p.plan()) {
                if other.parts.iter().any(|b| {
                    b.id == step.id
                        || (!step.destination().is_empty() && b.destination() == step.destination())
                        || (!step.event().is_empty() && b.event() == step.event())
                        || b.event() == page.id
                }) || step.threads().contains(&other.id)
                {
                    intersections.push(json!({"id":other.id,"title":other.title}));
                }
            }
            let source = at.map(|i| book.page(&order[i].page)).transpose()?;
            let writing = if include_writing {
                source.map(|p| {
                    p.parts
                        .iter()
                        .filter(|b| step.passages().is_empty() || step.passages().contains(&b.id))
                        .collect::<Vec<_>>()
                })
            } else {
                None
            };
            steps.push(json!({"step":step,"shared_from":(home.id!=page.id).then_some(&home.id),"because":linked(book,|b|step.because().contains(&b.id)),"led_to":linked(book,|b|b.because().contains(&step.id)),"source":source.map(|p|book.name(p)),"writing":writing,"active":active(&step.guard,&route)&&(step.destination().is_empty()||at.is_some()),"position":at.map(|i|i+1),"intervening_cards":gap,"intersections":intersections}));
        }
        result.push(json!({"title":page.title,"id":page.id,"kind":page.kind,"version":page.version,"synopsis":page.synopsis,"subject":page.subject,"time":page.time,"steps":steps}));
    }
    Ok(json!(result))
}

fn exchange(b: &Book, a: &Value) -> Result<Value> {
    let p = b.page(required(a, "page_id")?)?;
    let first = required(a, "part_id")?;
    let last = if s(a, "through").is_empty() {
        first
    } else {
        s(a, "through")
    };
    let i = p
        .parts
        .iter()
        .position(|x| x.id == first)
        .context("Start of exchange absent")?;
    let j = p
        .parts
        .iter()
        .position(|x| x.id == last)
        .context("End of exchange absent")?;
    ensure!(j >= i, "Select the exchange in reading order");
    let parts = &p.parts[i..=j];
    let people = b
        .library
        .iter()
        .filter(|x| {
            parts
                .iter()
                .any(|l| l.speaker() == x.id || l.balloons().iter().any(|v| v.speaker == x.id))
        })
        .map(|p| json!({"id":p.id,"title":p.title}))
        .collect::<Vec<_>>();
    Ok(
        json!({"parts":parts,"cast":people,"previous":i.checked_sub(1).map(|n|&p.parts[n]),"next":p.parts.get(j+1)}),
    )
}
pub async fn compare(db: &mut Db, e: &Edition, a: &Value) -> Result<Value> {
    let other = edition(db, required(a, "other")?).await?;
    ensure!(
        e.product == other.product && e.id != other.id,
        "Choose another edition of this manuscript"
    );
    let old = book(db, &other).await?;
    let now = book(db, e).await?;
    let before = exchange(&old, a).ok();
    let after = exchange(&now, a).ok();
    ensure!(
        before.is_some() || after.is_some(),
        "Select an exchange in either version"
    );
    Ok(json!({"before":before,"after":after,"head":e.head}))
}

#[cfg(test)]
mod game_tests {
    use super::*;
    #[test]
    fn optional_dialogue_is_separate_from_finds() -> Result<()> {
        let mut b = Book::default();
        let p: Page = serde_json::from_value(
            json!({"id":"x","title":"Talk","kind":"Dialogue","parts":[{"id":"say","body":"Hello","kind":"line","speaker":"s"}]}),
        )?;
        b.library.push(Page {
            id: "s".into(),
            kind: "Character".into(),
            ..Page::default()
        });
        b.pages.push(p);
        for id in ["talk", "find"] {
            b.order.push(serde_json::from_value(json!({"page":"x","mode":"unordered","id":id,"game":{"anywhere":true,"banter":id=="talk"},"guard":"door=open"}))?);
        }
        b.validate(&[])?;
        assert!(discoveries(&b, &json!({}))?.is_empty());
        let found = discoveries(&b, &json!({"route":["door=open"]}))?;
        assert_eq!(found.len(), 1);
        assert_eq!(found[0]["placement"], "find");
        Ok(())
    }
}
