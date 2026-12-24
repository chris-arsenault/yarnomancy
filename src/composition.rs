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
            || matches!(part.kind.as_str(), "screen" | "note" | "beat")
        {
            return Ok(vec![]);
        }
        if part.kind == "slot" {
            let Some(place) = self.visible.iter().find(|p| p.id == part.destination) else {
                return Ok(vec![]);
            };
            let source = self.book.page(&place.page)?;
            return self.material(source, &part.passages);
        }
        let image = matches!(part.kind.as_str(), "panel" | "image");
        // Drafts can hold passages nobody has written yet.
        if !image && part.body.trim().is_empty() {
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
            .balloons
            .iter()
            .map(|l| Ok(json!({"speaker":name(&l.speaker)?,"text":l.body,"x":l.x,"y":l.y})))
            .collect::<Result<Vec<_>>>()?;
        Ok(vec![
            json!({"kind":part.kind,"speaker":name(&part.speaker)?,
                "text":if image{&part.caption}else{&part.body},
                "direction":if part.kind=="line"{&part.direction}else{""},
                "art":if image{&part.art}else{""},"crop":part.crop,"span":part.span,"height":part.height,"balloons":speech,
                "chosen":part.kind=="option" && self.route.contains(&part.cue)
            }),
        ])
    }
    fn material(&self, page: &Page, ids: &[String]) -> Result<Vec<Value>> {
        let mut result = vec![];
        let mut shown = true;
        for b in &page.parts {
            if b.kind == "screen" {
                shown = active(&b.guard, &self.route)
            }
            if shown && (ids.is_empty() || ids.contains(&b.id)) {
                result.extend(self.passage(b)?);
            }
        }
        Ok(result)
    }
}
pub fn audience(b: &Book, p: &Page, route: &[String]) -> Result<Vec<Value>> {
    Reader {
        book: b,
        route: route.to_vec(),
        visible: b.visible(route),
    }
    .material(p, &[])
}
pub fn experience(book: &Book, a: &Value) -> Result<Vec<Value>> {
    let route = strings(a, "route")?;
    book.check_route(&route)?;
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
    let mut out = vec![];
    for group in plan.parts.chunk_by(|_, next| next.kind != "screen") {
        let screen = &group[0];
        if !active(&screen.guard, &r.route) {
            continue;
        }
        let mut passages = vec![];
        for b in &group[1..] {
            passages.extend(r.passage(b)?)
        }
        if !passages.is_empty() {
            out.push(json!({"screen":screen.id,"passages":passages}));
        }
        if screen.id == end {
            return Ok(out);
        }
    }
    ensure!(end.is_empty(), "Select a screen on this route");
    Ok(out)
}

/// The whole manuscript as writing, every branch included.
pub fn text(book: &Book, e: &Edition) -> Result<Value> {
    let name = |id: &str| book.page(id).map_or("", |p| p.title.as_str());
    let passage = |x: &Part| {
        let image = matches!(x.kind.as_str(), "panel" | "image");
        let speech: Vec<_> = x
            .balloons
            .iter()
            .map(|l| json!({"speaker":name(&l.speaker),"text":l.body}))
            .collect();
        json!({"id":x.id,"kind":x.kind,"speaker":name(&x.speaker),"direction":x.direction,
            "text":if image{&x.caption}else{&x.body},"brief":if image{&x.body}else{""},
            "balloons":speech,"only_if":x.guard,"sets":if x.kind=="option"{&x.cue}else{""},"shows":x.destination})
    };
    let cards = book
        .order
        .iter()
        .map(|o| {
            let p = book.page(&o.page)?;
            let passages: Vec<_> = p
                .parts
                .iter()
                .filter(|x| x.kind != "note")
                .map(passage)
                .collect();
            Ok(
                json!({"placement":o.id,"page_id":p.id,"kind":p.kind,"title":p.title,
                "only_if":book.conditions(o).join(" "),"passages":passages}),
            )
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(json!({"title":e.title,"manuscript":e.product,"edition":e.id,"head":e.head,"cards":cards}))
}
pub fn story(book: &Book, a: &Value) -> Result<Value> {
    let route = strings(a, "route")?;
    book.check_route(&route)?;
    let order = book.visible(&route);
    let mut result = vec![];
    for page in book
        .pages
        .iter()
        .filter(|p| p.plan() && (s(a, "id").is_empty() || s(a, "id") == p.id))
    {
        let mut last = None;
        let mut steps = vec![];
        for step in &page.parts {
            let at = order.iter().position(|p| p.id == step.destination);
            let gap = last
                .zip(at)
                .map(|(a, b): (usize, usize)| b.abs_diff(a).saturating_sub(1));
            if at.is_some() {
                last = at
            }
            let mut intersections = vec![];
            for other in book.pages.iter().filter(|p| p.id != page.id && p.plan()) {
                if other.parts.iter().any(|b| {
                    (!step.destination.is_empty() && b.destination == step.destination)
                        || (!step.event.is_empty() && b.event == step.event)
                        || b.event == page.id
                }) {
                    intersections.push(json!({"id":other.id,"title":other.title}));
                }
            }
            let source = at.map(|i| book.page(&order[i].page)).transpose()?;
            steps.push(json!({"step":step,"source":source.map(|p|&p.title),"writing":source.map(|p|p.parts.iter().filter(|b|step.passages.is_empty()||step.passages.contains(&b.id)).collect::<Vec<_>>()),"active":active(&step.guard,&route)&&(step.destination.is_empty()||at.is_some()),"position":at.map(|i|i+1),"intervening_cards":gap,"intersections":intersections}));
        }
        result.push(json!({"title":page.title,"id":page.id,"kind":page.kind,"version":page.version,"synopsis":page.synopsis,"steps":steps}));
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
                .any(|l| l.speaker == x.id || l.balloons.iter().any(|v| v.speaker == x.id))
        })
        .map(|p| json!({"id":p.id,"title":p.title}))
        .collect::<Vec<_>>();
    Ok(
        json!({"parts":parts,"cast":people,"previous":i.checked_sub(1).map(|n|&p.parts[n]),"next":p.parts.get(j+1)}),
    )
}
pub async fn compare(db: &mut Db, e: &Edition, a: &Value) -> Result<Value> {
    let old = book(db, e, num(a, "at")).await?;
    let now = book(db, e, 0).await?;
    let before = exchange(&old, a).ok();
    let after = exchange(&now, a).ok();
    ensure!(
        before.is_some() || after.is_some(),
        "Select an exchange in either version"
    );
    Ok(json!({"before":before,"after":after,"head":e.head}))
}
