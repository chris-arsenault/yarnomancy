use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

/// A random name for a stored file or an upload. Nothing in a story uses one.
pub fn uid() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
/// The first words of a name as an ID, up to 40 characters.
pub fn slug(name: &str, words: usize, otherwise: &str) -> String {
    let plain = |c: char| match c {
        'à'..='å' => 'a',
        'ç' => 'c',
        'è'..='ë' => 'e',
        'ì'..='ï' => 'i',
        'ñ' => 'n',
        'ò'..='ö' | 'ø' => 'o',
        'ù'..='ü' => 'u',
        'ý' | 'ÿ' => 'y',
        c => c,
    };
    let text: String = name
        .chars()
        .take(400)
        .flat_map(char::to_lowercase)
        .filter(|c| !matches!(c, '\'' | '’'))
        .map(plain)
        .collect();
    let mut out = String::new();
    for word in text
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .take(words)
    {
        if out.is_empty() {
            out.extend(word.chars().take(40));
        } else if out.len() + word.len() < 40 {
            out = format!("{out}-{word}");
        } else {
            break;
        }
    }
    if out.is_empty() || opaque(&out) {
        otherwise.into()
    } else {
        out
    }
}
/// A generated ID that says nothing about what it names.
fn opaque(id: &str) -> bool {
    uuid::Uuid::try_parse(id).is_ok()
}
/// The slug itself, or the first numbered one that is free.
pub fn free(slug: &str, taken: impl Fn(&str) -> bool) -> String {
    let mut out = slug.to_string();
    let mut n = 1;
    while taken(&out) {
        n += 1;
        out = format!("{slug}-{n}");
    }
    out
}
/// The IDs in use around a save, to name what comes without one.
#[derive(Default)]
pub struct Names {
    pub entries: HashSet<String>,
    pub pages: HashSet<String>,
    /// Each passage ID and the pages that use it.
    pub parts: HashMap<String, HashSet<String>>,
}
impl Names {
    /// A new ID for a stage of a folder. One of many adds its own name.
    pub fn slot(&mut self, folder: &str, stage: &str, own: Option<&str>) -> String {
        let mut name = format!("{folder}.{stage}");
        if let Some(own) = own {
            name = format!("{name}.{}", slug(own, 12, "card"));
        }
        let id = free(&name, |x| {
            self.entries.contains(x) || self.pages.contains(x)
        });
        self.pages.insert(id.clone());
        id
    }
    /// A new ID. An untitled card takes its section and kind.
    pub fn name(&mut self, title: &str, kind: &str, section: &str, entry: bool) -> String {
        let kind = slug(kind, 12, "card");
        let mut name = slug(title, 12, &kind);
        if title.trim().is_empty() && !section.is_empty() {
            name = format!("{}-{kind}", slug(section, 12, "section"));
        }
        // A dossier is not the character it is about.
        if !entry && self.entries.contains(&name) {
            name = format!("{name}-{kind}");
        }
        let id = free(&name, |x| {
            self.entries.contains(x) || self.pages.contains(x)
        });
        if entry {
            self.entries.insert(id.clone());
        } else {
            self.pages.insert(id.clone());
        }
        id
    }
    // Words that stay in a rewritten card keep their ID, so links to them hold.
    pub fn part(&self, page: &str, p: &Part, here: &HashSet<String>) -> String {
        let speech = p.balloons().first().map_or("", |l| &l.body);
        let words = [
            &p.body,
            p.caption(),
            speech,
            p.target(),
            &p.cue,
            p.unit_role(),
        ]
        .into_iter()
        .find(|x| !x.trim().is_empty())
        .unwrap_or_default();
        let otherwise = if p.destination().is_empty() {
            p.kind()
        } else {
            p.destination()
        };
        free(&slug(words, 5, otherwise), |x| {
            here.contains(x)
                || self
                    .parts
                    .get(x)
                    .is_some_and(|pages| pages.iter().any(|other| other != page))
        })
    }
}
pub fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}
#[derive(Debug, Clone, Default, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Balloon {
    pub speaker: String,
    pub body: String,
    pub x: i32,
    pub y: i32,
}
/// What a beat does with a question. In one passage, they happen in this order.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Raises,
    Hints,
    Answers,
    Needs,
}
#[derive(Debug, Clone, Deserialize, Serialize, schemars::JsonSchema)]
pub struct Binding {
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub stage: String,
    #[serde(default)]
    pub level: String,
    #[serde(default)]
    pub trigger: String,
    #[serde(default)]
    pub inputs: Vec<String>,
    #[serde(default)]
    pub consumes: Vec<String>,
}
impl Binding {
    fn validate(&self, kind: &str) -> Result<()> {
        ensure!(
            [&self.key, &self.level, &self.trigger]
                .iter()
                .all(|s| s.is_empty() || valid_id(s)),
            "Use stable IDs for gameplay bindings"
        );
        ensure!(
            self.stage.is_empty()
                || (kind == "screen"
                    && matches!(
                        self.stage.as_str(),
                        "opening"
                            | "ending"
                            | "introduction"
                            | "briefing"
                            | "gameplay"
                            | "debrief"
                            | "interlude"
                    )),
            "Choose a valid campaign stage on a screen"
        );
        for term in self.inputs.iter().chain(&self.consumes) {
            ensure!(
                term.split_once('=')
                    .is_some_and(|(k, v)| valid_id(k) && valid_id(v)),
                "Game facts must be key=value"
            );
        }
        Ok(())
    }
}
/// Structured in-world time for ordering eras, cards and beats chronologically.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Chronology {
    /// Library entry ID for the era or period (for example an Era entry).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub era: String,
    /// Numeric position within the era or timeline, for sorting.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order: Option<i64>,
    /// Optional end position when this spans a range.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<i64>,
}
impl Chronology {
    pub fn is_empty(&self) -> bool {
        self.era.is_empty() && self.order.is_none() && self.end.is_none()
    }
    fn validate(&self, at: &str) -> Result<()> {
        if let (Some(start), Some(end)) = (self.order, self.end) {
            ensure!(
                end >= start,
                "{at} has an end time ({end}) before its start ({start})"
            );
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, schemars::JsonSchema)]
pub struct Part {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game: Option<Binding>,
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub body: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub guard: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub refs: Vec<String>,
    /// An authored trigger, outcome assignment or beat time.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub cue: String,
    #[serde(flatten)]
    pub content: Content,
}

#[derive(Debug, Clone, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Content {
    Line {
        speaker: String,
        #[serde(default)]
        direction: String,
    },
    Panel {
        #[serde(default)]
        art: String,
        #[serde(default)]
        crop: Vec<i32>,
        #[serde(default)]
        caption: String,
        #[serde(default)]
        span: i32,
        #[serde(default)]
        height: i32,
        #[serde(default)]
        balloons: Vec<Balloon>,
        /// How close the picture is, such as wide, medium or close.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        framing: String,
        /// Where it is seen from, such as eye level or from above.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        angle: String,
        /// The one thing the reader must notice.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        focus: String,
    },
    Image {
        #[serde(default)]
        alt: String,
        #[serde(default)]
        art: String,
        #[serde(default)]
        crop: Vec<i32>,
        #[serde(default)]
        caption: String,
        /// Semantic presentation intent: inline, plate or opener.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        treatment: String,
    },
    Option {
        #[serde(default)]
        caption: String,
    },
    Optional {
        #[serde(default)]
        caption: String,
    },
    Slot {
        destination: String,
        #[serde(default)]
        passages: Vec<String>,
    },
    Beat {
        #[serde(default)]
        destination: String,
        #[serde(default)]
        passages: Vec<String>,
        #[serde(default)]
        event: String,
        /// What this beat does with question.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        role: Option<Role>,
        /// The question, worded the same in every beat about it.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        question: String,
        /// The ID of the character who learns it. Empty means the audience.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        learner: String,
        /// The IDs of other arcs and threads this same beat belongs to.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        threads: Vec<String>,
        /// The IDs of the earlier beats that led to this one, in any plan.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        because: Vec<String>,
        /// Optional structured chronology for ordering beats independently of reading order.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        time: Option<Chronology>,
    },
    Screen {},
    Success {},
    Failure {},
    Paragraph {},
    Heading {},
    Action {},
    Briefing {},
    Objective {},
    Instruction {},
    Interface {},
    Aftermath {},
    Outcome {},
    Transition {},
    Note {},
    /// A reader-visible footnote, marginalia or in-world annotation.
    Annotation {
        /// Passage ID on the same page this note attaches to, or empty for the whole page.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        passage: String,
        /// Quoted words in the target passage, checked when the passage is edited.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        anchor: String,
        /// Semantic category, such as commentary, skepticism, correction or tangent.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        category: String,
        /// Reader display hint: inline, margin or popout.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        display: String,
    },
    /// A mechanical requirement, rule, clock or constraint for play. Author-only.
    Requirement {},
    /// A counted unit, enemy, boss, hazard or other gameplay element. Author-only.
    Unit {
        /// Library entry ID for this unit (for example an Enemy), if there is one.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        target: String,
        /// How many appear. Leave out or 0 when count does not apply.
        #[serde(default)]
        count: i32,
        /// Role, tier or timing, such as Initial, Boss, Reinforcement or Wave 3.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        role: String,
    },
}
impl Part {
    /// Whether the audience can read these words here.
    pub fn says(&self, words: &str) -> bool {
        let plain = |x: &str| {
            x.split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase()
        };
        let words = plain(words);
        let body = if matches!(self.kind(), "panel" | "image") {
            ""
        } else {
            &self.body
        };
        [body, self.caption()]
            .into_iter()
            .chain(self.balloons().iter().map(|l| l.body.as_str()))
            .any(|x| plain(x).contains(&words))
    }
    pub fn kind(&self) -> &'static str {
        match self.content {
            Content::Beat { .. } => "beat",
            Content::Screen { .. } => "screen",
            Content::Slot { .. } => "slot",
            Content::Success { .. } => "success",
            Content::Failure { .. } => "failure",
            Content::Paragraph { .. } => "paragraph",
            Content::Heading { .. } => "heading",
            Content::Action { .. } => "action",
            Content::Line { .. } => "line",
            Content::Panel { .. } => "panel",
            Content::Image { .. } => "image",
            Content::Briefing { .. } => "briefing",
            Content::Objective { .. } => "objective",
            Content::Instruction { .. } => "instruction",
            Content::Interface { .. } => "interface",
            Content::Aftermath { .. } => "aftermath",
            Content::Option { .. } => "option",
            Content::Optional { .. } => "optional",
            Content::Outcome { .. } => "outcome",
            Content::Transition { .. } => "transition",
            Content::Note { .. } => "note",
            Content::Annotation { .. } => "annotation",
            Content::Requirement { .. } => "requirement",
            Content::Unit { .. } => "unit",
        }
    }
    pub fn target(&self) -> &str {
        match &self.content {
            Content::Unit { target, .. } => target,
            _ => "",
        }
    }
    pub fn count(&self) -> i32 {
        match &self.content {
            Content::Unit { count, .. } => *count,
            _ => 0,
        }
    }
    pub fn unit_role(&self) -> &str {
        match &self.content {
            Content::Unit { role, .. } => role,
            _ => "",
        }
    }
    /// Short human-readable line for a mechanical part.
    pub fn summary<'a>(&self, name: impl Fn(&str) -> &'a str) -> String {
        match &self.content {
            Content::Unit {
                target,
                count,
                role,
            } => {
                let who = if target.is_empty() {
                    self.body.trim()
                } else {
                    let named = name(target);
                    if named.is_empty() { target } else { named }
                };
                let mut out = if *count > 0 && !who.is_empty() {
                    format!("{count}x {who}")
                } else if *count > 0 {
                    format!("{count}")
                } else {
                    who.to_string()
                };
                if !role.trim().is_empty() {
                    if out.is_empty() {
                        out = role.trim().to_string();
                    } else {
                        out.push_str(&format!(" ({})", role.trim()));
                    }
                }
                if !target.is_empty() && !self.body.trim().is_empty() {
                    out.push_str(&format!(" — {}", self.body.trim()));
                }
                out
            }
            Content::Requirement {} => match (self.cue.trim(), self.body.trim()) {
                ("", b) => b.to_string(),
                (c, "") => c.to_string(),
                (c, b) => format!("{c}: {b}"),
            },
            _ => {
                if self.body.is_empty() {
                    self.caption().to_string()
                } else {
                    self.body.clone()
                }
            }
        }
    }
    pub fn speaker(&self) -> &str {
        match &self.content {
            Content::Line { speaker, .. } => speaker,
            _ => "",
        }
    }
    pub fn direction(&self) -> &str {
        match &self.content {
            Content::Line { direction, .. } => direction,
            _ => "",
        }
    }
    pub fn caption(&self) -> &str {
        match &self.content {
            Content::Image { caption, .. }
            | Content::Panel { caption, .. }
            | Content::Option { caption }
            | Content::Optional { caption } => caption,
            _ => "",
        }
    }
    pub fn alt(&self) -> &str {
        match &self.content {
            Content::Image { alt, .. } => alt,
            _ => "",
        }
    }
    pub fn treatment(&self) -> &str {
        match &self.content {
            Content::Image { treatment, .. } => treatment,
            _ => "",
        }
    }
    pub fn passage(&self) -> &str {
        match &self.content {
            Content::Annotation { passage, .. } => passage,
            _ => "",
        }
    }
    pub fn anchor(&self) -> &str {
        match &self.content {
            Content::Annotation { anchor, .. } => anchor,
            _ => "",
        }
    }
    pub fn category(&self) -> &str {
        match &self.content {
            Content::Annotation { category, .. } => category,
            _ => "",
        }
    }
    pub fn display(&self) -> &str {
        match &self.content {
            Content::Annotation { display, .. } => display,
            _ => "",
        }
    }
    pub fn time(&self) -> Option<&Chronology> {
        match &self.content {
            Content::Beat { time, .. } => time.as_ref().filter(|t| !t.is_empty()),
            _ => None,
        }
    }
    pub fn art(&self) -> &str {
        match &self.content {
            Content::Image { art, .. } | Content::Panel { art, .. } => art,
            _ => "",
        }
    }
    pub fn crop(&self) -> &[i32] {
        match &self.content {
            Content::Image { crop, .. } | Content::Panel { crop, .. } => crop,
            _ => &[],
        }
    }
    pub fn balloons(&self) -> &[Balloon] {
        match &self.content {
            Content::Panel { balloons, .. } => balloons,
            _ => &[],
        }
    }
    pub fn dimensions(&self) -> (i32, i32) {
        match &self.content {
            Content::Panel { span, height, .. } => (*span, *height),
            _ => (0, 0),
        }
    }
    pub fn event(&self) -> &str {
        match &self.content {
            Content::Beat { event, .. } => event,
            _ => "",
        }
    }
    /// The other threads a beat belongs to.
    pub fn threads(&self) -> &[String] {
        match &self.content {
            Content::Beat { threads, .. } => threads,
            _ => &[],
        }
    }
    /// The beats that led to this one.
    pub fn because(&self) -> &[String] {
        match &self.content {
            Content::Beat { because, .. } => because,
            _ => &[],
        }
    }
    /// The part a beat plays in a question: its role, the question, who learns it.
    pub fn clue(&self) -> Option<(Role, &str, &str)> {
        match &self.content {
            Content::Beat {
                role: Some(role),
                question,
                learner,
                ..
            } => Some((*role, question, learner)),
            _ => None,
        }
    }
    /// Framing, angle and focus of a panel.
    pub fn shot(&self) -> [&str; 3] {
        match &self.content {
            Content::Panel {
                framing,
                angle,
                focus,
                ..
            } => [framing, angle, focus],
            _ => [""; 3],
        }
    }
    pub fn destination(&self) -> &str {
        match &self.content {
            Content::Slot { destination, .. } | Content::Beat { destination, .. } => destination,
            _ => "",
        }
    }
    pub fn passages(&self) -> &[String] {
        match &self.content {
            Content::Slot { passages, .. } | Content::Beat { passages, .. } => passages,
            _ => &[],
        }
    }
}
#[derive(Debug, Clone, Deserialize, Serialize, schemars::JsonSchema)]
pub struct Link {
    pub verb: String,
    pub target: String,
    #[serde(default)]
    pub detail: String,
}
#[derive(Debug, Clone, Default, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Profile {
    pub aliases: String,
    pub role: String,
    pub voice: String,
    pub era: String,
    /// For a character, the ID of an importance tier listed by studio.
    pub importance: String,
}
/// What a scene is for. Only writers see it.
#[derive(Debug, Clone, Default, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Purpose {
    pub wants: String,
    pub obstacle: String,
    pub change: String,
}
#[derive(Debug, Clone, Default, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Page {
    pub fields: BTreeMap<String, String>,
    pub audio: String,
    /// Assigned by the studio. On something new, a label for the rest of the request to use.
    pub id: String,
    pub version: i64,
    pub kind: String,
    /// A name of its own. Leave out for a card known by its section and kind.
    pub title: String,
    pub synopsis: String,
    pub notes: String,
    pub cover: String,
    pub subject: String,
    /// A deleted library entry. Lines that name it keep the name.
    pub removed: bool,
    pub profile: Option<Profile>,
    pub purpose: Option<Purpose>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<Chronology>,
    pub scopes: Vec<String>,
    pub parts: Vec<Part>,
    pub links: Vec<Link>,
}
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Ordered,
    Unordered,
    Unplaced,
}
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct PlacementGame {
    pub key: String,
    pub location: String,
    pub title: String,
    pub after: String,
    pub site: String,
    pub banter: bool,
    pub anywhere: bool,
}
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct Place {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game: Option<PlacementGame>,
    pub mode: Mode,
    pub id: String,
    pub parent: String,
    /// Which stage of a typed folder this fills.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub stage: String,
    pub page: String,
    pub guard: String,
}
/// One step of a typed folder, in the order the audience meets them.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Stage {
    /// Part of the ID of what goes here. It stays when display changes.
    pub id: String,
    pub display: String,
    /// The page kinds or folder types it takes.
    pub kinds: Vec<String>,
    /// Whether it holds several cards, each with a name. Otherwise it holds one, which has no title.
    #[serde(default)]
    pub many: bool,
}
/// A kind of folder that an edition uses, such as Level.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FolderType {
    pub name: String,
    #[serde(default)]
    pub fields: Vec<String>,
    pub stages: Vec<Stage>,
}
#[derive(Debug, Clone, Default, Serialize)]
pub struct Book {
    pub types: Vec<FolderType>,
    pub pages: Vec<Page>,
    pub order: Vec<Place>,
    pub library: Vec<Page>,
    #[serde(skip)]
    pub page_kinds: Vec<PageKind>,
}
pub const PLANS: &[&str] = &["Arc", "Thread", "Event", "Experience"];
#[derive(Serialize)]
pub struct Format {
    pub kind: &'static str,
    pub layout: &'static str,
    pub parts: &'static [&'static str],
}
const fn format(
    kind: &'static str,
    layout: &'static str,
    parts: &'static [&'static str],
) -> Format {
    Format {
        kind,
        layout,
        parts,
    }
}
pub const FORMATS: &[Format] = &[
    format(
        "Generic",
        "Flexible text, images and speech",
        &[
            "paragraph",
            "heading",
            "image",
            "line",
            "action",
            "transition",
            "annotation",
            "note",
            "instruction",
            "interface",
            "panel",
        ],
    ),
    format(
        "Scene",
        "Screenplay with headings, action and speech",
        &[
            "line",
            "action",
            "heading",
            "transition",
            "paragraph",
            "image",
            "option",
            "outcome",
            "note",
        ],
    ),
    format(
        "Dialogue",
        "Conversation with speakers and delivery directions",
        &[
            "line",
            "action",
            "heading",
            "transition",
            "option",
            "outcome",
            "note",
        ],
    ),
    format(
        "Interlude",
        "Illustrated break with a location heading, narration and dialogue",
        &[
            "heading",
            "image",
            "paragraph",
            "action",
            "line",
            "transition",
            "outcome",
            "annotation",
            "note",
        ],
    ),
    format(
        "Comic",
        "Panel grid with artwork, captions and movable speech balloons",
        &["panel", "note"],
    ),
    format(
        "Mission briefing",
        "Location, situation, objectives and player instructions before play",
        &[
            "heading",
            "briefing",
            "objective",
            "optional",
            "instruction",
            "image",
            "note",
        ],
    ),
    format(
        "Mission",
        "Stages of play, linked scenes, radio lines, goals and alternate endings",
        &[
            "briefing",
            "objective",
            "optional",
            "line",
            "action",
            "instruction",
            "interface",
            "success",
            "failure",
            "aftermath",
            "option",
            "outcome",
            "slot",
            "screen",
            "note",
        ],
    ),
    format(
        "Choice",
        "Decision with selectable answers and their consequences",
        &["option", "paragraph", "line", "action", "outcome", "note"],
    ),
    format(
        "Prose",
        "Formatted prose with illustrations",
        &[
            "paragraph",
            "heading",
            "line",
            "action",
            "image",
            "annotation",
            "note",
        ],
    ),
    format(
        "Tutorial",
        "Player instructions and interface prompts",
        &[
            "instruction",
            "heading",
            "paragraph",
            "image",
            "interface",
            "note",
        ],
    ),
    format(
        "Interface",
        "Title screen, menu and in-game text",
        &["interface", "heading", "paragraph", "image", "note"],
    ),
    format(
        "Illustration",
        "Picture with an art brief and audience caption",
        &["image", "heading", "paragraph", "annotation", "note"],
    ),
    format(
        "Outline",
        "Section headings and planning text",
        &["heading", "paragraph", "annotation", "note"],
    ),
    format(
        "Gameplay",
        "Author-only mechanical plan: fights, units, bosses, rules and clocks (hidden from readers)",
        &[
            "requirement",
            "unit",
            "heading",
            "paragraph",
            "image",
            "note",
        ],
    ),
    format(
        "Dossier",
        "Character journal reveal, with subject set to a character ID",
        &[
            "heading",
            "paragraph",
            "image",
            "line",
            "action",
            "annotation",
            "note",
        ],
    ),
    format(
        "Lore",
        "World journal reveal, with subject set to a library ID",
        &[
            "heading",
            "paragraph",
            "image",
            "line",
            "action",
            "annotation",
            "note",
        ],
    ),
    format("Sequence", "Section containing nested placements", &[]),
];
#[derive(Debug, Clone, sqlx::FromRow, Serialize)]
pub struct PageKind {
    pub name: String,
    pub layout: String,
    pub fields: Vec<String>,
}
pub fn layout<'a>(kinds: &'a [PageKind], name: &'a str) -> &'a str {
    kinds
        .iter()
        .find(|k| k.name == name)
        .map_or(name, |k| k.layout.as_str())
}
pub fn page_kinds(kinds: &[PageKind], kind: &str) -> Result<serde_json::Value> {
    use serde_json::json;
    let describe = |name: &str| {
        let def = kinds.iter().find(|k| k.name == name);
        let base = layout(kinds, name);
        let f = FORMATS.iter().find(|f| f.kind == base).ok_or_else(|| {
            anyhow::anyhow!("Unknown page kind {name}. Use Generic or define_page_kind.")
        })?;
        Ok::<_, anyhow::Error>((
            f,
            json!({"kind":name,"layout":base,"description":f.layout,"parts":f.parts,"fields":def.map_or(&[][..],|k|k.fields.as_slice())}),
        ))
    };
    if kind.is_empty() {
        let list = FORMATS
            .iter()
            .map(|f| f.kind)
            .chain(kinds.iter().map(|k| k.name.as_str()))
            .map(|name| describe(name).map(|(_, v)| v))
            .collect::<Result<Vec<_>>>()?;
        return Ok(json!(list));
    }
    let (form, detail) = describe(kind)?;
    if form.parts.is_empty() {
        return Ok(
            json!({"format":detail,"page_fields":"Use kind and title, which names the act, level or section. Nest placements under this sequence using parent. Cards inside it can go without a title."}),
        );
    }
    let settings =
        schemars::generate::SchemaSettings::draft2020_12().with(|s| s.inline_subschemas = true);
    let mut schema = json!(settings.into_generator().subschema_for::<Part>());
    let options = schema["oneOf"]
        .as_array_mut()
        .expect("tagged passage schema");
    options.retain(|v| {
        v["properties"]["kind"]["const"]
            .as_str()
            .is_some_and(|s| form.parts.contains(&s))
    });
    Ok(
        json!({"format":detail,"page_fields":"kind, title, synopsis, notes, cover, audio, links, parts, subject, purpose. purpose is private and holds wants, obstacle and change. Put audience text in fields keyed by the declared labels. title is a name of the card's own. Inside a level or section leave it out unless there is one, and the card is known by its section and kind. Put instructions a player reads during a level in its Mission briefing or Mission. Gameplay cards are author-only (never shown to readers) and surface automatically in prepare_scene for every card in the same folder. Keep id and version on edits.",
 "passage_fields":"Each part can also have id, body, guard, refs and cue. For line use a character ID in speaker. For images body is the brief. Options, optional goals and outcomes require body and a key=value cue. In Gameplay cards, requirement uses cue for a short label (such as Combat, Shift, Deadline or Teaches) and body for the mechanical rule, and unit uses target (optional library entry ID such as an Enemy), count, role (such as Initial, Boss or Reinforcement) and body for notes. Either can take guard for choice-driven gameplay changes.",
 "variants":schema}),
    )
}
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
    /// Whether this holds when its key has the value given.
    pub fn holds(&self, value: &str) -> bool {
        (self.value == value) != self.not
    }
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
/// A beat that a card shows, with words from the line that does it.
#[derive(Clone, Debug, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Shown {
    pub beat: String,
    #[serde(default)]
    pub words: String,
}
pub struct Unmet {
    /// The placement or page with the condition.
    pub owner: String,
    pub key: String,
    pub text: String,
}
/// Terms in a condition that nothing in the story can make true or false.
fn unmet(set: &BTreeSet<String>, guard: &str, at: &str) -> Vec<(String, String)> {
    guard
        .split_whitespace()
        .filter_map(ways)
        .flatten()
        .filter(|w| w.key != "result" && !set.contains(&w.term()))
        .map(|w| {
            let key = format!("{}=", w.key);
            let values: Vec<_> = set.iter().filter_map(|t| t.strip_prefix(&key)).collect();
            let text = if values.is_empty() {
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
            };
            (w.term(), text)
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
    /// Whether this plan is a line through the story, which can share its beats.
    pub fn threaded(&self) -> bool {
        matches!(self.kind.as_str(), "Arc" | "Thread")
    }
    pub fn plan(&self) -> bool {
        PLANS.contains(&self.kind.as_str())
    }
    /// The title, or the kind when it has none.
    pub fn label(&self) -> &str {
        if self.title.is_empty() {
            &self.kind
        } else {
            &self.title
        }
    }
    pub fn unnamed(&self) -> bool {
        self.id.is_empty() || self.parts.iter().any(|p| p.id.is_empty())
    }
    pub fn prepare(&mut self, names: &mut Names) -> Result<()> {
        if self.id.is_empty() {
            self.id = names.name(&self.title, &self.kind, "", !self.scopes.is_empty())
        }
        ensure!(
            self.version > 0
                || !std::iter::once(&self.id)
                    .chain(self.parts.iter().map(|p| &p.id))
                    .any(|id| opaque(id)),
            "Name {} and its passages with short readable IDs such as the-low-gate, or leave the IDs out",
            self.title
        );
        self.title = self.title.trim().to_string();
        ensure!(
            !self.title.is_empty()
                || !(self.plan() || self.kind == "Sequence" || !self.scopes.is_empty()),
            "Give this {} a title",
            self.kind
        );
        ensure!(
            valid_id(&self.id),
            "\"{}\" is not a usable ID for {}. Use up to 100 letters, digits, dots, dashes or underscores.",
            self.id,
            self.title
        );
        let title = self.label().to_string();
        let mut given: HashSet<String> = self.parts.iter().map(|p| p.id.clone()).collect();
        let mut ids = HashSet::new();
        for (i, p) in self.parts.iter_mut().enumerate() {
            let at = format!("Passage {} ({}) in {title}", i + 1, p.kind());
            if p.id.is_empty() {
                p.id = names.part(&self.id, p, &given);
                given.insert(p.id.clone());
                names
                    .parts
                    .entry(p.id.clone())
                    .or_default()
                    .insert(self.id.clone());
            }
            ensure!(
                valid_id(&p.id) && ids.insert(p.id.clone()),
                "{at} needs its own valid ID, not \"{}\"",
                p.id
            );
            ensure!(
                rect(p.crop()),
                "{at} has the crop {:?}. Use [left, top, width, height] in percent within the picture.",
                p.crop()
            );
            check_guard(&p.guard, &at)?;
            ensure!(p.count() >= 0, "{at} needs a count of 0 or more");
            ensure!(
                (0..=6).contains(&p.dimensions().0) && (0..=4).contains(&p.dimensions().1),
                "{at} needs a span from 1 to 6 and a height from 1 to 4"
            );
            ensure!(
                p.balloons().iter().all(|l| !l.body.trim().is_empty()
                    && (0..=100).contains(&l.x)
                    && (0..=100).contains(&l.y)),
                "{at} needs text in each balloon, and x and y from 0 to 100"
            );
            if SETTERS.contains(&p.kind()) {
                ensure!(
                    !p.body.trim().is_empty()
                        && condition(&p.cue)
                        && p.cue.split_whitespace().count() == 1
                        && p.cue.trim() == p.cue,
                    "{at} needs a label in body and one key=value outcome in cue"
                );
            }
            if let Content::Beat {
                role,
                question,
                learner,
                ..
            } = &p.content
            {
                ensure!(
                    role.is_some() != question.trim().is_empty()
                        && (role.is_some() || learner.is_empty()),
                    "{at} needs both a role (raises, hints, answers or needs) and the question it is about, or neither"
                );
            }
            if p.kind() == "line" {
                ensure!(
                    !p.speaker().is_empty(),
                    "{at} needs a speaker, the ID of a character"
                );
            }
            if let Some(t) = p.time() {
                t.validate(&at)?;
            }
            ensure!(
                matches!(p.treatment(), "" | "inline" | "plate" | "opener"),
                "{at} has treatment \"{}\". Use inline, plate or opener.",
                p.treatment()
            );
            ensure!(
                matches!(p.display(), "" | "inline" | "margin" | "popout"),
                "{at} has display \"{}\". Use inline, margin or popout.",
                p.display()
            );
        }
        if let Some(t) = &self.time {
            t.validate(self.label())?;
        }
        for (i, p) in self.parts.iter().enumerate() {
            if !p.passage().is_empty() {
                ensure!(
                    p.passage() != p.id
                        && self
                            .parts
                            .iter()
                            .any(|x| x.id == p.passage() && x.kind() != "annotation"),
                    "Passage {} (annotation) in {title} targets \"{}\", which is not another passage on this page",
                    i + 1,
                    p.passage()
                );
            }
        }
        Ok(())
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
        text.extend(self.fields.values().map(String::as_str));
        text.extend(self.links.iter().map(|l| l.detail.as_str()));
        for p in &self.parts {
            text.extend([
                p.body.as_str(),
                p.caption(),
                p.cue.as_str(),
                p.unit_role(),
                p.anchor(),
                p.category(),
            ]);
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
            p.speaker() == id
                || p.target() == id
                || p.time().is_some_and(|t| t.era == id)
                || p.clue().is_some_and(|c| c.2 == id)
                || p.refs.iter().any(|r| r == id)
                || p.balloons().iter().any(|l| l.speaker == id)
        });
        match part {
            Some(i) => format!(
                "passage {} ({}) in {}",
                i + 1,
                self.parts[i].kind(),
                self.title
            ),
            None if self.time.as_ref().is_some_and(|t| t.era == id) => {
                format!("the era of {}", self.title)
            }
            None => format!("the subject of {}", self.title),
        }
    }
    pub fn references(&self) -> impl Iterator<Item = &str> {
        self.links
            .iter()
            .map(|l| l.target.as_str())
            .chain((!self.subject.is_empty()).then_some(self.subject.as_str()))
            .chain(
                self.time
                    .as_ref()
                    .map(|t| t.era.as_str())
                    .filter(|id| !id.is_empty()),
            )
            .chain(self.parts.iter().flat_map(|p| {
                p.refs
                    .iter()
                    .map(String::as_str)
                    .chain(
                        p.balloons()
                            .iter()
                            .filter(|l| !l.speaker.is_empty())
                            .map(|l| l.speaker.as_str()),
                    )
                    .chain((!p.speaker().is_empty()).then_some(p.speaker()))
                    .chain((!p.target().is_empty()).then_some(p.target()))
                    .chain(p.time().map(|t| t.era.as_str()).filter(|id| !id.is_empty()))
                    .chain(p.clue().map(|c| c.2).filter(|id| !id.is_empty()))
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
            if next.mode != Mode::Ordered {
                index += 1;
                continue;
            }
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
        ensure!(
            self.order.iter().any(|o| o.id == id),
            "There is no placement {id} on this storyboard"
        );
        let mut keep = HashSet::new();
        for o in &self.order {
            if o.id == id || (o.mode == Mode::Ordered && keep.contains(o.parent.as_str())) {
                keep.insert(o.id.as_str());
            }
        }
        for o in &self.order {
            if o.mode == Mode::Unordered && keep.contains(o.parent.as_str()) {
                keep.insert(o.id.as_str());
            }
        }
        Ok(keep)
    }
    /// A route with the outcomes that follow from it. The first that applies wins,
    /// in story order, and a term given in the route is kept.
    pub fn resolve(&self, route: &[String]) -> Vec<String> {
        let mut known = route.to_vec();
        let mut shown = HashSet::from([""]);
        for place in &self.order {
            if place.mode != Mode::Ordered
                || !shown.contains(place.parent.as_str())
                || !active(&place.guard, &known)
            {
                continue;
            }
            shown.insert(&place.id);
            let mut stage = true;
            for p in self.page(&place.page).map_or(&[][..], |p| &p.parts) {
                if p.kind() == "screen" {
                    stage = active(&p.guard, &known);
                }
                let key = p.cue.split_inclusive('=').next().unwrap_or_default();
                if p.kind() == "outcome"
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
    /// Conditions that nothing in the story can satisfy.
    pub fn unmet(&self) -> Vec<Unmet> {
        let set = self.set();
        let mut found = vec![];
        let mut add = |owner: &str, part: &str, guard: &str, at: &str| {
            found.extend(
                unmet(&set, guard, at)
                    .into_iter()
                    .map(|(term, text)| Unmet {
                        owner: owner.into(),
                        key: format!("{owner} {part} {term}"),
                        text,
                    }),
            );
        };
        for o in &self.order {
            let title = self.page(&o.page).map_or(String::new(), |p| self.name(p));
            add(&o.id, "", &o.guard, &title);
        }
        for p in &self.pages {
            for (i, b) in p.parts.iter().enumerate() {
                let at = format!("Passage {} ({}) in {}", i + 1, b.kind(), self.name(p));
                add(&p.id, &b.id, &b.guard, &at);
            }
        }
        found
    }
    /// Point beats at the card that shows them, and at the lines quoted from it.
    /// Returns the plans this changed.
    pub fn show(&mut self, page: &str, beats: &[Shown], version: i64) -> Result<Vec<String>> {
        if beats.is_empty() {
            return Ok(vec![]);
        }
        let card = self.page(page)?;
        ensure!(!card.plan(), "Link beats from the card that shows them");
        let places: Vec<_> = self.order.iter().filter(|o| o.page == page).collect();
        let [place] = places[..] else {
            bail!(
                "{} is used in several places. Set the beat's destination in its plan instead.",
                card.label()
            )
        };
        let place = place.id.clone();
        let mut links: Vec<(&str, Vec<String>)> = vec![];
        for x in beats {
            let line = if x.words.trim().is_empty() {
                None
            } else {
                let found: Vec<_> = card.parts.iter().filter(|b| b.says(&x.words)).collect();
                let [line] = found[..] else {
                    bail!(
                        "{} passages in {} contain \"{}\". Quote words from one passage.",
                        found.len(),
                        card.label(),
                        x.words
                    )
                };
                Some(line.id.clone())
            };
            match links.iter_mut().find(|(id, _)| *id == x.beat) {
                Some((_, lines)) => lines.extend(line),
                None => links.push((&x.beat, line.into_iter().collect())),
            }
        }
        let mut changed = vec![];
        for (id, lines) in links {
            let mut found: Vec<_> = self
                .pages
                .iter_mut()
                .filter(|p| p.plan() && p.parts.iter().any(|b| b.id == id))
                .collect();
            let [plan] = &mut found[..] else {
                bail!(
                    "{} plans have a beat {id}. Use a beat ID from read_plans.",
                    found.len()
                )
            };
            for b in plan.parts.iter_mut().filter(|b| b.id == id) {
                let Content::Beat {
                    destination,
                    passages,
                    ..
                } = &mut b.content
                else {
                    bail!("{id} is not a beat")
                };
                destination.clone_from(&place);
                passages.clone_from(&lines);
            }
            plan.version = version;
            changed.push(plan.id.clone());
        }
        Ok(changed)
    }
    /// Every beat of a thread with the plan that holds it. A beat shared from another
    /// plan comes where the story shows it.
    pub fn beats<'a>(&'a self, plan: &'a Page) -> Vec<(&'a Page, &'a Part)> {
        let mut out: Vec<_> = plan.parts.iter().map(|b| (plan, b)).collect();
        for p in self.pages.iter().filter(|p| p.plan() && p.id != plan.id) {
            for b in p.parts.iter().filter(|b| b.threads().contains(&plan.id)) {
                let at = self.spot(b).map_or(out.len(), |spot| {
                    let later = |x: &(&Page, &Part)| self.spot(x.1).is_some_and(|n| n > spot);
                    out.iter().position(later).unwrap_or(out.len())
                });
                out.insert(at, (p, b));
            }
        }
        out
    }
    fn spot(&self, beat: &Part) -> Option<usize> {
        self.order.iter().position(|o| o.id == beat.destination())
    }
    /// Beats that say nothing led to them. The beat that opens its thread needs no
    /// cause, and an Event is a fact of the world.
    pub fn uncaused(&self) -> Vec<(&Page, &Part)> {
        let threads = self.pages.iter().filter(|p| p.threaded());
        threads
            .flat_map(|p| {
                let first = self.beats(p).first().map(|x| &x.1.id);
                let rest = p.parts.iter().filter(move |b| Some(&b.id) != first);
                rest.map(move |b| (p, b))
            })
            .filter(|(_, b)| b.because().is_empty())
            .collect()
    }
    /// Beats of a removed plan stay in the story when another thread shares them.
    /// Returns the plans that now hold one.
    pub fn rehome(&mut self, orphans: Vec<Part>, version: i64) -> Vec<String> {
        let mut changed = vec![];
        for mut b in orphans {
            // The workbench has moved it already.
            if self
                .pages
                .iter()
                .flat_map(|p| &p.parts)
                .any(|x| x.id == b.id)
            {
                continue;
            }
            let spot = self.spot(&b);
            let home = |t: &String| self.pages.iter().position(|p| p.id == *t && p.threaded());
            let Some(home) = b.threads().iter().find_map(home) else {
                continue;
            };
            let id = self.pages[home].id.clone();
            if let Content::Beat { threads, .. } = &mut b.content {
                threads.retain(|t| *t != id);
            }
            let at = self.pages[home]
                .parts
                .iter()
                .position(|x| spot.is_some() && self.spot(x) > spot)
                .unwrap_or(self.pages[home].parts.len());
            self.pages[home].parts.insert(at, b);
            self.pages[home].version = version;
            changed.push(id);
        }
        changed
    }
    /// Causes have to lead somewhere, so a beat cannot be among its own.
    fn check_causes(&self) -> Result<()> {
        let mut left: HashMap<&str, &[String]> = self
            .pages
            .iter()
            .filter(|p| p.plan())
            .flat_map(|p| &p.parts)
            .filter(|b| !b.because().is_empty())
            .map(|b| (b.id.as_str(), b.because()))
            .collect();
        loop {
            let settled: Vec<_> = left
                .iter()
                .filter(|(_, causes)| causes.iter().all(|c| !left.contains_key(c.as_str())))
                .map(|(id, _)| *id)
                .collect();
            if settled.is_empty() {
                break;
            }
            left.retain(|id, _| !settled.contains(id));
        }
        // Whatever remains leads back into a circle, so follow it round.
        let Some(mut at) = left.keys().min().copied() else {
            return Ok(());
        };
        let mut trail = vec![];
        while !trail.contains(&at) {
            trail.push(at);
            let next = left[at].iter().find(|c| left.contains_key(c.as_str()));
            at = next.map_or(at, String::as_str);
        }
        let round = trail.iter().position(|x| *x == at).unwrap_or_default();
        bail!(
            "These beats would cause each other in a circle: {}. because names only what came before.",
            trail[round..].join(", ")
        )
    }
    fn check_beat(&self, page: &Page, b: &Part) -> Result<()> {
        let mut seen = HashSet::new();
        for id in b.threads() {
            ensure!(
                page.threaded() && self.pages.iter().any(|p| p.id == *id && p.threaded()),
                "Beat {} in {} can share only between Arcs and Threads in this edition, and {id} is not another one. Use event for an Event.",
                b.id,
                page.label()
            );
            ensure!(
                *id != page.id && seen.insert(id),
                "Beat {} is already in {id}, so list only its other threads",
                b.id
            );
        }
        for id in b.because() {
            let found = self
                .pages
                .iter()
                .filter(|p| p.kind != "Experience" && p.plan())
                .flat_map(|p| &p.parts)
                .filter(|x| x.id == *id)
                .count();
            ensure!(
                found == 1 && *id != b.id && seen.insert(id),
                "Beat {} in {} says it is because of {id}. Name each cause once, by the ID of another beat from read_plans.",
                b.id,
                page.label()
            );
        }
        Ok(())
    }
    /// Drop links from beats to writing this save removed. A beat is a private
    /// note, so it gives way to the writing. Plans in the save itself are left
    /// for validation, which names the link that is wrong.
    pub fn unlink(&mut self, touched: &[String], version: i64) -> (Vec<String>, Vec<String>) {
        let parts: HashMap<String, HashSet<String>> = self
            .order
            .iter()
            .filter_map(|o| {
                let page = self.page(&o.page).ok()?;
                let ids = page.parts.iter().map(|b| b.id.clone()).collect();
                Some((o.id.clone(), ids))
            })
            .collect();
        let plans = || self.pages.iter().filter(|p| p.plan());
        let threads: HashSet<String> = plans().map(|p| p.id.clone()).collect();
        let beats: HashSet<String> = plans()
            .flat_map(|p| p.parts.iter().map(|b| b.id.clone()))
            .collect();
        let (mut changed, mut warnings) = (vec![], vec![]);
        for p in &mut self.pages {
            if !p.plan() || touched.contains(&p.id) {
                continue;
            }
            let mut stale = false;
            for (i, b) in p.parts.iter_mut().enumerate() {
                let Content::Beat {
                    destination,
                    passages,
                    threads: shared,
                    because,
                    ..
                } = &mut b.content
                else {
                    continue;
                };
                let before = (shared.len(), because.len());
                shared.retain(|id| threads.contains(id));
                because.retain(|id| beats.contains(id));
                stale |= before != (shared.len(), because.len());
                if because.len() < before.1 {
                    warnings.push(format!(
                        "Beat {} in {} lost a cause, because that beat was removed. Set because again if something else led to it.",
                        i + 1,
                        p.title
                    ));
                }
                if destination.is_empty() {
                    continue;
                }
                let lost = match parts.get(destination.as_str()) {
                    None => {
                        destination.clear();
                        passages.clear();
                        "its scene, which was removed"
                    }
                    Some(ids) => {
                        let before = passages.len();
                        passages.retain(|id| ids.contains(id));
                        if passages.len() == before {
                            continue;
                        }
                        "passages that were replaced or removed"
                    }
                };
                stale = true;
                warnings.push(format!(
                    "Beat {} in {} no longer links to {lost}. Link it again if it still applies.",
                    i + 1,
                    p.title
                ));
            }
            if stale {
                p.version = version;
                changed.push(p.id.clone());
            }
        }
        (changed, warnings)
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
    // Require depth-first order so a sequence always moves as a complete subtree.
    pub fn validate(&self, kinds: &[PageKind]) -> Result<()> {
        let mut seen = HashSet::new();
        let mut ancestors = vec![""];
        for p in &self.order {
            if let Some(g) = &p.game {
                ensure!(
                    [&g.key, &g.after, &g.site]
                        .iter()
                        .all(|s| s.is_empty() || valid_id(s)),
                    "Use valid game, location and level IDs"
                );
            }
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
            if p.game.as_ref().is_some_and(|g| g.banter) {
                let card = self.page(&p.page)?;
                ensure!(
                    p.mode == Mode::Unordered
                        && layout(kinds, &card.kind) == "Dialogue"
                        && card
                            .parts
                            .iter()
                            .all(|b| matches!(b.kind(), "line" | "action" | "note" | "paragraph")),
                    "Banter uses an unordered Dialogue page without choices or outcomes"
                );
            }
            if p.mode != Mode::Ordered {
                ensure!(
                    !self.folder(self.page(&p.page)?),
                    "A section belongs in story order"
                );
                match p.mode {
                    Mode::Unplaced => {
                        ensure!(p.parent.is_empty(), "An unplaced page has no parent")
                    }
                    Mode::Unordered => ensure!(
                        (p.parent.is_empty() && p.game.as_ref().is_some_and(|g| g.anywhere))
                            || self
                                .order
                                .iter()
                                .any(|x| x.id == p.parent && x.mode == Mode::Ordered),
                        "An unordered discovery needs a level or section placement as parent"
                    ),
                    _ => unreachable!(),
                }
                continue;
            }
            while ancestors.last().is_some_and(|s| *s != p.parent) {
                ancestors.pop();
            }
            ensure!(
                !ancestors.is_empty(),
                "Place children immediately after their parent, in reading order"
            );
            ancestors.push(&p.id);
        }
        self.check_stages(kinds)?;
        self.check_causes()?;
        let lib: HashMap<_, _> = self.library.iter().map(|x| (x.id.as_str(), x)).collect();
        for p in &self.pages {
            let base = layout(kinds, &p.kind);
            ensure!(
                p.plan() || FORMATS.iter().any(|f| f.kind == base),
                "{} has the unknown card kind \"{}\". Use one of: {}, {}. See read_page_kinds or define_page_kind for custom kinds.",
                p.label(),
                p.kind,
                FORMATS
                    .iter()
                    .map(|f| f.kind)
                    .collect::<Vec<_>>()
                    .join(", "),
                PLANS.join(", ")
            );
            ensure!(
                !lib.contains_key(p.id.as_str()),
                "{} uses the ID of a library entry, {}",
                p.label(),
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
            for key in p.fields.keys() {
                ensure!(
                    kinds
                        .iter()
                        .any(|k| k.name == p.kind && k.fields.contains(key)),
                    "{} has no field {key}. Check read_page_kinds.",
                    p.kind
                );
            }
            if !p.subject.is_empty() {
                let is_person = lib[p.subject.as_str()].kind == "Character";
                ensure!(
                    p.kind != "Experience"
                        && match base {
                            "Dossier" => is_person,
                            "Lore" => !is_person,
                            _ => true,
                        },
                    "Choose a character for a dossier or a world entry for lore"
                );
            }
            self.check_composition(p, kinds)?;
            for b in &p.parts {
                ensure!(
                    b.balloons().iter().all(
                        |l| l.speaker.is_empty() || lib[l.speaker.as_str()].kind == "Character"
                    ),
                    "A balloon in {} is spoken by an entry that is not a character",
                    p.label()
                );
                if let Some((_, _, learner)) = b.clue()
                    && !learner.is_empty()
                {
                    ensure!(
                        lib[learner].kind == "Character",
                        "{} in {} is not a character, so cannot learn anything",
                        lib[learner].title,
                        p.label()
                    );
                }
                if !b.speaker().is_empty() {
                    ensure!(
                        lib[b.speaker()].kind == "Character",
                        "{} in {} is not a character, so cannot speak",
                        lib[b.speaker()].title,
                        p.label()
                    );
                }
            }
        }
        Ok(())
    }
    fn check_composition(&self, page: &Page, kinds: &[PageKind]) -> Result<()> {
        let base = layout(kinds, &page.kind);
        let format = FORMATS.iter().find(|f| f.kind == base);
        let mut screen = false;
        for b in &page.parts {
            if let Some(g) = &b.game {
                g.validate(b.kind())?;
            }
            let ok = match page.kind.as_str() {
                "Experience" => b.kind() == "screen" || (screen && b.kind() == "slot"),
                "Event" | "Thread" | "Arc" => b.kind() == "beat",
                _ => format.is_some_and(|f| f.parts.contains(&b.kind())),
            };
            ensure!(
                ok,
                "Check {} in {}. {}",
                b.kind(),
                page.label(),
                format
                    .map(|f| format!("{} accepts: {}", f.kind, f.parts.join(", ")))
                    .unwrap_or_else(|| {
                        "Start each experience with a screen. Story plans use beats.".into()
                    })
            );
            screen |= b.kind() == "screen";
            self.check_beat(page, b)?;
            ensure!(
                b.event().is_empty()
                    || (b.kind() == "beat"
                        && self
                            .pages
                            .iter()
                            .any(|p| p.kind == "Event" && p.id == b.event() && p.id != page.id)),
                "Choose an event in this edition"
            );
            if b.destination().is_empty() {
                ensure!(
                    b.kind() != "slot" && b.passages().is_empty(),
                    "Choose a source in {}",
                    page.label()
                );
                continue;
            }
            ensure!(
                matches!(b.kind(), "beat" | "slot"),
                "Link a beat or a screen source"
            );
            let Some(place) = self.order.iter().find(|p| p.id == b.destination()) else {
                bail!(
                    "Relink {}: {} is not a placement on this storyboard",
                    page.label(),
                    b.destination()
                )
            };
            ensure!(
                b.kind() != "slot" || place.mode == Mode::Ordered,
                "Only ordered placements can be used as screen sources"
            );
            let source = self.page(&place.page)?;
            ensure!(
                layout(kinds, &source.kind) != "Gameplay",
                "Gameplay cards are author-only and cannot be included in audience screens"
            );
            ensure!(
                base != "Mission" || layout(kinds, &source.kind) != "Mission",
                "A mission can include scenes and passages from other cards"
            );
            ensure!(
                b.passages()
                    .iter()
                    .all(|id| source.parts.iter().any(|p| &p.id == id)),
                "Relink the selected passages in {} before removing them",
                page.label()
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
            if let Some(g) = &b.game {
                known.extend(g.inputs.iter().cloned());
            }
            if SETTERS.contains(&b.kind()) {
                known.insert(b.cue.clone());
            }
            if matches!(b.kind(), "success" | "failure") {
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
    /// Whether a page holds an author-only mechanical plan, hidden from readers.
    pub fn is_gameplay(&self, p: &Page) -> bool {
        layout(&self.page_kinds, &p.kind) == "Gameplay"
    }
    /// Author-only Gameplay placements that govern this placement, nearest enclosing
    /// folder first. If this placement is a folder, its own Gameplay cards come first.
    pub fn gameplay_for(&self, placement: &str) -> Vec<&Place> {
        let Some(start) = self.order.iter().find(|o| o.id == placement) else {
            return vec![];
        };
        let mut folders = vec![];
        if self.page(&start.page).is_ok_and(|p| self.folder(p)) {
            folders.push(start.id.as_str());
        }
        let mut parent = start.parent.as_str();
        while !parent.is_empty() {
            folders.push(parent);
            parent = self
                .order
                .iter()
                .find(|o| o.id == parent)
                .map_or("", |o| o.parent.as_str());
        }
        let mut out = vec![];
        for folder in folders {
            for o in &self.order {
                if o.mode == Mode::Ordered
                    && o.parent == folder
                    && o.id != placement
                    && self.page(&o.page).is_ok_and(|p| self.is_gameplay(p))
                {
                    out.push(o);
                }
            }
        }
        out
    }
    /// Short list of mechanical items on a Gameplay card, for storyboard scanning.
    pub fn gameplay_items(&self, p: &Page) -> Vec<String> {
        let name = |id: &str| self.page(id).map_or("", |x| x.title.as_str());
        p.parts
            .iter()
            .filter(|b| matches!(b.kind(), "requirement" | "unit"))
            .map(|b| {
                let text = b.summary(name);
                if b.guard.is_empty() || text.is_empty() {
                    text
                } else {
                    format!("{text} [{}]", b.guard)
                }
            })
            .filter(|s| !s.is_empty())
            .collect()
    }
    /// The cards that can come right before or after this one on some route.
    pub fn neighbors(&self, n: usize, forward: bool) -> Vec<&Place> {
        if self.order[n].mode != Mode::Ordered {
            return vec![];
        }
        let mine = self.conditions(&self.order[n]);
        let rest: Vec<_> = if forward {
            self.order[n + 1..].iter().collect()
        } else {
            self.order[..n].iter().rev().collect()
        };
        let mut found = vec![];
        for place in rest {
            if place.mode != Mode::Ordered
                || self
                    .page(&place.page)
                    .is_ok_and(|p| self.folder(p) || self.is_gameplay(p))
            {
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
                p.mode == Mode::Ordered
                    && shown.contains(p.parent.as_str())
                    && active(&p.guard, route)
                    && shown.insert(&p.id)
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
        let mut part = Part {
            game: None,
            id: String::new(),
            guard: String::new(),
            refs: vec![],
            cue: String::new(),
            body: String::new(),
            content: Content::Action {},
        };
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
            part.content = Content::Line {
                speaker: found[0].id.clone(),
                direction: direction.trim().into(),
            };
            part.body = line.trim().into();
        } else if let Some(title) = row.strip_prefix("# ") {
            part.content = Content::Heading {};
            part.body = title.into();
        } else {
            part.body = row.into();
        }
        parts.push(part);
    }
    Ok(parts)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slugs_are_short_readable_names() {
        for (name, words, want) in [
            ("The Low Gate", 12, "the-low-gate"),
            ("Zoë’s  “Crossing”!", 12, "zoes-crossing"),
            (
                "Is it open? She waits by the door.",
                5,
                "is-it-open-she-waits",
            ),
            (
                "Catalyst Castellum — The Thirteenth Stroke of",
                12,
                "catalyst-castellum-the-thirteenth-stroke",
            ),
            ("海の門", 12, "scene"),
            ("9d89644bda3b465f927038bdc6838722", 12, "scene"),
        ] {
            assert_eq!(slug(name, words, "scene"), want);
        }
        assert_eq!(slug(&"a".repeat(90), 5, "").len(), 40);
        assert_eq!(free("yes", |x| ["yes", "yes-2"].contains(&x)), "yes-3");
    }
    fn place(id: &str, parent: &str, guard: &str) -> Place {
        Place {
            game: None,
            stage: String::new(),
            mode: Mode::Ordered,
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
            game: None,
            content: Content::Outcome {},
            id: String::new(),
            body: String::new(),
            refs: vec![],
            cue: cue.into(),
            guard: guard.into(),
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
            parts: script(body, &[]).unwrap(),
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
    #[test]
    fn annotations_and_chronology_validate_cleanly() {
        let mut names = Names::default();
        let mut p: Page = serde_json::from_value(serde_json::json!({
            "id": "chronicle-one",
            "kind": "Prose",
            "title": "Chronicle One",
            "time": {"era": "first-age", "order": 10, "end": 25},
            "parts": [
                {"id": "p1", "kind": "paragraph", "body": "The seven drafts sat beneath the ice."},
                {"id": "n1", "kind": "annotation", "passage": "p1", "anchor": "seven drafts", "category": "skepticism", "display": "margin", "body": "Actually eleven."},
                {"id": "img1", "kind": "image", "art": "", "caption": "Ice core", "treatment": "plate"}
            ]
        }))
        .unwrap();
        assert!(p.prepare(&mut names).is_ok());
        assert!(p.references().any(|r| r == "first-age"));

        // Invalid annotation target is rejected.
        let mut bad_target: Page = serde_json::from_value(serde_json::json!({
            "id": "bad",
            "kind": "Prose",
            "title": "Bad",
            "parts": [{"id": "n1", "kind": "annotation", "passage": "missing", "body": "Oops"}]
        }))
        .unwrap();
        assert!(bad_target.prepare(&mut names).is_err());

        // Invalid display and treatment are rejected.
        let mut bad_display: Page = serde_json::from_value(serde_json::json!({
            "id": "bad2",
            "kind": "Prose",
            "title": "Bad2",
            "parts": [{"id": "n1", "kind": "annotation", "display": "sidebar", "body": "Oops"}]
        }))
        .unwrap();
        assert!(bad_display.prepare(&mut names).is_err());

        let mut bad_treatment: Page = serde_json::from_value(serde_json::json!({
            "id": "bad3",
            "kind": "Prose",
            "title": "Bad3",
            "parts": [{"id": "i1", "kind": "image", "treatment": "poster"}]
        }))
        .unwrap();
        assert!(bad_treatment.prepare(&mut names).is_err());

        // Reversed chronology range is rejected.
        let mut bad_time: Page = serde_json::from_value(serde_json::json!({
            "id": "bad4",
            "kind": "Prose",
            "title": "Bad4",
            "time": {"era": "first-age", "order": 30, "end": 10}
        }))
        .unwrap();
        assert!(bad_time.prepare(&mut names).is_err());
    }
    #[test]
    fn story_plans_can_hold_subjects_and_beat_chronology() {
        let mut b = Book::default();
        b.library.push(
            serde_json::from_value(
                serde_json::json!({"id":"accord","kind":"Faction","title":"Flipper Accord"}),
            )
            .unwrap(),
        );
        b.library.push(
            serde_json::from_value(serde_json::json!({"id":"thaw","kind":"Era","title":"The Great Thaw","time":{"order":1}})).unwrap(),
        );
        b.pages.push(
            serde_json::from_value(serde_json::json!({
                "id": "accord-thread",
                "kind": "Thread",
                "title": "The Accord",
                "subject": "accord",
                "parts": [{"id": "b1", "kind": "beat", "body": "Signed on pressed ice.", "time": {"era": "thaw", "order": 12}}]
            }))
            .unwrap(),
        );
        assert!(b.validate(&[]).is_ok());

        // Experience plans still cannot take a subject.
        b.pages.push(
            serde_json::from_value(serde_json::json!({
                "id": "exp",
                "kind": "Experience",
                "title": "Play",
                "subject": "accord",
                "parts": []
            }))
            .unwrap(),
        );
        assert!(b.validate(&[]).is_err());
    }
}
