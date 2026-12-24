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
        appearances.push(json!({"placement":place,"title":card.title,"kind":card.kind,"version":card.version,"dialogue":dialogue,
            "mentions":card.parts.iter().filter(|p|p.refs.iter().any(|r|r==id)).collect::<Vec<_>>(),
            "unlocks":(card.subject==id).then_some(&card.parts)}));
    }
    Ok(json!({"entry":entry,"connections":connections,"appearances":appearances}))
}

// Accumulate authored reader entries through a specific point. Never serialize a
// library page, portrait, author note, or invisible passage into the reader view.
pub fn journal(book: &Book, a: &Value) -> Result<Value> {
    let route = crate::composition::route(book, a)?;
    let end = required(a, "placement")?;
    let mut entries = vec![];
    for place in book.visible(&route) {
        let page = book.page(&place.page)?;
        if !page.subject.is_empty() {
            let passages = crate::composition::audience(book, page, &route)?;
            if !passages.is_empty() {
                entries.push(json!({"subject":page.subject,"name":book.page(&page.subject)?.title,"kind":page.kind,"passages":passages}));
            }
        }
        if place.id == end {
            return Ok(json!(entries));
        }
    }
    anyhow::bail!("That point is outside this route")
}
