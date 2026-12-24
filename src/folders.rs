//! What a folder is made of. An edition defines its folder types. A typed folder has
//! ordered stages, and what fills a stage is known by the folder and the stage.
use crate::model::*;
use anyhow::{Result, ensure};
use std::collections::{BTreeMap, HashSet};

impl FolderType {
    pub fn stage(&self, id: &str) -> Option<&Stage> {
        self.stages.iter().find(|s| s.id == id)
    }
    fn list(&self) -> String {
        let ids: Vec<_> = self.stages.iter().map(|s| s.id.as_str()).collect();
        ids.join(", ")
    }
    /// Check a definition on its own. The stories that use it are checked by the save.
    pub fn check(&self, others: &[FolderType], kinds: &[PageKind]) -> Result<()> {
        let taken = |x: &str| x.eq_ignore_ascii_case(&self.name);
        ensure!(
            !self.name.is_empty() && self.name.trim() == self.name,
            "Give the folder type a name"
        );
        ensure!(
            !FORMATS.iter().any(|f| taken(f.kind))
                && !PLANS.iter().any(|x| taken(x))
                && !kinds.iter().any(|k| taken(&k.name)),
            "{} is already a page kind",
            self.name
        );
        ensure!(
            !self.stages.is_empty(),
            "Give {} at least one stage",
            self.name
        );
        let distinct = |list: Vec<&String>| {
            let mut seen = HashSet::new();
            list.iter()
                .all(|x| !x.is_empty() && x.trim() == *x && seen.insert(x.to_lowercase()))
        };
        ensure!(
            distinct(self.fields.iter().collect()),
            "Give every field a distinct, non-empty label"
        );
        ensure!(
            distinct(self.stages.iter().map(|s| &s.id).collect())
                && distinct(self.stages.iter().map(|s| &s.display).collect()),
            "Give every stage its own id and display name"
        );
        for s in &self.stages {
            ensure!(
                s.id.len() <= 40 && s.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'),
                "\"{}\" is not a usable stage id. Use up to 40 letters, digits and dashes, such as title-card.",
                s.id
            );
            ensure!(!s.kinds.is_empty(), "Say which kinds {} takes", s.display);
            for kind in &s.kinds {
                ensure!(
                    FORMATS.iter().any(|f| f.kind == kind)
                        || kinds.iter().any(|k| &k.name == kind)
                        || others.iter().any(|t| &t.name == kind)
                        || kind == &self.name,
                    "{} takes the unknown kind {kind}. Use a page kind or a folder type of this manuscript.",
                    s.display
                );
            }
        }
        Ok(())
    }
}

impl Book {
    pub fn folder(&self, p: &Page) -> bool {
        p.kind == "Sequence" || self.types.iter().any(|t| t.name == p.kind)
    }
    /// Page kinds with this edition's folder types, which are laid out as sections.
    pub fn kinds(&self, mut kinds: Vec<PageKind>) -> Vec<PageKind> {
        kinds.extend(self.types.iter().map(|t| PageKind {
            name: t.name.clone(),
            layout: "Sequence".into(),
            fields: t.fields.clone(),
        }));
        kinds
    }
    /// The type of the folder at a placement, unless it is a plain one.
    pub fn folder_type(&self, placement: &str) -> Option<&FolderType> {
        let o = self.order.iter().find(|o| o.id == placement)?;
        let kind = &self.pages.iter().find(|p| p.id == o.page)?.kind;
        self.types.iter().find(|t| &t.name == kind)
    }
    pub fn stage(&self, o: &Place) -> Option<&Stage> {
        self.folder_type(&o.parent)?.stage(&o.stage)
    }
    /// Stages with nothing in them yet, by folder.
    pub fn gaps(&self) -> BTreeMap<&str, Vec<&str>> {
        let mut out = BTreeMap::new();
        for o in &self.order {
            let Some(t) = self.folder_type(&o.id) else {
                continue;
            };
            let filled = |s: &Stage| {
                self.order
                    .iter()
                    .any(|x| x.parent == o.id && x.stage == s.id)
            };
            let empty: Vec<_> = t.stages.iter().filter(|s| !filled(s)).collect();
            if !empty.is_empty() {
                out.insert(o.id.as_str(), empty.iter().map(|s| s.id.as_str()).collect());
            }
        }
        out
    }
    /// Cards whose name changes because they moved. A title gives way to a stage that
    /// holds one card and is kept in the private notes. A card that leaves such a stage
    /// for another folder takes the stage's name along. The workbench does the same.
    pub fn renamed(&self, was: &Book) -> Vec<Page> {
        let place = |b: &Book, p: &Page| b.order.iter().find(|o| o.page == p.id).cloned();
        let mut out = vec![];
        for p in self.pages.iter().filter(|p| !p.plan() && !self.folder(p)) {
            let (Ok(old), Some(now), Some(then)) = (was.page(&p.id), place(self, p), place(was, p))
            else {
                continue;
            };
            if old.title != p.title {
                continue;
            }
            let stage = self.stage(&now);
            let mut p = p.clone();
            if stage.is_some_and(|s| !s.many) {
                if p.title.is_empty() {
                    continue;
                }
                let kept = format!("Earlier title: {}", p.title);
                p.notes = match p.notes.as_str() {
                    "" => kept,
                    notes => format!("{kept}\n\n{notes}"),
                };
                p.title.clear();
            } else if p.title.is_empty()
                && now.parent != then.parent
                && was.stage(&then).is_some_and(|s| !s.many)
                && (stage.is_none() || p.subject.is_empty())
            {
                p.title = was.name(old);
            } else {
                continue;
            }
            out.push(p);
        }
        out
    }
    /// Put what is in each typed folder in the order of its stages.
    pub fn settle(&mut self) {
        let typed: Vec<_> = self
            .order
            .iter()
            .filter(|o| self.folder_type(&o.id).is_some())
            .map(|o| o.id.clone())
            .collect();
        for id in typed {
            let Some(at) = self.order.iter().position(|o| o.id == id) else {
                continue;
            };
            let Ok(end) = self.after_subtree(&id) else {
                continue;
            };
            let ranks: Vec<String> = self
                .folder_type(&id)
                .map(|t| t.stages.iter().map(|s| s.id.clone()).collect())
                .unwrap_or_default();
            // Each child moves with everything inside it.
            let mut runs: Vec<(usize, Vec<Place>)> = vec![(0, vec![])];
            for o in self.order.drain(at + 1..end) {
                if o.mode == Mode::Ordered && o.parent == id {
                    let rank = ranks.iter().position(|s| *s == o.stage);
                    runs.push((1 + rank.unwrap_or(ranks.len()), vec![]));
                }
                runs.last_mut().expect("a first run").1.push(o);
            }
            runs.sort_by_key(|r| r.0);
            let sorted: Vec<_> = runs.into_iter().flat_map(|r| r.1).collect();
            self.order.splice(at + 1..at + 1, sorted);
        }
    }
    pub(crate) fn check_stages(&self, kinds: &[PageKind]) -> Result<()> {
        for t in &self.types {
            let own = |k: &&PageKind| !self.types.iter().any(|t| t.name == k.name);
            let pages: Vec<_> = kinds.iter().filter(own).cloned().collect();
            t.check(&self.types, &pages)?;
        }
        for p in self.pages.iter().filter(|p| self.folder(p)) {
            ensure!(!p.title.is_empty(), "Give this {} a title", p.kind);
        }
        let mut filled = HashSet::new();
        for o in &self.order {
            let p = self.page(&o.page)?;
            ensure!(
                self.folder_type(&o.id).is_none()
                    || self.order.iter().filter(|x| x.page == p.id).count() == 1,
                "{} is a {}, so it can only be in one place",
                p.title,
                p.kind
            );
            let Some(t) = self.folder_type(&o.parent) else {
                ensure!(
                    o.stage.is_empty(),
                    "{} is not in a folder with stages, so leave out stage",
                    self.name(p)
                );
                continue;
            };
            let folder = self.section(&o.parent);
            let Some(stage) = t.stage(&o.stage) else {
                anyhow::bail!(
                    "Choose a stage of {folder} for {}. A {} has: {}",
                    p.label(),
                    t.name,
                    t.list()
                )
            };
            ensure!(
                stage.kinds.contains(&p.kind),
                "{folder}: {} takes {}, not {}",
                stage.display,
                stage.kinds.join(" or "),
                p.kind
            );
            if stage.many {
                continue;
            }
            ensure!(
                filled.insert((&o.parent, &o.stage)),
                "{folder}: {} already has a card, and holds one. Edit that card instead.",
                stage.display
            );
            ensure!(
                p.title.is_empty() || self.folder(p),
                "This card is known as {folder}: {}, so it cannot be titled \"{}\". Leave title out. If the audience sees those words, put them in the card.",
                stage.display,
                p.title
            );
        }
        Ok(())
    }
    /// How a game knows a placement. In a typed folder the folder is the level, so its
    /// ID, title and Location stand in for what is not set, and a journal entry after
    /// the mission unlocks with it.
    pub fn game(&self, o: &Place) -> PlacementGame {
        let mut g = o.game.clone().unwrap_or_default();
        let (Some(_), Ok(p)) = (self.folder_type(&o.parent), self.page(&o.page)) else {
            return g;
        };
        let Some(folder) = self.order.iter().find(|x| x.id == o.parent) else {
            return g;
        };
        let mission = self.order.iter().find(|x| {
            x.parent == o.parent
                && x.mode == Mode::Ordered
                && self.page(&x.page).is_ok_and(|p| p.kind == "Mission")
        });
        let fill = |to: &mut String, from: &str| {
            if to.is_empty() {
                *to = from.into();
            }
        };
        if p.kind == "Mission" {
            let first = mission.is_some_and(|m| m.id == o.id);
            fill(&mut g.key, if first { &folder.id } else { &o.id });
            if let Ok(level) = self.page(&folder.page) {
                fill(&mut g.title, &level.title);
                let place = level
                    .fields
                    .iter()
                    .find(|(k, _)| k.eq_ignore_ascii_case("location"));
                fill(&mut g.location, place.map_or("", |(_, v)| v));
            }
        } else if !p.subject.is_empty() {
            let name = self.page(&p.subject).map_or("", |x| x.title.as_str());
            fill(
                &mut g.title,
                if p.title.is_empty() { name } else { &p.title },
            );
            if o.mode == Mode::Ordered
                && let Some(m) = mission
                && self.order.iter().position(|x| x.id == m.id)
                    < self.order.iter().position(|x| x.id == o.id)
            {
                fill(&mut g.after, &self.game(m).key);
            }
        }
        g
    }
}
