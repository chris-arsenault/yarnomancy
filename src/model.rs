use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};

pub fn uid() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
pub fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}
#[derive(Debug, Clone, Default, Deserialize, Serialize, sqlx::FromRow)]
#[serde(default, deny_unknown_fields)]
pub struct Balloon {
    pub speaker: String,
    pub body: String,
    pub x: i32,
    pub y: i32,
}
#[derive(Debug, Clone, Default, Deserialize, Serialize, sqlx::FromRow)]
#[serde(default, deny_unknown_fields)]
pub struct Part {
    pub destination: String,
    pub passages: Vec<String>,
    pub event: String,
    pub span: i32,
    pub height: i32,
    #[sqlx(skip)]
    pub balloons: Vec<Balloon>,
    pub id: String,
    pub kind: String,
    pub body: String,
    pub speaker: String,
    pub direction: String,
    pub art: String,
    pub crop: Vec<i32>,
    pub caption: String,
    pub cue: String,
    pub guard: String,
    pub refs: Vec<String>,
}
#[derive(Debug, Clone, Deserialize, Serialize, sqlx::FromRow)]
pub struct Link {
    pub verb: String,
    pub target: String,
    #[serde(default)]
    pub detail: String,
}
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Profile {
    pub aliases: String,
    pub role: String,
    pub voice: String,
    pub era: String,
}
#[derive(Debug, Clone, Default, Deserialize, Serialize, sqlx::FromRow)]
#[serde(default, deny_unknown_fields)]
pub struct Page {
    pub id: String,
    pub version: i64,
    pub kind: String,
    pub title: String,
    pub synopsis: String,
    pub notes: String,
    pub cover: String,
    pub subject: String,
    /// A deleted library entry. Lines that name it keep the name.
    pub removed: bool,
    #[sqlx(skip)]
    pub profile: Option<Profile>,
    pub scopes: Vec<String>,
    #[sqlx(skip)]
    pub parts: Vec<Part>,
    #[sqlx(skip)]
    pub links: Vec<Link>,
}
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, sqlx::FromRow)]
#[serde(default, deny_unknown_fields)]
pub struct Place {
    pub id: String,
    pub parent: String,
    pub page: String,
    pub guard: String,
}
#[derive(Debug, Clone, Default, Serialize)]
pub struct Book {
    pub pages: Vec<Page>,
    pub order: Vec<Place>,
    pub library: Vec<Page>,
}
pub const PLANS: &[&str] = &["Arc", "Thread", "Event", "Experience"];
pub const TYPES: &[&str] = &[
    "Sequence",
    "Scene",
    "Dialogue",
    "Prose",
    "Mission",
    "Tutorial",
    "Comic",
    "Illustration",
    "Choice",
    "Dossier",
    "Lore",
    "Interface",
    "Outline",
];
pub const BLOCKS: &[&str] = &[
    "beat",
    "screen",
    "slot",
    "success",
    "failure",
    "paragraph",
    "heading",
    "action",
    "line",
    "panel",
    "image",
    "briefing",
    "objective",
    "instruction",
    "interface",
    "aftermath",
    "option",
    "transition",
    "note",
];
pub fn rect(r: &[i32]) -> bool {
    r.is_empty()
        || (r.len() == 4
            && r.iter().all(|x| (0..=100).contains(x))
            && r[2] > 0
            && r[3] > 0
            && r[0] + r[2] <= 100
            && r[1] + r[3] <= 100)
}
pub fn condition(s: &str) -> bool {
    s.split_whitespace().all(|x| {
        x.split_once('=')
            .is_some_and(|(k, v)| valid_id(k) && valid_id(v))
    })
}
pub fn active(guard: &str, route: &[String]) -> bool {
    guard
        .split_whitespace()
        .all(|g| route.iter().any(|a| a == g))
}
impl Page {
    pub fn plan(&self) -> bool {
        PLANS.contains(&self.kind.as_str())
    }
    pub fn prepare(&mut self) -> Result<()> {
        if self.id.is_empty() {
            self.id = uid()
        }
        ensure!(
            valid_id(&self.id) && !self.title.trim().is_empty(),
            "Give the card a title and a valid ID"
        );
        let mut ids = HashSet::new();
        for p in &mut self.parts {
            if p.id.is_empty() {
                p.id = uid()
            }
            ensure!(
                valid_id(&p.id) && ids.insert(p.id.clone()),
                "Each passage needs a distinct ID"
            );
            ensure!(
                BLOCKS.contains(&p.kind.as_str()),
                "Unknown passage kind {}",
                p.kind
            );
            ensure!(
                rect(&p.crop) && condition(&p.guard),
                "Invalid crop or condition"
            );
            ensure!(
                (0..=6).contains(&p.span)
                    && (0..=4).contains(&p.height)
                    && (p.kind == "panel" || p.balloons.is_empty()),
                "Check panel size and lettering"
            );
            ensure!(
                p.balloons.iter().all(|l| !l.body.trim().is_empty()
                    && (0..=100).contains(&l.x)
                    && (0..=100).contains(&l.y)),
                "Give each balloon text and a position inside its panel"
            );
            if p.kind == "option" {
                ensure!(
                    !p.body.trim().is_empty()
                        && condition(&p.cue)
                        && p.cue.split_whitespace().count() == 1
                        && p.cue.trim() == p.cue,
                    "Give each choice a label and a key=value outcome"
                );
            }
            if p.kind == "line" {
                ensure!(
                    !p.speaker.is_empty(),
                    "Select a speaker for each dialogue line"
                );
            }
        }
        Ok(())
    }
    pub fn applies(&self, product: &str, context: &[String]) -> bool {
        self.scopes.iter().any(|g| {
            g == "*"
                || (!g.trim().is_empty()
                    && g.split_whitespace().all(|v| {
                        v.strip_prefix("product=")
                            .map_or_else(|| context.iter().any(|x| x == v), |id| id == product)
                    }))
        })
    }
    pub fn references(&self) -> impl Iterator<Item = &str> {
        self.links
            .iter()
            .map(|l| l.target.as_str())
            .chain((!self.subject.is_empty()).then_some(self.subject.as_str()))
            .chain(self.parts.iter().flat_map(|p| {
                p.refs
                    .iter()
                    .map(String::as_str)
                    .chain(
                        p.balloons
                            .iter()
                            .filter(|l| !l.speaker.is_empty())
                            .map(|l| l.speaker.as_str()),
                    )
                    .chain((!p.speaker.is_empty()).then_some(p.speaker.as_str()))
            }))
    }
}
impl Book {
    pub fn after_subtree(&self, parent: &str) -> Result<usize> {
        let start = self
            .order
            .iter()
            .position(|p| p.id == parent)
            .ok_or_else(|| anyhow::anyhow!("Unknown parent"))?;
        let mut descendants = HashSet::from([parent]);
        let mut index = start + 1;
        while let Some(next) = self.order.get(index) {
            if !descendants.contains(next.parent.as_str()) {
                break;
            }
            descendants.insert(&next.id);
            index += 1;
        }
        Ok(index)
    }

    pub fn page(&self, id: &str) -> Result<&Page> {
        self.pages
            .iter()
            .chain(&self.library)
            .find(|p| p.id == id)
            .ok_or_else(|| anyhow::anyhow!("Unknown card or library entry {id}"))
    }
    pub fn forget_removed(&mut self) {
        let used: HashSet<String> = self
            .pages
            .iter()
            .chain(self.library.iter().filter(|p| !p.removed))
            .flat_map(Page::references)
            .map(String::from)
            .collect();
        self.library.retain(|p| !p.removed || used.contains(&p.id));
    }
    pub fn scope(&mut self, product: &str, context: &[String]) {
        let mut keep: HashSet<&str> = self
            .library
            .iter()
            .filter(|p| p.applies(product, context))
            .map(|p| p.id.as_str())
            .chain(self.pages.iter().flat_map(Page::references))
            .collect();
        loop {
            let n = keep.len();
            for p in &self.library {
                if keep.contains(p.id.as_str()) {
                    keep.extend(p.references());
                }
            }
            if keep.len() == n {
                break;
            }
        }
        let keep: HashSet<String> = keep.into_iter().map(String::from).collect();
        self.library.retain(|p| keep.contains(&p.id));
    }
    // Require depth-first order so a sequence always moves as a complete subtree.
    pub fn validate(&self) -> Result<()> {
        let mut seen = HashSet::new();
        let mut ancestors = vec![""];
        for p in &self.order {
            ensure!(
                valid_id(&p.id) && seen.insert(&p.id) && condition(&p.guard),
                "Invalid placement ID or condition"
            );
            ensure!(
                self.pages.iter().any(|x| x.id == p.page && !x.plan()),
                "Missing card {}",
                p.page
            );
            while ancestors.last().is_some_and(|s| *s != p.parent) {
                ancestors.pop();
            }
            ensure!(
                !ancestors.is_empty(),
                "Place children immediately after their parent, in reading order"
            );
            ancestors.push(&p.id);
        }
        let lib: HashMap<_, _> = self.library.iter().map(|x| (x.id.as_str(), x)).collect();
        for p in &self.pages {
            ensure!(
                (p.plan() || TYPES.contains(&p.kind.as_str())) && !lib.contains_key(p.id.as_str()),
                "Invalid card kind or ID"
            );
            for id in p.references() {
                ensure!(lib.contains_key(id), "Missing reference {id}")
            }
            ensure!(!p.removed, "Take a card off the storyboard to remove it");
            ensure!(p.profile.is_none(), "Profiles belong to library entries");
            if !p.subject.is_empty() {
                let is_person = lib[p.subject.as_str()].kind == "Character";
                ensure!(
                    matches!(p.kind.as_str(), "Dossier" | "Lore")
                        && (p.kind == "Dossier") == is_person,
                    "Choose a character for a dossier or a world entry for lore"
                );
            }
            self.check_composition(p)?;
            for b in &p.parts {
                ensure!(
                    b.balloons.iter().all(
                        |l| l.speaker.is_empty() || lib[l.speaker.as_str()].kind == "Character"
                    ),
                    "Select a character for speech"
                );
                if !b.speaker.is_empty() {
                    ensure!(
                        lib[b.speaker.as_str()].kind == "Character",
                        "Speaker must reference a character"
                    );
                }
            }
        }
        Ok(())
    }
    fn check_composition(&self, page: &Page) -> Result<()> {
        let mut screen = false;
        for b in &page.parts {
            let ok = match page.kind.as_str() {
                "Experience" => b.kind == "screen" || (screen && b.kind == "slot"),
                "Event" | "Thread" | "Arc" => b.kind == "beat",
                "Mission" => b.kind != "beat",
                _ => !matches!(b.kind.as_str(), "screen" | "beat" | "slot"),
            };
            ensure!(
                ok,
                "Check {} in {}. Start each experience with a screen.",
                b.kind,
                page.title
            );
            screen |= b.kind == "screen";
            ensure!(
                b.event.is_empty()
                    || (b.kind == "beat"
                        && self
                            .pages
                            .iter()
                            .any(|p| p.kind == "Event" && p.id == b.event && p.id != page.id)),
                "Choose an event in this edition"
            );
            if b.destination.is_empty() {
                ensure!(
                    b.kind != "slot" && b.passages.is_empty(),
                    "Choose a source in {}",
                    page.title
                );
                continue;
            }
            ensure!(
                matches!(b.kind.as_str(), "beat" | "slot"),
                "Link a beat or a screen source"
            );
            let Some(place) = self.order.iter().find(|p| p.id == b.destination) else {
                bail!(
                    "Relink {}: {} is not a placement on this storyboard",
                    page.title,
                    b.destination
                )
            };
            let source = self.page(&place.page)?;
            ensure!(
                page.kind != "Mission" || source.kind != "Mission",
                "A mission can include scenes and passages from other cards"
            );
            ensure!(
                b.passages
                    .iter()
                    .all(|id| source.parts.iter().any(|p| &p.id == id)),
                "Relink the selected passages in {} before removing them",
                page.title
            );
        }
        Ok(())
    }
    /// Everything a reader or a mission can set, from choices and conditions.
    pub fn outcomes(&self) -> BTreeSet<String> {
        let mut known = BTreeSet::new();
        for p in &self.order {
            known.extend(p.guard.split_whitespace().map(String::from));
        }
        for b in self.pages.iter().flat_map(|p| &p.parts) {
            known.extend(b.guard.split_whitespace().map(String::from));
            if b.kind == "option" {
                known.insert(b.cue.clone());
            }
            if matches!(b.kind.as_str(), "success" | "failure") {
                known.extend(["result=failure".into(), "result=success".into()]);
            }
        }
        known
    }
    pub fn check_route(&self, route: &[String]) -> Result<()> {
        let known = self.outcomes();
        for term in route {
            ensure!(
                known.contains(term),
                "Nothing here sets or needs {term}. Route terms: {}",
                known
                    .iter()
                    .map(String::as_str)
                    .collect::<Vec<_>>()
                    .join(", ")
            );
        }
        Ok(())
    }
    /// What has to be true for a placement to appear, including its parents.
    pub fn conditions<'a>(&'a self, place: &'a Place) -> Vec<&'a str> {
        let mut terms: Vec<_> = place.guard.split_whitespace().collect();
        let mut parent = place.parent.as_str();
        while let Some(p) = self.order.iter().find(|p| p.id == parent) {
            terms.extend(p.guard.split_whitespace());
            parent = &p.parent;
        }
        terms
    }
    /// The cards that can come right before or after this one on some route.
    pub fn neighbors(&self, n: usize, forward: bool) -> Vec<&Place> {
        let mine = self.conditions(&self.order[n]);
        let rest: Vec<_> = if forward {
            self.order[n + 1..].iter().collect()
        } else {
            self.order[..n].iter().rev().collect()
        };
        let mut found = vec![];
        for place in rest {
            if self.page(&place.page).is_ok_and(|p| p.kind == "Sequence") {
                continue;
            }
            let theirs = self.conditions(place);
            let key = |t: &str| t.split('=').next().unwrap_or_default().to_string();
            if theirs
                .iter()
                .any(|t| mine.iter().any(|m| key(t) == key(m) && t != m))
            {
                continue;
            }
            found.push(place);
            // Nothing past a card that always appears can be adjacent.
            if theirs.iter().all(|t| mine.contains(t)) {
                break;
            }
        }
        if !forward {
            found.reverse();
        }
        found
    }
    pub fn visible(&self, route: &[String]) -> Vec<&Place> {
        let mut shown = HashSet::from([""]);
        self.order
            .iter()
            .filter(|p| {
                shown.contains(p.parent.as_str()) && active(&p.guard, route) && shown.insert(&p.id)
            })
            .collect()
    }
}
// An ID or full name wins. Other names are separated by commas or semicolons.
fn speakers<'a>(name: &str, people: &'a [Page]) -> Vec<&'a Page> {
    let cast = || {
        people
            .iter()
            .filter(|p| p.kind == "Character" && !p.removed)
    };
    let exact: Vec<_> = cast()
        .filter(|p| p.id == name || p.title.eq_ignore_ascii_case(name))
        .collect();
    if !exact.is_empty() {
        return exact;
    }
    cast()
        .filter(|p| {
            p.profile.as_ref().is_some_and(|x| {
                x.aliases
                    .split([',', ';', '\n'])
                    .any(|a| a.trim().eq_ignore_ascii_case(name))
            })
        })
        .collect()
}
// Screenplay shorthand for drafting many exchanges with one tool call.
pub fn script(source: &str, people: &[Page]) -> Result<Vec<Part>> {
    let mut parts = vec![];
    for row in source
        .split("\n\n")
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let mut part = Part::default();
        if let Some(s) = row.strip_prefix('@') {
            let Some((cue, line)) = s.split_once(':') else {
                bail!("Use @Character (direction): speech")
            };
            let (name, direction) = cue
                .split_once('(')
                .map_or((cue, ""), |(n, d)| (n, d.trim_end_matches(')')));
            let found = speakers(name.trim(), people);
            ensure!(
                !found.is_empty(),
                "No character here is called {}. Create them first, or use one of: {}",
                name.trim(),
                people
                    .iter()
                    .filter(|p| p.kind == "Character" && !p.removed)
                    .map(|p| p.title.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            );
            ensure!(
                found.len() == 1,
                "Several characters answer to {}. Use an ID: {}",
                name.trim(),
                found
                    .iter()
                    .map(|p| format!("{} ({})", p.title, p.id))
                    .collect::<Vec<_>>()
                    .join(", ")
            );
            part.speaker = found[0].id.clone();
            part.direction = direction.trim().into();
            part.body = line.trim().into();
            part.kind = "line".into();
        } else if let Some(title) = row.strip_prefix("# ") {
            part.kind = "heading".into();
            part.body = title.into();
        } else {
            part.kind = "action".into();
            part.body = row.into();
        }
        parts.push(part);
    }
    Ok(parts)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn place(id: &str, parent: &str, guard: &str) -> Place {
        Place {
            id: id.into(),
            page: "one".into(),
            parent: parent.into(),
            guard: guard.into(),
        }
    }
    #[test]
    fn hidden_sequences_hide_their_descendants() {
        let b = Book {
            order: vec![
                place("act", "", "sea=high"),
                place("a", "act", ""),
                place("b", "a", ""),
                place("end", "", ""),
            ],
            ..Book::default()
        };
        assert_eq!(b.after_subtree("act").unwrap(), 3);
        assert_eq!(b.visible(&[]).len(), 1);
        assert_eq!(b.visible(&["sea=high".into()]).len(), 4);
    }
    #[test]
    fn library_closure_retains_linked_only_entries_and_terminates_on_cycles() {
        let entry = |id: &str, other: &str| Page {
            id: id.into(),
            links: vec![Link {
                verb: "knows".into(),
                target: other.into(),
                detail: String::new(),
            }],
            ..Page::default()
        };
        let mut b = Book {
            pages: vec![entry("prologue", "a")],
            library: vec![entry("a", "b"), entry("b", "a"), entry("c", "a")],
            ..Book::default()
        };
        b.scope("novel", &[]);
        assert_eq!(b.library.len(), 2);
    }
    #[test]
    fn ambiguous_speakers_are_reported() {
        let actor = Page {
            id: "t".into(),
            title: "Twin".into(),
            kind: "Character".into(),
            ..Page::default()
        };
        let other = Page {
            id: "s".into(),
            ..actor.clone()
        };
        assert!(script("@Twin: Wait.", &[actor, other]).is_err());
    }
}
