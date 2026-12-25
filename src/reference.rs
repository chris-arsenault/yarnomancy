use crate::{model::*, store::required};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};

// Follow both directions without pulling unscoped, incoming references into a product.
pub fn inspect(book: &Book, id: &str, character: bool) -> Result<Value> {
    let entry = book
        .library
        .iter()
        .find(|p| p.id == id)
        .context("Unknown reference in this edition")?;
    ensure!(
        !character || entry.kind == "Character",
        "Select a character"
    );
    let mut connections = vec![];
    for from in &book.library {
        for edge in &from.links {
            if from.id == id || edge.target == id {
                let to = book.page(&edge.target)?;
                if from.removed || to.removed {
                    continue;
                }
                connections.push(json!({"from":from.id,"source":from.title,"verb":edge.verb,"to":to.id,"target":to.title,"detail":edge.detail}));
            }
        }
        if !from.removed
            && from
                .parts
                .iter()
                .any(|p| p.refs.iter().any(|r| r == id) || p.speaker() == id)
        {
            connections.push(json!({"from":from.id,"source":from.title,"verb":"mentions","to":id,"target":entry.title}));
        }
    }
    let mut appearances = vec![];
    for place in &book.order {
        let card = book.page(&place.page)?;
        if !card.references().any(|r| r == id) {
            continue;
        }
        let mut dialogue = vec![];
        for (i, part) in card.parts.iter().enumerate() {
            if part.speaker() == id || part.balloons().iter().any(|l| l.speaker == id) {
                dialogue.push(json!({"part":part,"before":i.checked_sub(1).and_then(|n|card.parts.get(n)),"after":card.parts.get(i+1)}));
            }
        }
        appearances.push(json!({"placement":place,"title":book.name(card),"kind":card.kind,"version":card.version,"dialogue":dialogue,
            "mentions":card.parts.iter().filter(|p|p.refs.iter().any(|r|r==id)||p.target()==id).collect::<Vec<_>>(),
            "unlocks":(card.subject==id).then_some(&card.parts)}));
    }
    let plans: Vec<_> = book
        .pages
        .iter()
        .filter(|p| {
            p.plan()
                && p.kind != "Experience"
                && (p.subject == id || p.references().any(|r| r == id))
        })
        .map(|p| json!({"id":p.id,"kind":p.kind,"title":p.title,"subject":p.subject == id}))
        .collect();
    Ok(json!({"entry":entry,"connections":connections,"appearances":appearances,"plans":plans}))
}

// Accumulate authored reader entries through a specific point. Never serialize a
// library page, portrait, author note, or invisible passage into the reader view.
pub fn journal(book: &Book, a: &Value) -> Result<Value> {
    let route = crate::composition::route(book, a)?;
    let end = required(a, "placement")?;
    let mut entries = vec![];
    let mut reached = std::collections::HashSet::new();
    for place in book.visible(&route) {
        reached.insert(place.id.as_str());
        let page = book.page(&place.page)?;
        if !page.subject.is_empty() {
            let passages = crate::composition::audience(book, page, &route)?;
            if !passages.is_empty() {
                entries.push(json!({"subject":page.subject,"name":book.page(&page.subject)?.title,"kind":page.kind,"passages":passages}));
            }
        }
        if place.id == end {
            let found = crate::store::strings(a, "found")?;
            if !found.is_empty() {
                let completed: Vec<_> = book
                    .order
                    .iter()
                    .filter(|o| reached.contains(o.id.as_str()))
                    .map(|o| book.game(o).key)
                    .collect();
                let mut available = crate::composition::discoveries(
                    book,
                    &json!({"route":route,"completed":completed}),
                )?;
                for id in found {
                    let index = available
                        .iter()
                        .position(|d| {
                            d["placement"] == id
                                && (d["parent"].as_str().unwrap_or_default().is_empty()
                                    || reached.contains(d["parent"].as_str().unwrap_or_default()))
                        })
                        .context("Discovery unavailable or already recorded at this point")?;
                    entries.push(available.swap_remove(index));
                }
            }
            return Ok(json!(entries));
        }
    }
    anyhow::bail!("That point is outside this route")
}
