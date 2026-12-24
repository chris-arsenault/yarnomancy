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
    "optional",
    "outcome",
    "transition",
    "note",
];
/// Passages whose cue sets a key=value outcome: a choice the reader makes, a side
/// goal the player may finish, and a result worked out from earlier outcomes.
pub const SETTERS: &[&str] = &["option", "optional", "outcome"];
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
/// One way for a term to hold: an outcome was reached, or with `!`, it was not.
pub struct Way<'a> {
    not: bool,
    pub key: &'a str,
    value: &'a str,
}
impl Way<'_> {
    fn term(&self) -> String {
        format!("{}={}", self.key, self.value)
    }
}
/// The ways in `tram=ari|nera`, `train=officers|medic=saved` or `!tow=garden`.
/// A value on its own belongs to the key before it.
pub fn ways(term: &str) -> Option<Vec<Way<'_>>> {
    let mut key = "";
    term.split('|')
        .map(|x| {
            let (not, x) = x.strip_prefix('!').map_or((false, x), |x| (true, x));
            let value = x.split_once('=').map_or(x, |(k, v)| {
                key = k;
                v
            });
            (valid_id(key) && valid_id(value)).then_some(Way { not, key, value })
        })
        .collect()
}
fn check_guard(guard: &str, at: &str) -> Result<()> {
    ensure!(
        guard.split_whitespace().all(|t| ways(t).is_some()),
        "{at} has the condition \"{guard}\". Write key=value, key=a|b for either one, or !key=value for not. Put a space between terms that must all hold."
    );
    Ok(())
}
/// Every term has to hold, each in any one of its ways.
pub fn active(guard: &str, route: &[String]) -> bool {
    guard.split_whitespace().all(|t| {
        ways(t).is_some_and(|w| {
            w.iter()
                .any(|w| route.iter().any(|r| *r == w.term()) != w.not)
        })
    })
}
/// Whether some route can satisfy both sets of terms. A term that mixes keys can
/// always hold another way, so only terms about a single key rule a route out.
fn compatible(a: &[&str], b: &[&str]) -> bool {
    let terms: Vec<_> = a
        .iter()
        .chain(b)
        .filter_map(|t| ways(t))
        .filter(|w| w.iter().all(|x| x.key == w[0].key))
        .collect();
    terms.iter().all(|t| {
        let same: Vec<_> = terms.iter().filter(|o| o[0].key == t[0].key).collect();
        same.iter()
            .flat_map(|o| o.iter().map(|w| w.value))
            .chain([""])
            .any(|v| {
                same.iter()
                    .all(|o| o.iter().any(|w| (w.value == v) != w.not))
            })
    })
}
/// Terms in a condition that nothing in the story can make true or false.
fn unmet(set: &BTreeSet<String>, guard: &str, at: &str) -> Vec<String> {
    guard
        .split_whitespace()
        .filter_map(ways)
        .flatten()
        .filter(|w| w.key != "result" && !set.contains(&w.term()))
        .map(|w| {
            let key = format!("{}=", w.key);
            let values: Vec<_> = set.iter().filter_map(|t| t.strip_prefix(&key)).collect();
            if values.is_empty() {
                format!(
                    "{at} depends on {}, but no option, optional goal or outcome sets {}.",
                    w.term(),
                    w.key
                )
            } else {
                format!(
                    "{at} depends on {}, but {} is only ever {}.",
                    w.term(),
                    w.key,
                    values.join(", ")
                )
            }
        })
        .collect()
}
fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}
impl Page {
    pub fn plan(&self) -> bool {
        PLANS.contains(&self.kind.as_str())
    }
    pub fn prepare(&mut self) -> Result<()> {
        if self.id.is_empty() {
            self.id = uid()
        }
        ensure!(!self.title.trim().is_empty(), "Give {} a title", self.id);
        ensure!(
            valid_id(&self.id),
            "\"{}\" is not a usable ID for {}. Use up to 100 letters, digits, dots, dashes or underscores.",
            self.id,
            self.title
        );
        let title = self.title.clone();
        let mut ids = HashSet::new();
        for (i, p) in self.parts.iter_mut().enumerate() {
            let at = format!("Passage {} ({}) in {title}", i + 1, p.kind);
            if p.id.is_empty() {
                p.id = uid()
            }
            ensure!(
                valid_id(&p.id) && ids.insert(p.id.clone()),
                "{at} needs its own valid ID, not \"{}\"",
                p.id
            );
            ensure!(
                BLOCKS.contains(&p.kind.as_str()),
                "{at} has an unknown kind. Use one of: {}",
                BLOCKS.join(", ")
            );
            ensure!(
                rect(&p.crop),
                "{at} has the crop {:?}. Use [left, top, width, height] in percent within the picture.",
                p.crop
            );
            check_guard(&p.guard, &at)?;
            ensure!(
                (0..=6).contains(&p.span) && (0..=4).contains(&p.height),
                "{at} needs a span from 1 to 6 and a height from 1 to 4"
            );
            ensure!(
                p.kind == "panel" || p.balloons.is_empty(),
                "{at} cannot hold balloons. Only a panel can."
            );
            ensure!(
                p.balloons.iter().all(|l| !l.body.trim().is_empty()
                    && (0..=100).contains(&l.x)
                    && (0..=100).contains(&l.y)),
                "{at} needs text in each balloon, and x and y from 0 to 100"
            );
            if SETTERS.contains(&p.kind.as_str()) {
                ensure!(
                    !p.body.trim().is_empty()
                        && condition(&p.cue)
                        && p.cue.split_whitespace().count() == 1
                        && p.cue.trim() == p.cue,
                    "{at} needs a label in body and one key=value outcome in cue"
                );
            }
            if p.kind == "line" {
                ensure!(
                    !p.speaker.is_empty(),
                    "{at} needs a speaker, the ID of a character"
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
    /// Whether an entry holds every word of a search.
    pub fn matches(&self, query: &str) -> bool {
        let profile = self.profile.clone().unwrap_or_default();
        let mut text = vec![
            self.title.as_str(),
            self.kind.as_str(),
            &self.synopsis,
            &self.notes,
            &profile.aliases,
            &profile.role,
            &profile.voice,
            &profile.era,
        ];
        text.extend(self.links.iter().map(|l| l.detail.as_str()));
        for p in &self.parts {
            text.extend([p.body.as_str(), &p.caption]);
        }
        let held = words(&text.join(" "));
        self.id == query.trim() || words(query).iter().all(|w| held.contains(w))
    }
    /// Where this card or entry names a library entry, for error messages.
    pub fn mention(&self, id: &str) -> String {
        if let Some(l) = self.links.iter().find(|l| l.target == id) {
            return format!("the link \"{}\" in {}", l.verb, self.title);
        }
        let part = self.parts.iter().position(|p| {
            p.speaker == id
                || p.refs.iter().any(|r| r == id)
                || p.balloons.iter().any(|l| l.speaker == id)
        });
        match part {
            Some(i) => format!(
                "passage {} ({}) in {}",
                i + 1,
                self.parts[i].kind,
                self.title
            ),
            None => format!("the subject of {}", self.title),
        }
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
            .ok_or_else(|| {
                anyhow::anyhow!("There is no placement {parent} on this storyboard. Use order.id from read_storyboard, not a page ID.")
            })?;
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

    /// The placement given and everything under it, or every placement for "".
    pub fn within(&self, id: &str) -> Result<HashSet<&str>> {
        if id.is_empty() {
            return Ok(self.order.iter().map(|p| p.id.as_str()).collect());
        }
        let end = self.after_subtree(id)?;
        let start = self.order.iter().position(|p| p.id == id).unwrap_or(end);
        Ok(self.order[start..end]
            .iter()
            .map(|p| p.id.as_str())
            .collect())
    }
    /// A route with the outcomes that follow from it. The first that applies wins,
    /// in story order, and a term given in the route is kept.
    pub fn resolve(&self, route: &[String]) -> Vec<String> {
        let mut known = route.to_vec();
        let mut shown = HashSet::from([""]);
        for place in &self.order {
            if !shown.contains(place.parent.as_str()) || !active(&place.guard, &known) {
                continue;
            }
            shown.insert(&place.id);
            let mut stage = true;
            for p in self.page(&place.page).map_or(&[][..], |p| &p.parts) {
                if p.kind == "screen" {
                    stage = active(&p.guard, &known);
                }
                let key = p.cue.split_inclusive('=').next().unwrap_or_default();
                if p.kind == "outcome"
                    && stage
                    && active(&p.guard, &known)
                    && !known.iter().any(|t| t.starts_with(key))
                {
                    known.push(p.cue.clone());
                }
            }
        }
        known
    }
    /// Things a save accepts that will not do what their author expects.
    pub fn warnings(&self, touched: &[String], placed: &[&Place]) -> Vec<String> {
        let set = self.set();
        let title = |id: &str| self.page(id).map_or("", |p| p.title.as_str());
        let mut found: Vec<_> = placed
            .iter()
            .flat_map(|o| unmet(&set, &o.guard, title(&o.page)))
            .collect();
        for p in self.pages.iter().filter(|p| touched.contains(&p.id)) {
            for (i, b) in p.parts.iter().enumerate() {
                let at = format!("Passage {} ({}) in {}", i + 1, b.kind, p.title);
                found.extend(unmet(&set, &b.guard, &at));
                if !b.caption.trim().is_empty()
                    && !matches!(b.kind.as_str(), "panel" | "image" | "option" | "optional")
                {
                    found.push(format!("{at} has a caption, which readers only see on pictures, options and optional goals."));
                }
            }
        }
        found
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
                valid_id(&p.id) && seen.insert(&p.id),
                "Each placement needs its own valid ID, not \"{}\"",
                p.id
            );
            check_guard(&p.guard, &format!("Placement {}", p.id))?;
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
                p.plan() || TYPES.contains(&p.kind.as_str()),
                "{} has the unknown card kind \"{}\". Use one of: {}, {}",
                p.title,
                p.kind,
                TYPES.join(", "),
                PLANS.join(", ")
            );
            ensure!(
                !lib.contains_key(p.id.as_str()),
                "{} uses the ID of a library entry, {}",
                p.title,
                p.id
            );
            for id in p.references() {
                ensure!(
                    lib.contains_key(id),
                    "There is no library entry {id}. It is named by {}.",
                    p.mention(id)
                )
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
                    "A balloon in {} is spoken by an entry that is not a character",
                    p.title
                );
                if !b.speaker.is_empty() {
                    ensure!(
                        lib[b.speaker.as_str()].kind == "Character",
                        "{} in {} is not a character, so cannot speak",
                        lib[b.speaker.as_str()].title,
                        p.title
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
        let parts = self.pages.iter().flat_map(|p| &p.parts);
        let guards = self.order.iter().map(|p| &p.guard);
        let mut known = self.set();
        for guard in guards.chain(parts.map(|b| &b.guard)) {
            let needed = guard.split_whitespace().filter_map(ways).flatten();
            known.extend(needed.map(|w| w.term()));
        }
        known
    }
    /// What the story itself can set.
    fn set(&self) -> BTreeSet<String> {
        let mut known = BTreeSet::new();
        for b in self.pages.iter().flat_map(|p| &p.parts) {
            if SETTERS.contains(&b.kind.as_str()) {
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
            if !compatible(&mine, &theirs) {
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
            let cast: Vec<_> = people
                .iter()
                .filter(|p| p.kind == "Character" && !p.removed)
                .map(|p| p.title.as_str())
                .collect();
            ensure!(
                !found.is_empty() || !cast.is_empty(),
                "No character here is called {}, and this manuscript has no characters yet. Create them first with write_reference.",
                name.trim()
            );
            ensure!(
                !found.is_empty(),
                "No character here is called {}. Create them first with write_reference, or use one of: {}",
                name.trim(),
                cast.join(", ")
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
    fn a_script_without_a_cast_says_so() {
        let error = script("@Pip: Hm.", &[]).unwrap_err().to_string();
        assert!(error.contains("no characters yet"), "{error}");
    }
    fn route(s: &str) -> Vec<String> {
        s.split_whitespace().map(String::from).collect()
    }
    #[test]
    fn conditions_take_either_and_not() {
        for (guard, yes, no) in [
            ("tram=ari|nera", "tram=nera", "tram=mora"),
            ("a=1|b=2", "b=2", "a=2 b=1"),
            ("!tow=garden", "tow=shop", "tow=garden"),
            ("a=1|!b=2 c=3", "b=1 c=3", "b=2 c=3"),
        ] {
            assert!(active(guard, &route(yes)), "{guard} {yes}");
            assert!(!active(guard, &route(no)), "{guard} {no}");
        }
        for wrong in ["a", "|a=1", "a=1|", "a!=1", "a=1,b=2", "a=|b"] {
            assert!(check_guard(wrong, "x").is_err(), "{wrong}");
        }
        assert!(!compatible(&["a=1"], &["a=2|3"]));
        assert!(!compatible(&["a=1"], &["!a=1"]));
        assert!(compatible(&["a=1|2"], &["a=2|3"]));
        assert!(compatible(&["a=1"], &["a=2|b=1"]));
    }
    #[test]
    fn outcomes_follow_from_the_route_in_story_order() {
        let outcome = |cue: &str, guard: &str| Part {
            kind: "outcome".into(),
            cue: cue.into(),
            guard: guard.into(),
            ..Part::default()
        };
        let b = Book {
            pages: vec![Page {
                id: "one".into(),
                parts: vec![
                    outcome("end=calm", "a=1|b=1 c=1"),
                    outcome("end=mutiny", "b=1"),
                    outcome("end=cut", ""),
                    outcome("next=yes", "end=cut"),
                ],
                ..Page::default()
            }],
            order: vec![place("p", "", "")],
            ..Book::default()
        };
        let end = |r: &str| b.resolve(&route(r)).join(" ");
        assert_eq!(end("b=1 c=1"), "b=1 c=1 end=calm");
        assert_eq!(end("b=1"), "b=1 end=mutiny");
        assert_eq!(end("a=1"), "a=1 end=cut next=yes");
        assert_eq!(end("a=1 end=calm"), "a=1 end=calm");
    }
    #[test]
    fn search_finds_whole_words() {
        let entry = |body: &str| Page {
            title: "Sela".into(),
            parts: vec![Part {
                body: body.into(),
                ..Part::default()
            }],
            ..Page::default()
        };
        assert!(entry("Calls her Pip.").matches("sela pip"));
        assert!(!entry("I want the pips.").matches("Pip"));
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
