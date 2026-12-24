use crate::{model::*, store::*};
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
                .any(|p| p.refs.iter().any(|r| r == id) || p.speaker == id)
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
            if part.speaker == id || part.balloons.iter().any(|l| l.speaker == id) {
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

// Promotion changes scope on a new revision, to one world or to every world. An
// entry shared with a world keeps the other places it already applied to.
// Pinned editions keep the local version.
pub async fn canon(db: &mut Db, a: &Value, author: &str, publish: bool) -> Result<Value> {
    let lib = library(db).await?;
    let page = lib
        .iter()
        .find(|p| p.id == s(a, "id"))
        .context("Choose a library entry")?
        .clone();
    ensure!(!page.removed, "Restore this entry before sharing it");
    let world = s(a, "world");
    if !world.is_empty() {
        crate::world::available(db, world).await?;
    }
    let target = [format!("world={world}")];
    let shared = |p: &Page| {
        p.scopes.iter().any(|x| x == "*") || (!world.is_empty() && p.applies("", &target))
    };
    let local = |p: &Page| p.scopes.iter().any(|x| x.contains("product="));
    let widen = |p: &mut Page| {
        if world.is_empty() {
            p.scopes = vec!["*".into()];
        } else {
            p.scopes.retain(|x| !x.contains("product="));
            p.scopes.push(target[0].clone());
        }
    };
    ensure!(!shared(&page), "This entry already applies there");
    let mut impacted = vec![];
    let products: Vec<(String, String, Vec<String>)> =
        sqlx::query_as("SELECT id,title,context||('world='||world) FROM product WHERE NOT removed ORDER BY title,id")
            .fetch_all(&mut *db)
            .await?;
    for (id, title, ctx) in products {
        if !page.applies(&id, &ctx) && (world.is_empty() || ctx.contains(&target[0])) {
            impacted.push(json!({"id":id,"title":title}))
        }
    }
    // Traverse only the outgoing references for this proposal.
    let mut ids = std::collections::HashSet::from([page.id.as_str()]);
    loop {
        let n = ids.len();
        for p in &lib {
            if ids.contains(p.id.as_str()) {
                ids.extend(p.references());
            }
        }
        if ids.len() == n {
            break;
        }
    }
    let dependencies: Vec<_> = lib
        .iter()
        .filter(|p| {
            !p.removed
                && p.id != page.id
                && ids.contains(p.id.as_str())
                && !shared(p)
                && (world.is_empty() || local(p))
        })
        .collect();
    let conflicts = lib
        .iter()
        .filter(|x| {
            !x.removed
                && x.id != page.id
                && x.kind == page.kind
                && x.title.eq_ignore_ascii_case(&page.title)
        })
        .collect::<Vec<_>>();
    let versions: Vec<_> = dependencies.iter().map(|p| p.version).collect();
    let report = json!({"entry":page,"products":impacted,"dependencies":dependencies,"similar":conflicts,"versions":versions});
    if !publish {
        return Ok(report);
    }
    ensure!(
        num(a, "reference_version") == page.version,
        "Entry changed. Review the new version first."
    );
    ensure!(
        json!(versions) == a.get("versions").cloned().unwrap_or(json!([])),
        "This also shares the entries it links to. Pass versions from review_canon."
    );
    let mut entries: Vec<_> = dependencies.into_iter().cloned().collect();
    entries.push(page);
    entries.iter_mut().for_each(widen);
    let saved = persist_references(db, entries, author).await?;
    Ok(json!(saved.last()))
}
