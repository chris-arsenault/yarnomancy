//! Facts about a story, worked out by playing its routes. Nothing here judges
//! the writing.
use crate::{composition::written, model::*, store::*};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

/// Most stories have fewer routes than this. Longer ones are sampled.
const ROUTES: usize = 1000;
/// Report writing that fewer than one route in this many reaches.
const RARE: usize = 20;

/// One way through the story: what was decided and the placements it showed.
pub struct Walk {
    pub route: Vec<String>,
    pub shown: Vec<usize>,
    words: usize,
}
type Seen = HashMap<(usize, usize), usize>;
struct Routes {
    walks: Vec<Walk>,
    every: bool,
    // How many routes show each passage, by placement and position.
    seen: Seen,
}

fn key(term: &str) -> &str {
    term.split('=').next().unwrap_or_default()
}
fn count(text: &str) -> usize {
    text.split_whitespace().count()
}
fn says(b: &Part) -> usize {
    let own = if matches!(b.kind(), "panel" | "image") {
        count(b.caption())
    } else {
        count(&b.body)
    };
    own + b.balloons().iter().map(|l| count(&l.body)).sum::<usize>()
}
fn hidden(b: &Part) -> bool {
    matches!(
        b.kind(),
        "note" | "outcome" | "screen" | "slot" | "beat" | "requirement" | "unit"
    )
}
fn uses_result(book: &Book) -> bool {
    let parts = book.pages.iter().flat_map(|p| &p.parts);
    parts
        .clone()
        .any(|b| matches!(b.kind(), "success" | "failure"))
        || parts
            .map(|b| &b.guard)
            .chain(book.order.iter().map(|o| &o.guard))
            .flat_map(|g| g.split_whitespace())
            .filter_map(ways)
            .flatten()
            .any(|w| w.key == "result")
}

/// Play the story once. Each decision is made when the audience reaches it, so
/// writing that depends on a later choice stays hidden.
fn walk(
    book: &Book,
    result: bool,
    pages: &[Option<&Page>],
    seen: &mut Seen,
    pick: &mut dyn FnMut(usize) -> usize,
) -> Walk {
    let mut route: Vec<String> = vec![];
    if result {
        route.push(["result=success", "result=failure"][pick(2)].into());
    }
    for term in book
        .pages
        .iter()
        .flat_map(|p| &p.parts)
        .filter_map(|p| p.game.as_ref())
        .flat_map(|g| &g.inputs)
        .collect::<BTreeSet<_>>()
    {
        if !route.iter().any(|v| key(v) == key(term)) && pick(2) == 1 {
            route.push(term.clone());
        }
    }
    let mut parents = HashSet::from([""]);
    let mut shown = vec![];
    let mut words = 0;
    for (n, place) in book.order.iter().enumerate() {
        if place.mode != Mode::Ordered
            || !parents.contains(place.parent.as_str())
            || !active(&place.guard, &route)
        {
            continue;
        }
        parents.insert(&place.id);
        shown.push(n);
        let Some(page) = pages[n] else {
            continue;
        };
        let mut stage = true;
        for (i, b) in page.parts.iter().enumerate() {
            if b.kind() == "screen" {
                stage = active(&b.guard, &route);
                continue;
            }
            if !stage || !active(&b.guard, &route) {
                continue;
            }
            *seen.entry((n, i)).or_default() += 1;
            if !hidden(b) {
                words += says(b);
            }
            if !SETTERS.contains(&b.kind()) || route.iter().any(|t| key(t) == key(&b.cue)) {
                continue;
            }
            match b.kind() {
                "outcome" => route.push(b.cue.clone()),
                "optional" => {
                    if pick(2) == 1 {
                        route.push(b.cue.clone());
                    }
                }
                _ => {
                    let answers: Vec<_> = page
                        .parts
                        .iter()
                        .filter(|x| {
                            x.kind() == "option"
                                && key(&x.cue) == key(&b.cue)
                                && active(&x.guard, &route)
                        })
                        .collect();
                    let cue = answers[pick(answers.len())].cue.clone();
                    route.push(cue);
                }
            }
        }
    }
    Walk {
        route,
        shown,
        words,
    }
}
/// Every route, or an even sample of a story with too many to play.
fn routes(book: &Book) -> Routes {
    let result = uses_result(book);
    let pages: Vec<_> = book.order.iter().map(|o| book.page(&o.page).ok()).collect();
    let mut out = Routes {
        walks: vec![],
        every: true,
        seen: HashMap::new(),
    };
    let mut plan: Vec<usize> = vec![];
    loop {
        let mut choices = vec![];
        let next = walk(book, result, &pages, &mut out.seen, &mut |n| {
            let i = choices.len();
            choices.push(n);
            if i == plan.len() {
                plan.push(0);
            }
            plan[i]
        });
        out.walks.push(next);
        while plan
            .last()
            .is_some_and(|x| x + 1 >= choices[plan.len() - 1])
        {
            plan.pop();
        }
        let Some(last) = plan.last_mut() else {
            return out;
        };
        *last += 1;
        if out.walks.len() == ROUTES {
            break;
        }
    }
    // The same story always gives the same sample.
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    out.walks.clear();
    out.seen.clear();
    out.every = false;
    for _ in 0..ROUTES {
        let next = walk(book, result, &pages, &mut out.seen, &mut |n| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 32) as usize % n
        });
        out.walks.push(next);
    }
    out
}

/* What each answer changes */

/// Whether a condition asks about this outcome and lets its writing appear.
fn invites(guard: &str, term: &str) -> bool {
    let (k, v) = term.split_once('=').unwrap_or((term, ""));
    let mut asked = false;
    for t in guard.split_whitespace().filter_map(ways) {
        let mine: Vec<_> = t.iter().filter(|w| w.key == k).collect();
        if mine.is_empty() {
            continue;
        }
        if mine.iter().any(|w| w.holds(v)) {
            asked = true;
        } else if mine.len() == t.len() {
            return false;
        }
    }
    asked
}
/// Cards in story order, which is how distances are counted.
fn cards(book: &Book) -> Vec<&Place> {
    book.order
        .iter()
        .filter(|o| {
            o.mode == Mode::Ordered
                && book
                    .page(&o.page)
                    .is_ok_and(|p| !book.folder(p) && !book.is_gameplay(p))
        })
        .collect()
}
/// Journal reveals come between pages without lengthening the wait for a scene.
fn reveals(book: &Book, o: &Place) -> bool {
    book.page(&o.page)
        .is_ok_and(|p| matches!(p.kind.as_str(), "Dossier" | "Lore"))
}
/// Cards strictly between two positions, leaving out reveals.
fn passed(book: &Book, story: &[&Place], from: usize, to: usize) -> usize {
    story
        .get(from + 1..to)
        .unwrap_or_default()
        .iter()
        .filter(|o| !reveals(book, o))
        .count()
}
struct Effect<'a> {
    place: &'a Place,
    page: &'a Page,
    part: Option<&'a Part>,
    through: Vec<String>,
}
fn effects<'a>(book: &'a Book, term: &str) -> Vec<Effect<'a>> {
    let mut found = vec![];
    let mut queue = vec![(term.to_owned(), vec![])];
    let mut asked = HashSet::from([term.to_owned()]);
    while let Some((term, through)) = queue.pop() {
        for place in &book.order {
            let Ok(page) = book.page(&place.page) else {
                continue;
            };
            if invites(&place.guard, &term) {
                found.push(Effect {
                    place,
                    page,
                    part: None,
                    through: through.clone(),
                });
            }
            for part in page.parts.iter().filter(|b| invites(&b.guard, &term)) {
                if part.kind() == "outcome" {
                    if asked.insert(part.cue.clone()) {
                        let mut path = through.clone();
                        path.push(part.cue.clone());
                        queue.push((part.cue.clone(), path));
                    }
                    continue;
                }
                found.push(Effect {
                    place,
                    page,
                    part: Some(part),
                    through: through.clone(),
                });
            }
        }
    }
    found
}
struct Answer<'a> {
    place: &'a Place,
    page: &'a Page,
    part: &'a Part,
}
/// The answers, goals and results that set each outcome, in story order.
fn answers(book: &Book) -> Vec<(String, Vec<Answer<'_>>)> {
    let mut out: Vec<(String, Vec<Answer>)> = vec![];
    for place in &book.order {
        let Ok(page) = book.page(&place.page) else {
            continue;
        };
        for part in page.parts.iter().filter(|b| SETTERS.contains(&b.kind())) {
            let k = key(&part.cue);
            let at = out.iter().position(|(x, _)| x == k).unwrap_or_else(|| {
                out.push((k.into(), vec![]));
                out.len() - 1
            });
            if !out[at].1.iter().any(|a| a.part.cue == part.cue) {
                out[at].1.push(Answer { place, page, part });
            }
        }
    }
    out
}
/// Everything that depends on each answer to one choice.
pub fn follow(book: &Book, a: &Value) -> Result<Value> {
    let wanted = key(required(a, "choice")?);
    let all = answers(book);
    let Some((_, group)) = all.iter().find(|(k, _)| k == wanted) else {
        anyhow::bail!(
            "Nothing here sets {wanted}. Choices: {}",
            all.iter()
                .map(|(k, _)| k.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        )
    };
    let story = cards(book);
    let position = |id: &str| story.iter().position(|o| o.id == id);
    let changes = |x: &Answer, term: &str| {
        let from = position(&x.place.id);
        let mut changes: Vec<_> = effects(book, term)
                .into_iter()
                .map(|e| {
                    // A section counts from the first card inside it.
                    let to = position(&e.place.id).or_else(|| {
                        let inside = book.within(&e.place.id).ok()?;
                        story.iter().position(|o| inside.contains(o.id.as_str()))
                    });
                    let later = from.zip(to).map(|(a, b)| {
                        let far = passed(book, &story, a.min(b), a.max(b)) as i64 + 1;
                        far * (b as i64 - a as i64).signum()
                    });
                    (
                        later,
                        json!({"placement":e.place.id,"title":book.name(e.page),"kind":match e.part { Some(p) => p.kind(), None => e.page.kind.as_str() },
                            "part":e.part.map(|p| &p.id),"text":e.part.map(|p| p.summary(|id| book.page(id).map_or("", |x| x.title.as_str()))),
                            "through":e.through,"cards_later":later}),
                    )
                })
                .collect();
        changes.sort_by_key(|(later, _)| later.unwrap_or(i64::MAX));
        changes.into_iter().map(|(_, v)| v).collect::<Vec<_>>()
    };
    let mut list: Vec<_> = group
        .iter()
        .map(|x| {
            json!({"sets":x.part.cue,"text":x.part.body,"placement":x.place.id,"title":x.page.title,"part":x.part.id,
                "gameplay":gameplay(book,&x.part.cue),"changes":changes(x, &x.part.cue)})
        })
        .collect();
    // A goal has one answer. Leaving it undone can change the story too.
    if let [x] = &group[..] {
        let without = changes(x, &undone(wanted));
        if !without.is_empty() {
            list.push(
                json!({"sets":format!("!{}", x.part.cue),"text":format!("Without: {}", x.part.body),
                "placement":x.place.id,"title":x.page.title,"part":x.part.id,"changes":without}),
            );
        }
    }
    Ok(json!({"choice":wanted,"answers":list}))
}
/// A term for an outcome that never happened, which only !key=value accepts.
fn undone(key: &str) -> String {
    format!("{key}=")
}
fn gameplay(book: &Book, term: &str) -> BTreeSet<String> {
    let mut reached = BTreeSet::from([term.to_string()]);
    let parts = || book.pages.iter().flat_map(|p| &p.parts);
    loop {
        let n = reached.len();
        for b in parts().filter(|b| b.kind() == "outcome") {
            if reached.iter().any(|v| invites(&b.guard, v)) {
                reached.insert(b.cue.clone());
            }
        }
        if reached.len() == n {
            break;
        }
    }
    parts()
        .filter_map(|p| p.game.as_ref())
        .flat_map(|g| &g.consumes)
        .filter(|t| reached.contains(*t))
        .cloned()
        .collect()
}
fn loose_choices(book: &Book) -> Vec<Value> {
    let mut out = vec![];
    for (k, group) in answers(book) {
        let mut same: BTreeMap<Vec<String>, Vec<&Answer>> = BTreeMap::new();
        for x in &group {
            let mut mark: Vec<_> = effects(book, &x.part.cue)
                .iter()
                .map(|e| format!("{}/{}", e.place.id, e.part.map_or("", |p| &p.id)))
                .collect();
            mark.extend(gameplay(book, &x.part.cue));
            mark.sort();
            same.entry(mark).or_default().push(x);
        }
        for (mark, list) in same {
            // One answer with no effect still differs from the others.
            if list.len() < 2 && (group.len() > 1 || !mark.is_empty()) {
                continue;
            }
            if group.len() == 1 && !effects(book, &undone(&k)).is_empty() {
                continue;
            }
            let problem = if mark.is_empty() {
                "Nothing later depends on this."
            } else {
                "These lead to the same writing."
            };
            out.push(json!({"choice":k,"placement":list[0].place.id,"title":list[0].page.title,"kind":list[0].part.kind(),
                "answers":list.iter().map(|x| json!({"sets":x.part.cue,"text":x.part.body})).collect::<Vec<_>>(),"problem":problem}));
        }
    }
    out
}

/* What the audience and the characters know */

struct Clue<'a> {
    plan: &'a Page,
    beat: &'a Part,
    role: Role,
    place: Option<usize>,
    // Where in the card it falls, when the beat names passages.
}
struct Question<'a> {
    text: &'a str,
    learner: &'a str,
    clues: Vec<Clue<'a>>,
}
/// Questions match whatever their capitals and closing punctuation.
fn same(question: &str) -> String {
    question
        .trim_end_matches(|c: char| c.is_whitespace() || c.is_ascii_punctuation() || c == '…')
        .to_lowercase()
}
fn questions(book: &Book) -> Vec<Question<'_>> {
    let mut out: Vec<Question> = vec![];
    for plan in book.pages.iter().filter(|p| p.plan()) {
        for beat in &plan.parts {
            let Some((role, text, learner)) = beat.clue() else {
                continue;
            };
            let place = book.order.iter().position(|o| o.id == beat.destination());
            let clue = Clue {
                plan,
                beat,
                role,
                place,
            };
            let text = text.trim();
            match out
                .iter_mut()
                .find(|q| q.learner == learner && same(q.text) == same(text))
            {
                Some(q) => q.clues.push(clue),
                None => out.push(Question {
                    text,
                    learner,
                    clues: vec![clue],
                }),
            }
        }
    }
    out
}
impl Clue<'_> {
    /// Where on its card a route shows this. A clue that selects passages needs
    /// one of them to appear.
    fn line(&self, book: &Book, route: &[String]) -> Option<usize> {
        let wanted = self.beat.passages();
        if wanted.is_empty() {
            return Some(0);
        }
        let page = book.page(&book.order[self.place?].page).ok()?;
        let mut stage = true;
        page.parts.iter().position(|b| {
            let shown = active(&b.guard, route);
            if b.kind() == "screen" {
                stage = shown;
            }
            stage && shown && wanted.contains(&b.id)
        })
    }
    /// The selected words, so that a person can judge what the beat claims.
    fn quote(&self, book: &Book) -> Vec<String> {
        self.place
            .and_then(|n| book.page(&book.order[n].page).ok())
            .map(|p| {
                p.parts
                    .iter()
                    .filter(|b| self.beat.passages().contains(&b.id))
                    .flat_map(|b| {
                        // A panel's body is its art brief.
                        let own = if matches!(b.kind(), "panel" | "image") {
                            b.caption()
                        } else {
                            &b.body
                        };
                        std::iter::once(own).chain(b.balloons().iter().map(|l| l.body.as_str()))
                    })
                    .filter(|x| !x.trim().is_empty())
                    .map(String::from)
                    .collect()
            })
            .unwrap_or_default()
    }
}
impl<'a> Question<'a> {
    /// The clues one route gives, in the order they come.
    fn along(&self, book: &Book, walk: &Walk) -> Vec<(usize, &Clue<'a>)> {
        let mut list: Vec<_> = self
            .clues
            .iter()
            .filter(|c| active(&c.beat.guard, &walk.route))
            .filter_map(|c| {
                let at = walk.shown.iter().position(|n| Some(*n) == c.place)?;
                Some((at, c.line(book, &walk.route)?, c))
            })
            .collect();
        list.sort_by_key(|(at, line, c)| (*at, *line, c.role));
        list.into_iter().map(|(at, _, c)| (at, c)).collect()
    }
    /// Only a discovery tells it, and a player can miss one.
    fn found(&self, book: &Book) -> bool {
        self.clues.iter().any(|c| {
            c.role == Role::Answers
                && c.place
                    .is_some_and(|n| book.order[n].mode == Mode::Unordered)
        })
    }
}
/// Cards between two points on a route, leaving out section headings.
fn between(book: &Book, walk: &Walk, from: usize, to: usize) -> usize {
    walk.shown[from..to]
        .iter()
        .skip(1)
        .filter(|n| {
            let o = &book.order[**n];
            !reveals(book, o) && book.page(&o.page).is_ok_and(|p| !book.folder(p))
        })
        .count()
}
fn who(book: &Book, id: &str) -> String {
    if id.is_empty() {
        "audience".into()
    } else {
        book.page(id).map_or(id, |p| p.title.as_str()).into()
    }
}
fn at(book: &Book, n: usize) -> Value {
    let o = &book.order[n];
    json!({"placement":o.id,"title":book.page(&o.page).map_or(String::new(), |p| book.name(p))})
}
/// Problems by wording and place, with how many routes have them and one that does.
type Problems<'a> = BTreeMap<(String, Option<usize>), (usize, &'a [String])>;
/// Each question, where it opens and closes, and the routes that break it.
fn question_report(book: &Book, routes: &Routes) -> Vec<Value> {
    questions(book)
        .iter()
        .map(|q| {
            let mut gap: Option<usize> = None;
            let mut wrong: Problems = BTreeMap::new();
            for walk in &routes.walks {
                let mut raised = None;
                let mut told = None;
                let mut note = |text: &str, place: Option<usize>| {
                    wrong
                        .entry((text.into(), place))
                        .or_insert((0, &walk.route))
                        .0 += 1;
                };
                for (pos, c) in q.along(book, walk) {
                    match c.role {
                        Role::Raises => {
                            raised = raised.or(Some(pos));
                        }
                        Role::Hints => {}
                        Role::Answers => {
                            if told.is_none()
                                && let Some(from) = raised
                            {
                                let n = between(book, walk, from, pos);
                                gap = Some(gap.map_or(n, |g| g.min(n)));
                            }
                            told = told.or(Some(pos));
                        }
                        Role::Needs if told.is_none() => note(
                            if q.found(book) {
                                "Needed here, and only a discovery tells it."
                            } else {
                                "Needed here before it is told."
                            },
                            c.place,
                        ),
                        Role::Needs => {}
                    }
                }
                if raised.is_some() && told.is_none() {
                    note(
                        if q.found(book) {
                            "Only a discovery answers it."
                        } else {
                            "Raised and never answered."
                        },
                        None,
                    );
                }
            }
            let list = |role: Role| -> Vec<Value> {
                q.clues
                    .iter()
                    .filter(|c| c.role == role)
                    .map(|c| {
                        let mut v = c.place.map_or(json!({}), |n| at(book, n));
                        v["plan"] = json!(c.plan.id);
                        v["beat"] = json!(c.beat.id);
                        if role == Role::Answers {
                            v["words"] = json!(c.quote(book));
                        }
                        v
                    })
                    .collect()
            };
            let total = routes.walks.len();
            let problems: Vec<_> = wrong
                .into_iter()
                .map(|((problem, place), (n, route))| {
                    let mut v = place.map_or(json!({}), |n| at(book, n));
                    v["problem"] = json!(problem);
                    v["routes"] = json!(format!("{n} of {total}"));
                    if n < total {
                        v["example"] = json!(route);
                    }
                    v
                })
                .collect();
            json!({"question":q.text,"who":who(book, q.learner),"raised":list(Role::Raises),"hints":list(Role::Hints),
                "answered":list(Role::Answers),"needed":list(Role::Needs),"cards_open":gap,"problems":problems})
        })
        .collect()
}
/// What is known on arriving at a placement, over the routes that reach it.
fn known(book: &Book, n: usize, walks: &[Walk], including: bool) -> Vec<Value> {
    // A discovery can be opened once its level has been reached.
    let target = if book.order[n].mode == Mode::Unordered {
        let parent = &book.order[n].parent;
        book.order.iter().position(|o| &o.id == parent)
    } else {
        Some(n)
    };
    let mut out = vec![];
    for q in questions(book) {
        let mut states = BTreeSet::new();
        let mut without: Option<&[String]> = None;
        let mut latest: BTreeMap<Role, usize> = BTreeMap::new();
        for walk in walks {
            let Some(here) = walk.shown.iter().position(|x| Some(*x) == target) else {
                continue;
            };
            let mut state = "unknown";
            for (pos, c) in q.along(book, walk) {
                if pos > here || (pos == here && !including) {
                    break;
                }
                match c.role {
                    Role::Raises if state == "unknown" => state = "open",
                    Role::Answers => state = "answered",
                    _ => {}
                }
                if let Some(place) = c.place {
                    latest.insert(c.role, place);
                }
            }
            if state != "answered" {
                without = without.or(Some(&walk.route));
            }
            states.insert(state);
        }
        let needed = q
            .clues
            .iter()
            .any(|c| c.role == Role::Needs && c.place == Some(n));
        if states.is_empty() || (states.len() == 1 && states.contains("unknown") && !needed) {
            continue;
        }
        let mixed = states.len() > 1;
        let state = states.into_iter().collect::<Vec<_>>().join(" or ");
        let mut v = json!({"question":q.text,"who":who(book, q.learner),"state":state});
        for (role, name) in [
            (Role::Raises, "raised"),
            (Role::Hints, "last_hint"),
            (Role::Answers, "answered"),
        ] {
            if let Some(n) = latest.get(&role) {
                v[name] = at(book, *n);
            }
        }
        if needed {
            v["needed_here"] = json!(true);
        }
        if mixed && let Some(route) = without {
            v["not_answered_on"] = json!(route);
        }
        out.push(v);
    }
    out
}
/// What the audience and the characters know before this scene.
pub fn before(book: &Book, n: usize) -> Vec<Value> {
    if book.order[n].mode == Mode::Unplaced || questions(book).is_empty() {
        return vec![];
    }
    known(book, n, &routes(book).walks, false)
}
/// The questions the plan leaves open for the audience after a stop.
pub fn open_after(book: &Book, stop: &str, route: &[String]) -> Vec<Value> {
    let Some(n) = book.order.iter().position(|o| o.id == stop) else {
        return vec![];
    };
    let shown = book.visible(route);
    let walk = Walk {
        route: book.resolve(route),
        shown: (0..book.order.len())
            .filter(|i| shown.iter().any(|o| o.id == book.order[*i].id))
            .collect(),
        words: 0,
    };
    known(book, n, &[walk], true)
        .into_iter()
        .filter(|q| q["who"] == "audience" && q["state"] == "open")
        .map(|q| q["question"].clone())
        .collect()
}

/* The whole report */

fn unreached(book: &Book, routes: &Routes) -> (Vec<Value>, Vec<Value>) {
    let total = routes.walks.len();
    let mut shown = vec![0; book.order.len()];
    for n in routes.walks.iter().flat_map(|w| &w.shown) {
        shown[*n] += 1;
    }
    let (mut never, mut rarely) = (vec![], vec![]);
    let mut covered = HashSet::new();
    let mut checked = HashSet::new();
    for (n, o) in book.order.iter().enumerate() {
        if o.mode != Mode::Ordered {
            continue;
        }
        let mut v = at(book, n);
        v["only_if"] = json!(book.conditions(o).join(" "));
        let share = format!("{} of {total}", shown[n]);
        // A hidden section accounts for everything inside it.
        let inside = covered.contains(o.parent.as_str());
        if shown[n] == 0 || shown[n] * RARE < total {
            covered.insert(o.id.as_str());
            if !inside {
                v["routes"] = json!(share);
                if shown[n] == 0 && routes.every {
                    &mut never
                } else {
                    &mut rarely
                }
                .push(v);
            }
            continue;
        }
        let Ok(page) = book.page(&o.page) else {
            continue;
        };
        if !checked.insert(&page.id) {
            continue;
        }
        for (i, b) in page.parts.iter().enumerate() {
            if matches!(b.kind(), "note" | "screen") || !written(b) {
                continue;
            }
            let seen = (0..book.order.len())
                .any(|m| book.order[m].page == o.page && routes.seen.contains_key(&(m, i)));
            if !seen {
                let mut v = at(book, n);
                v["part"] = json!(b.id);
                v["text"] = json!(b.summary(|id| book.page(id).map_or("", |x| x.title.as_str())));
                v["only_if"] = json!(b.guard);
                // A sample can miss writing that some route reaches.
                if routes.every {
                    never.push(v);
                } else {
                    v["routes"] = json!(format!("0 of {total}"));
                    rarely.push(v);
                }
            }
        }
    }
    (never, rarely)
}
fn integration(book: &Book, routes: &Routes) -> Vec<String> {
    let mut issues = vec![];
    let levels: Vec<_> = book
        .order
        .iter()
        .filter_map(|o| {
            let key = book.game(o).key;
            (book.page(&o.page).ok()?.kind == "Mission" && !key.is_empty()).then_some((o, key))
        })
        .collect();
    let has = |id: &str| levels.iter().any(|(_, k)| k == id);
    for p in &book.pages {
        if p.kind == "Experience" && p.parts.iter().any(|b| b.game.is_some()) {
            for b in p.parts.iter().filter(|b| b.kind() == "screen") {
                if !b.game.as_ref().is_some_and(|g| {
                    !g.stage.is_empty()
                        && (matches!(g.stage.as_str(), "opening" | "ending") || has(&g.level))
                }) {
                    issues.push(format!("{} · {} needs a stage or level", p.title, b.body));
                }
            }
        }
        if p.kind == "Mission" && !levels.is_empty() {
            for b in p
                .parts
                .iter()
                .filter(|b| matches!(b.kind(), "objective" | "optional"))
            {
                if b.game.as_ref().is_none_or(|g| g.key.is_empty()) {
                    issues.push(format!(
                        "{} · {} needs an objective key",
                        book.name(p),
                        b.body
                    ))
                }
            }
        }
    }
    for o in &book.order {
        let Ok(p) = book.page(&o.page) else { continue };
        let game = book.game(o);
        let after = game.after.as_str();
        if !after.is_empty() && !has(after) {
            issues.push(format!(
                "{} · unknown preceding level {after}",
                book.name(p)
            ))
        }
        if o.mode != Mode::Unordered {
            continue;
        }
        let guard = book.conditions(o).join(" ");
        let scope = book.within(&o.parent).unwrap_or_default();
        let from = levels
            .iter()
            .position(|(_, k)| *k == after)
            .map_or(0, |i| i + 1);
        let banter = o.game.as_ref().is_some_and(|g| g.banter);
        if !levels.is_empty()
            && !levels
                .iter()
                .skip(from)
                .any(|(place, _)| scope.contains(place.id.as_str()))
        {
            issues.push(format!(
                "{} · no level in scope after the required milestone",
                book.name(p)
            ))
        }
        let possible = routes.walks.iter().any(|w| {
            if !active(&guard, &w.route) {
                return false;
            }
            if !banter {
                return true;
            }
            p.parts
                .iter()
                .any(|b| !b.speaker().is_empty() && active(&b.guard, &w.route) && written(b))
        });
        if !possible {
            issues.push(format!(
                "{} · no eligible {} on the routes checked",
                book.name(p),
                if banter { "speakers" } else { "placement" }
            ));
        }
    }
    issues
}
fn people(book: &Book) -> Vec<Value> {
    let mut story = cards(book);
    let ordered = story.len();
    story.extend(book.order.iter().filter(|o| o.mode == Mode::Unordered));
    let mut out: Vec<_> = book
        .library
        .iter()
        .filter(|p| p.kind == "Character")
        .filter_map(|person| {
            let (mut lines, mut words) = (0, 0);
            let mut spots = vec![];
            for (i, o) in story.iter().enumerate() {
                let Ok(page) = book.page(&o.page) else {
                    continue;
                };
                let before = lines;
                for b in &page.parts {
                    if b.speaker() == person.id {
                        lines += 1;
                        words += count(&b.body);
                    }
                    for l in b.balloons().iter().filter(|l| l.speaker == person.id) {
                        lines += 1;
                        words += count(&l.body);
                    }
                }
                if lines > before {
                    spots.push(i);
                }
            }
            let (first, last) = (*spots.first()?, *spots.last()?);
            let title = |i: usize| book.page(&story[i].page).map_or(String::new(), |p| book.name(p));
            let optional=spots.iter().filter(|i|**i>=ordered).count();
            let away = spots[..spots.len()-optional]
                .windows(2)
                .map(|w| (passed(book, &story, w[0], w[1]), w[0], w[1]))
                .max_by_key(|x| x.0)
                .filter(|x| x.0 > 0);
            Some((
                words,
                json!({"id":person.id,"name":person.title,"lines":lines,"words":words,"cards":spots.len(),"optional":optional,"first":title(first),"last":title(last),
                    "longest_silence":away.map(|(n, a, b)| json!({"cards":n,"after":title(a),"until":title(b)}))}),
            ))
        })
        .collect();
    out.sort_by_key(|(words, _)| std::cmp::Reverse(*words));
    out.into_iter().map(|(_, v)| v).collect()
}
/// Threads that share no beat with another plan and neither cause nor follow from one,
/// and beats that nothing led to and that lead to nothing.
fn connections(book: &Book) -> (Vec<Value>, Vec<Value>) {
    let plans: Vec<_> = book
        .pages
        .iter()
        .filter(|p| p.plan() && p.kind != "Experience")
        .collect();
    let caused: HashSet<&String> = plans
        .iter()
        .flat_map(|p| p.parts.iter().flat_map(|b| b.because()))
        .collect();
    let threads: Vec<_> = plans.iter().filter(|p| p.threaded()).collect();
    let meets = |p: &Page| {
        let own = book.beats(p);
        let here = |id: &String| own.iter().any(|(_, b)| b.id == *id);
        let shared = own
            .iter()
            .any(|(home, b)| home.id != p.id || !b.threads().is_empty());
        let follows = own
            .iter()
            .any(|(_, b)| b.because().iter().any(|c| !here(c)));
        shared
            || follows
            || plans
                .iter()
                .flat_map(|x| &x.parts)
                .any(|b| !here(&b.id) && b.because().iter().any(here))
    };
    let separate = threads
        .iter()
        .filter(|p| threads.len() > 1 && !p.parts.is_empty() && !meets(p))
        .map(|p| json!({"plan":p.id,"title":p.title,"beat":p.parts[0].id}))
        .collect();
    let loose = threads
        .iter()
        .flat_map(|p| p.parts.iter().map(move |b| (p, b)))
        .filter(|(_, b)| b.because().is_empty() && !caused.contains(&b.id))
        .map(|(p, b)| json!({"plan":p.id,"title":p.title,"beat":b.id,"text":b.body}))
        .collect();
    (separate, loose)
}
fn page_broken_annotations(
    page: &Page,
    placement: &str,
    title: String,
    library: bool,
    out: &mut Vec<Value>,
) {
    for b in page
        .parts
        .iter()
        .filter(|b| b.kind() == "annotation" && !b.anchor().trim().is_empty())
    {
        let matched = if b.passage().is_empty() {
            page.parts
                .iter()
                .any(|p| p.kind() != "annotation" && p.says(b.anchor()))
        } else {
            page.parts
                .iter()
                .find(|p| p.id == b.passage())
                .is_some_and(|p| p.says(b.anchor()))
        };
        if !matched {
            out.push(json!({
                "placement": placement,
                "page": page.id,
                "title": title,
                "part": b.id,
                "passage": b.passage(),
                "anchor": b.anchor(),
                "library": library,
            }));
        }
    }
}
/// Reader-visible annotations whose quoted anchor no longer appears in the target passage,
/// across both placed cards and curated world library entries.
fn broken_annotations(book: &Book) -> Vec<Value> {
    let mut out = vec![];
    for o in book.order.iter().filter(|o| o.mode != Mode::Unplaced) {
        if let Ok(page) = book.page(&o.page) {
            page_broken_annotations(page, &o.id, book.name(page), false, &mut out);
        }
    }
    for entry in book.library.iter().filter(|e| !e.removed) {
        page_broken_annotations(entry, "", entry.title.clone(), true, &mut out);
    }
    out
}
/// A factual report on the whole edition.
pub fn check(book: &Book) -> Value {
    let routes = routes(book);
    let (never, rarely) = unreached(book, &routes);
    let empty: Vec<_> = book
        .order
        .iter()
        .enumerate()
        .filter(|(_, o)| {
            book.page(&o.page).is_ok_and(|p| {
                !book.folder(p)
                    && p.fields.values().all(|v| v.is_empty())
                    && p.audio.is_empty()
                    && (p.subject.is_empty()
                        || book
                            .library
                            .iter()
                            .find(|e| e.id == p.subject && !e.removed)
                            .is_none_or(|e| !e.parts.iter().any(written)))
                    && !p.parts.iter().any(|b| {
                        !matches!(b.kind(), "heading" | "note" | "screen")
                            && (matches!(b.kind(), "slot" | "outcome") || written(b))
                    })
            })
        })
        .map(|(n, _)| at(book, n))
        .collect();
    let plans: Vec<_> = book
        .pages
        .iter()
        .filter(|p| p.plan() && p.kind != "Experience")
        .collect();
    let beats = || {
        plans
            .iter()
            .flat_map(|p| p.parts.iter().map(move |b| (p, b)))
    };
    let unwritten: Vec<_> = beats()
        .filter(|(p, b)| p.kind != "Event" && b.destination().is_empty())
        .map(|(p, b)| json!({"plan":p.id,"title":p.title,"beat":b.id,"text":b.body}))
        .collect();
    let (separate, loose) = connections(book);
    let length = |w: &Walk| {
        let n = w
            .shown
            .iter()
            .filter(|n| {
                book.page(&book.order[**n].page)
                    .is_ok_and(|p| !book.folder(p) && !book.is_gameplay(p))
            })
            .count();
        json!({"words":w.words,"cards":n,"route":w.route})
    };
    let shortest = routes.walks.iter().min_by_key(|w| w.words).map(length);
    let longest = routes.walks.iter().max_by_key(|w| w.words).map(length);
    json!({"routes":{"played":routes.walks.len(),"every":routes.every,"shortest":shortest,"longest":longest},
        "choices":loose_choices(book),"never_reached":never,"rarely_reached":rarely,"empty":empty,
        "beats_without_a_scene":unwritten,
        "separate_threads":separate,"loose_beats":loose,
        "broken_annotations":broken_annotations(book),
        "integration":integration(book,&routes),"questions":question_report(book, &routes),"characters":people(book)})
}
/// The route with the most writing, for a reading that names none.
pub fn longest(book: &Book) -> Vec<String> {
    routes(book)
        .walks
        .into_iter()
        .max_by_key(|w| w.words)
        .map(|w| w.route)
        .unwrap_or_default()
}
pub fn check_stops(book: &Book, route: &[String], stops: &[String]) -> Result<Vec<String>> {
    let shown = book.visible(route);
    let has_text = |o: &Place| {
        book.page(&o.page).is_ok_and(|p| {
            crate::composition::audience(book, p, route).is_ok_and(|v| !v.is_empty())
        })
    };
    if stops.is_empty() {
        // Stop at the end of each innermost section.
        let mut out: Vec<(String, String)> = vec![];
        for o in shown.iter().filter(|o| has_text(o)) {
            match out.last_mut() {
                Some(last) if last.0 == o.parent && !o.parent.is_empty() => last.1 = o.id.clone(),
                _ => out.push((o.parent.clone(), o.id.clone())),
            }
        }
        ensure!(!out.is_empty(), "There is nothing to read on this route");
        if out.len() < 3 {
            // Too few sections to show how a reader's view develops.
            return Ok(shown
                .iter()
                .filter(|o| has_text(o))
                .map(|o| o.id.clone())
                .collect());
        }
        return Ok(out.into_iter().map(|x| x.1).collect());
    }
    let mut last = None;
    for id in stops {
        let at = shown.iter().position(|o| &o.id == id);
        ensure!(at.is_some(), "{id} is not in story order on this route");
        ensure!(at > last, "Give the stops in story order");
        last = at;
    }
    Ok(stops.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn story(cards: Value, plans: Value) -> Book {
        let mut book = Book::default();
        for (i, c) in cards.as_array().unwrap().iter().enumerate() {
            let id = format!("c{i}");
            let page: Page = serde_json::from_value(
                json!({"id":id,"kind":"Scene","title":id,"parts":c["parts"]}),
            )
            .unwrap();
            book.pages.push(page);
            book.order.push(
                serde_json::from_value(
                    json!({"id":id,"page":id,"guard":s(c, "guard"),"mode":c.get("mode").unwrap_or(&json!("ordered")),"parent":s(c, "parent")}),
                )
                .unwrap(),
            );
        }
        for p in plans.as_array().unwrap() {
            book.pages.push(serde_json::from_value(p.clone()).unwrap());
        }
        book
    }
    fn say(text: &str, guard: &str) -> Value {
        json!({"id":text.replace(' ', "-"),"kind":"action","body":text,"guard":guard})
    }
    fn option(cue: &str) -> Value {
        json!({"id":cue,"kind":"option","body":cue,"cue":cue})
    }
    #[test]
    fn choices_can_change_gameplay_alone() {
        let b = story(
            json!([{"parts":[option("door=open"),option("door=shut")]}]),
            json!([{"kind":"Experience","parts":[{"kind":"screen","game":{"consumes":["door=open","door=shut"],"inputs":["pilot=safe"]}}]}]),
        );
        assert!(loose_choices(&b).is_empty());
        assert!(b.check_route(&["pilot=safe".into()]).is_ok());
        assert_eq!(
            follow(&b, &json!({"choice":"door"})).unwrap()["answers"][0]["gameplay"][0],
            "door=open"
        );
    }
    #[test]
    fn reveals_do_not_lengthen_a_silence() {
        let line = json!({"id":"l","kind":"line","speaker":"mara","body":"Hello."});
        let mut b = story(
            json!([{"parts":[line]},{"parts":[say("one", "")]},{"parts":[say("two", "")]},{"parts":[line]}]),
            json!([]),
        );
        b.library.push(
            serde_json::from_value(json!({"id":"mara","kind":"Character","title":"Mara"})).unwrap(),
        );
        assert_eq!(people(&b)[0]["longest_silence"]["cards"], 2);
        b.pages[1].kind = "Dossier".into();
        assert_eq!(people(&b)[0]["longest_silence"]["cards"], 1);
    }
    #[test]
    fn every_route_is_played() {
        let book = story(
            json!([
                {"parts":[option("a=1"), option("a=2")]},
                {"parts":[json!({"id":"g","kind":"optional","body":"g","cue":"g=yes"})],"guard":"a=1"},
                {"parts":[say("one two", "g=yes"), say("lost", "a=3")]},
                {"parts":[say("early", "")],"guard":"late=1"},
                {"parts":[option("late=1"), option("late=2")]},
            ]),
            json!([]),
        );
        let r = check(&book);
        assert_eq!(r["routes"]["played"], 6);
        assert_eq!(r["routes"]["every"], true);
        assert_eq!(r["routes"]["longest"]["route"][1], "g=yes");
        let never: Vec<_> = r["never_reached"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| (s(x, "placement"), s(x, "part")))
            .collect();
        assert_eq!(never, [("c2", "lost"), ("c3", "")]);
        // late=1 opens a card, although one that comes too soon.
        assert!(r["choices"].as_array().unwrap().is_empty());
    }
    #[test]
    fn long_stories_are_sampled_the_same_way_each_time() {
        let cards: Vec<_> = (0..12)
            .map(|i| json!({"parts":[option(&format!("k{i}=1")), option(&format!("k{i}=2"))]}))
            .collect();
        let book = story(json!(cards), json!([]));
        let r = check(&book);
        assert_eq!(r["routes"]["every"], false);
        assert_eq!(r["never_reached"], json!([]));
        assert_eq!(r, check(&book));
        // One ending needs a particular answer to all fourteen.
        let mut cards: Vec<_> = (0..14)
            .map(|i| json!({"parts":[option(&format!("k{i}=1")), option(&format!("k{i}=2"))]}))
            .collect();
        let all: Vec<_> = (0..14).map(|i| format!("k{i}=1")).collect();
        cards.push(json!({"parts":[say("the end", "")],"guard":all.join(" ")}));
        let r = check(&story(json!(cards), json!([])));
        assert_eq!(r["never_reached"], json!([]));
        assert_eq!(r["rarely_reached"][0]["routes"], "0 of 1000");
    }
    #[test]
    fn a_goal_left_undone_can_matter() {
        let goal = json!({"id":"g","kind":"optional","body":"Save the medic","cue":"medic=saved"});
        let rule =
            json!({"id":"r","kind":"outcome","body":"","cue":"end=sad","guard":"!medic=saved"});
        let book = story(
            json!([{"parts":[goal]}, {"parts":[rule]}, {"parts":[say("a funeral", "end=sad")]}]),
            json!([]),
        );
        let r = check(&book);
        assert_eq!(r["choices"], json!([]));
        assert_eq!(r["empty"], json!([]));
        let path = follow(&book, &json!({"choice":"medic"})).unwrap();
        assert_eq!(path["answers"][1]["sets"], "!medic=saved");
        assert_eq!(path["answers"][1]["changes"][0]["part"], "a-funeral");
    }
    #[test]
    fn a_hidden_answer_does_not_count() {
        let beat = |role: &str, question: &str, at: &str, passages: Value| json!({"id":role,"kind":"beat","role":role,"question":question,"destination":at,"passages":passages});
        let book = story(
            json!([
                {"parts":[option("d=1"), option("d=2")]},
                {"parts":[say("a bell", "")]},
                {"parts":[say("rain", ""), say("it was her", "d=1")]},
            ]),
            json!([{"id":"t","kind":"Thread","title":"Bell","parts":[
                beat("raises", "Who rang?", "c1", json!([])),
                beat("answers", "who rang ", "c2", json!(["it-was-her"]))]}]),
        );
        let r = check(&book);
        assert_eq!(r["questions"].as_array().unwrap().len(), 1);
        let q = &r["questions"][0];
        assert_eq!(q["problems"][0]["problem"], "Raised and never answered.");
        assert_eq!(q["problems"][0]["example"], json!(["d=2"]));
        assert_eq!(q["answered"][0]["words"], json!(["it was her"]));
    }
    #[test]
    fn threads_and_beats_that_touch_nothing_are_listed() {
        let beat = |id: &str, more: Value| {
            let mut b = json!({"id":id,"kind":"beat","body":id,"destination":"c0"});
            b.as_object_mut()
                .unwrap()
                .extend(more.as_object().unwrap().clone());
            b
        };
        let thread =
            |id: &str, parts: Value| json!({"id":id,"kind":"Thread","title":id,"parts":parts});
        let book = story(
            json!([{"parts":[say("rain", "")]}]),
            json!([
                thread(
                    "a",
                    json!([
                        beat("a1", json!({"threads":["b"]})),
                        beat("a2", json!({"because":["a1"]}))
                    ])
                ),
                thread("b", json!([])),
                thread("c", json!([beat("c1", json!({"because":["a2"]}))])),
                thread(
                    "d",
                    json!([
                        beat("d1", json!({})),
                        beat("d2", json!({"because":["d1"]})),
                        beat("d3", json!({}))
                    ])
                ),
            ]),
        );
        let ids = |v: &Value, k: &str| -> Vec<String> {
            let list = v.as_array().unwrap().iter();
            list.map(|x| s(x, k).to_string()).collect()
        };
        let r = check(&book);
        assert_eq!(ids(&r["separate_threads"], "plan"), ["d"]);
        assert_eq!(ids(&r["loose_beats"], "beat"), ["d3"]);
        assert!(book.validate(&[]).is_ok());
        let shared = book.beats(book.page("b").unwrap());
        assert_eq!(shared[0].1.id, "a1");
        // a1 and d1 open the threads that hold them.
        let missing: Vec<_> = book.uncaused().iter().map(|x| x.1.id.clone()).collect();
        assert_eq!(missing, ["d3"]);

        let mut round = book.clone();
        let a1 = json!({"id":"a1","kind":"beat","body":"","because":["c1"]});
        round.pages[1].parts[0] = serde_json::from_value(a1).unwrap();
        let said = round.validate(&[]).unwrap_err().to_string();
        assert!(said.contains("in a circle: a1, c1, a2"), "{said}");

        // Removing a thread leaves the beat another one shares.
        let mut without = book.clone();
        let gone = without.pages.remove(1);
        assert_eq!(without.rehome(gone.parts, 9), ["b"]);
        let again = book.page("a").unwrap().parts.clone();
        assert!(without.rehome(vec![again[0].clone()], 9).is_empty());
        let (changed, lost) = without.unlink(&[], 9);
        assert_eq!((changed, lost.len()), (vec!["c".to_string()], 1));
        assert!(without.validate(&[]).is_ok());
        assert_eq!(without.page("b").unwrap().parts[0].id, "a1");
    }
    #[test]
    fn answers_that_change_nothing_are_listed() {
        let result = json!({"id":"r","kind":"outcome","body":"r","cue":"end=good","guard":"a=1"});
        let book = story(
            json!([
                {"parts":[option("a=1"), option("a=2"), option("a=3")]},
                {"parts":[option("b=1"), option("b=2")]},
                {"parts":[result, say("not one", "!a=1"), say("good", "end=good")]},
            ]),
            json!([]),
        );
        let found = loose_choices(&book);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0]["problem"], "These lead to the same writing.");
        assert_eq!(found[0]["answers"].as_array().unwrap().len(), 2);
        assert_eq!(found[1]["problem"], "Nothing later depends on this.");
        let path = follow(&book, &json!({"choice":"a"})).unwrap();
        let first = &path["answers"][0]["changes"][0];
        assert_eq!(first["part"], "good");
        assert_eq!(first["through"], json!(["end=good"]));
        assert_eq!(first["cards_later"], 2);
        assert!(follow(&book, &json!({"choice":"zz"})).is_err());
    }
    #[test]
    fn knowledge_follows_the_route() {
        let beat = |id: &str, role: &str, at: &str| json!({"id":id,"kind":"beat","role":role,"question":"Who rang?","destination":at});
        let book = story(
            json!([
                {"parts":[option("a=1"), option("a=2")]},
                {"parts":[say("a bell", "")]},
                {"parts":[say("it was her", "")],"guard":"a=1"},
                {"parts":[say("they act on it", "")]},
            ]),
            json!([{"id":"t","kind":"Thread","title":"Bell","parts":[beat("x", "raises", "c1"), beat("y", "answers", "c2"), beat("z", "needs", "c3")]}]),
        );
        let q = &check(&book)["questions"][0];
        assert_eq!(q["cards_open"], 0);
        let wrong = q["problems"].as_array().unwrap();
        assert_eq!(wrong.len(), 2);
        assert!(wrong.iter().all(|x| x["routes"] == "1 of 2"));
        let k = before(&book, 3);
        assert_eq!(k[0]["state"], "answered or open");
        assert_eq!(k[0]["not_answered_on"], json!(["a=2"]));
        assert_eq!(k[0]["needed_here"], true);
        assert!(before(&book, 1).is_empty());
        assert_eq!(open_after(&book, "c1", &[]), [json!("Who rang?")]);
        assert!(open_after(&book, "c3", &["a=1".into()]).is_empty());
    }
    #[test]
    fn gameplay_cards_are_hidden_from_audience_but_track_choices() {
        let mut book = Book {
            library: vec![
                serde_json::from_value(
                    json!({"id":"raider","kind":"Enemy","title":"Raider"}),
                )
                .unwrap(),
            ],
            pages: vec![
                serde_json::from_value(json!({"id":"lvl","kind":"Sequence","title":"Dock"})).unwrap(),
                serde_json::from_value(json!({
                    "id":"gp","kind":"Gameplay","title":"Dock mechanics",
                    "parts":[
                        {"id":"c1","kind":"requirement","cue":"Combat","body":"First fight"},
                        {"id":"u1","kind":"unit","target":"raider","count":2,"role":"Initial"},
                        {"id":"e1","kind":"requirement","cue":"Effect","guard":"ally=yes","body":"Boss leaves"}
                    ]
                })).unwrap(),
                serde_json::from_value(json!({
                    "id":"s1","kind":"Scene","title":"Arrival",
                    "parts":[option("ally=yes"), option("ally=no"), say("two words", "")]
                })).unwrap(),
                serde_json::from_value(json!({
                    "id":"s2","kind":"Scene","title":"After",
                    "parts":[say("one two three", "")]
                })).unwrap(),
            ],
            order: serde_json::from_value(json!([
                {"id":"lvl","page":"lvl"},
                {"id":"gp","page":"gp","parent":"lvl"},
                {"id":"s1","page":"s1","parent":"lvl"},
                {"id":"s2","page":"s2","parent":"lvl"}
            ]))
            .unwrap(),
            ..Book::default()
        };
        assert!(book.validate(&[]).is_ok());
        // Neighbors skip Gameplay cards; gameplay_for finds the enclosing folder's Gameplay card.
        assert_eq!(
            book.gameplay_for("s1")
                .iter()
                .map(|o| o.id.as_str())
                .collect::<Vec<_>>(),
            ["gp"]
        );
        assert!(book.neighbors(2, false).is_empty());
        assert_eq!(
            book.neighbors(2, true)
                .iter()
                .map(|o| o.id.as_str())
                .collect::<Vec<_>>(),
            ["s2"]
        );
        // Audience reading excludes Gameplay completely.
        let read = crate::composition::reading(&book, &json!({})).unwrap();
        assert_eq!(
            read.iter().map(|x| s(x, "placement")).collect::<Vec<_>>(),
            ["s1", "s2"]
        );
        // check_story excludes Gameplay words & cards from audience length, yet recognizes ally=yes.
        let r = check(&book);
        assert_eq!(r["routes"]["shortest"]["cards"], 2);
        assert_eq!(r["routes"]["shortest"]["words"], 7);
        assert_eq!(r["choices"], json!([]));
        assert_eq!(r["empty"], json!([]));
        let path = follow(&book, &json!({"choice":"ally"})).unwrap();
        assert_eq!(
            path["answers"][0]["changes"][0]["text"],
            "Effect: Boss leaves"
        );
        // Audience Experience slots cannot include Gameplay cards.
        book.pages.push(
            serde_json::from_value(json!({
                "id":"exp","kind":"Experience","title":"Play",
                "parts":[{"id":"sc","kind":"screen"},{"id":"sl","kind":"slot","destination":"gp"}]
            }))
            .unwrap(),
        );
        assert!(book.validate(&[]).is_err());
    }
    #[test]
    fn broken_annotation_anchors_are_reported() {
        let mut book = Book::default();
        let page: Page = serde_json::from_value(json!({
            "id": "ch1",
            "kind": "Prose",
            "title": "Chapter 1",
            "parts": [
                {"id": "p1", "kind": "paragraph", "body": "The ice remembers every fracture."},
                {"id": "a1", "kind": "annotation", "passage": "p1", "anchor": "every fracture", "category": "commentary", "display": "margin", "body": "Literally true."},
                {"id": "a2", "kind": "annotation", "passage": "p1", "anchor": "deleted words", "category": "correction", "display": "popout", "body": "No longer matches."}
            ]
        }))
        .unwrap();
        book.pages.push(page);
        book.order.push(
            serde_json::from_value(json!({"id": "ch1", "page": "ch1", "parent": "", "guard": ""}))
                .unwrap(),
        );
        let r = check(&book);
        let broken = r["broken_annotations"].as_array().unwrap();
        assert_eq!(broken.len(), 1);
        assert_eq!(broken[0]["part"], "a2");
        assert_eq!(broken[0]["anchor"], "deleted words");
        // Reader view preserves annotations.
        let shown = crate::composition::audience(&book, &book.pages[0], &[]).unwrap();
        assert!(
            shown
                .iter()
                .any(|x| x["kind"] == "annotation" && x["id"] == "a1")
        );

        // Library entries also report broken annotation anchors, and a Lore card
        // pointing via subject to a populated library entry is not flagged empty.
        book.library.push(
            serde_json::from_value(json!({
                "id": "accord",
                "kind": "Faction",
                "title": "Flipper Accord",
                "parts": [
                    {"id": "lp1", "kind": "paragraph", "body": "Pressed-ice compact."},
                    {"id": "la1", "kind": "annotation", "passage": "lp1", "anchor": "missing phrase", "body": "Needs repair."}
                ]
            }))
            .unwrap(),
        );
        book.pages.push(
            serde_json::from_value(json!({
                "id": "enc-accord",
                "kind": "Lore",
                "title": "Flipper Accord",
                "subject": "accord",
                "parts": []
            }))
            .unwrap(),
        );
        book.order.push(
            serde_json::from_value(
                json!({"id": "enc-accord", "page": "enc-accord", "parent": "", "guard": ""}),
            )
            .unwrap(),
        );
        let r2 = check(&book);
        let broken2 = r2["broken_annotations"].as_array().unwrap();
        assert_eq!(broken2.len(), 2);
        assert!(
            broken2
                .iter()
                .any(|x| x["page"] == "accord" && x["library"] == true)
        );
        assert!(r2["empty"].as_array().unwrap().is_empty());
    }
}
