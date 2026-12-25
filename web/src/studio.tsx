import { useMemo, useState, type ReactNode } from "react";
import { create } from "zustand";
import {
  Ban,
  Ellipsis,
  Eye,
  GitBranch,
  Plus,
  UserRoundPlus,
} from "lucide-react";
import {
  GUIDE,
  block,
  children,
  afterTree,
  keepDiscoveries,
  newId,
  insert,
  joinWays,
  move,
  ordered,
  api,
  page,
  planKinds,
  placement,
  setters,
  splitLinks,
  termOf,
  tokens,
  ways,
  type Block,
  type Book,
  type Finding,
  type Page,
  type Place,
  type Way,
} from "./model";
import { isFolder, locked, stageOf } from "./folders";
import { catalogNow, store, useStudio, line } from "./store";
import { cardName, Icon, Item, Pick, pop, shut } from "./ui";
import { focusOn } from "./Text";

export type View =
  | "Storyboard"
  | "Manuscript"
  | "Cast"
  | "World"
  | "Threads"
  | "Check"
  | "Guides"
  | "Overview"
  | "Read"
  | "Compare";
export type Draft = {
  page: string;
  place?: string;
  part?: string;
  through?: string;
  quote?: string;
  region?: number[];
};
type Ui = {
  view: View;
  place: string;
  // The card or section that Pages shows, and the card being named on the board.
  open: string;
  naming: string;
  cast: string;
  world: string;
  guide: string;
  beat: string;
  plan: string;
  read: string;
  comment: string;
  draft?: Draft;
  filter: "" | "open" | "ready" | "done";
  drawer: boolean;
  // Runs of reveals stay folded until one of their cards is listed here.
  reveals: string[];
  // An empty field that was asked for, such as a caption. Others stay out of sight.
  filling: string;
  longForm: boolean;
  back: View;
};
export const useUi = create<Ui>()(() => ({
  view: "Storyboard",
  place: "",
  open: "",
  naming: "",
  cast: "",
  world: "",
  guide: "",
  beat: "",
  plan: "",
  read: "",
  comment: "",
  filter: "",
  drawer: false,
  reveals: [],
  filling: "",
  longForm: false,
  back: "Storyboard",
}));
export const getUi = useUi.getState;
export function setUi(change: Partial<Ui>) {
  useUi.setState(change);
  const ui = getUi();
  const e = useStudio.getState().state?.key;
  if (e && ui.view !== "Compare")
    localStorage.setItem(
      "where/" + e,
      JSON.stringify({
        view: ui.view === "Read" ? ui.back : ui.view,
        place: ui.place,
        open: ui.open,
        cast: ui.cast,
        world: ui.world,
        guide: ui.guide,
      }),
    );
}
export function restore(edition: string) {
  let was = {};
  try {
    was = JSON.parse(localStorage.getItem("where/" + edition) || "{}");
  } catch {
    // An unreadable position only means starting at the storyboard.
  }
  scrolls.clear();
  const at = useStudio.getState().state?.selection;
  setUi({
    // Without a manuscript there is only knowledge to show.
    view: at?.product ? "Storyboard" : "World",
    place: "",
    open: "",
    naming: "",
    cast: "",
    world: "",
    guide: "",
    beat: "",
    plan: "",
    read: "",
    comment: "",
    draft: undefined,
    filter: "",
    drawer: false,
    reveals: [],
    filling: "",
    ...was,
    // A world opens on its own page, with its manuscripts.
    ...(at && !at.product && at.world !== "general"
      ? { view: "Overview" as const }
      : {}),
  });
}
const scrolls = new Map<View, number>();
const main = () => document.querySelector("main");
export function go(view: View, change: Partial<Ui> = {}) {
  const ui = getUi();
  if (main()) scrolls.set(ui.view, main()!.scrollTop);
  const back = ui.view === "Read" || ui.view === "Compare" ? ui.back : ui.view;
  setUi({
    view,
    back,
    drawer: false,
    draft: undefined,
    filling: "",
    ...change,
  });
  requestAnimationFrame(() => {
    if (main()) main()!.scrollTop = scrolls.get(view) || 0;
  });
}
const isAct = (o: Place) => isFolder(store.book, store.page(o.page));
// Pages shows one card, or a section with the cards directly inside it.
export function opened(b: Book, open: string, place: string) {
  const at =
    b.order.find((o) => o.id === open) ||
    b.order.find((o) => o.id === place) ||
    scenes(b)[0]?.place ||
    b.order[0];
  const section = !!at && isAct(at);
  return {
    at,
    section,
    inside: section
      ? b.order.filter((o) => ordered(o) && o.parent === at.id)
      : at
        ? [at]
        : [],
  };
}
const inView = (place: string) =>
  opened(store.book, getUi().open, "").inside.some((o) => o.id === place);
// Open a card or section in Pages. With stay, a section that already shows the
// card stays open.
export function jump(place: string, part = "", comment = "", stay = false) {
  const { open } = getUi();
  const keep = stay && !!open && inView(place);
  go("Manuscript", {
    place,
    comment,
    naming: "",
    open: keep ? open : place,
  });
  if (!keep) scrolls.set("Manuscript", 0);
  if (!keep && !part) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const root = main(),
        scene = document.getElementById("scene-" + place);
      const el =
        (part && scene?.querySelector(`[data-part="${part}"]`)) || scene;
      if (!root || !el) return;
      const top =
        el.getBoundingClientRect().top - root.getBoundingClientRect().top;
      root.scrollBy(0, top - (part ? root.clientHeight / 3 : 0));
    }),
  );
}
export function openEntry(entry: string) {
  const p = store.page(entry);
  if (!p) return;
  const shelf = shelfOf(p);
  if (shelf === "Cast") go("Cast", { cast: entry });
  else if (shelf === "Guides") go("Guides", { guide: entry });
  else go("World", { world: entry });
}

// Return to where the writer was, unless another card was picked meanwhile.
export function openPages() {
  const { place, open } = getUi();
  if (!place || place === open || inView(place)) go("Manuscript");
  else jump(place);
}

/* Knowledge: who and what a manuscript can draw on */
export type Shelf = "Cast" | "World" | "Guides";
export const isShelf = (v: View): v is Shelf =>
  ["Cast", "World", "Guides"].includes(v);
export const shelfOf = (p: Page): Shelf =>
  p.kind === "Character" ? "Cast" : p.kind === GUIDE ? "Guides" : "World";
export type Level = "manuscript" | "world" | "general";
// Entries can also arrive because something here refers to them.
export function levelOf(p: Page): Level | "linked" {
  const e = useStudio.getState().state!.selection;
  if (p.scopes.includes("*")) return "general";
  if (e.product && p.scopes.includes("product=" + e.product))
    return "manuscript";
  if (p.scopes.includes("world=" + e.world)) return "world";
  return "linked";
}
// The levels that apply here, from the nearest out.
export function levels(): Level[] {
  const e = useStudio.getState().state!.selection;
  return [
    ...(e.product ? (["manuscript"] as const) : []),
    ...(e.world === "general" ? [] : (["world"] as const)),
    "general",
  ];
}
export function levelName(level: Level) {
  const e = useStudio.getState().state!.selection;
  return {
    manuscript: e.title || "",
    world: "All of " + e.world_title,
    general: "Everywhere",
  }[level];
}
export const tierOf = (p: Page) =>
  catalogNow().importance.find((t) => t.id === p.profile?.importance);
// Characters without a tier come after those with one.
const byTier = (a: Page, c: Page) => {
  const [x, y] = [tierOf(a), tierOf(c)];
  if (!x || !y) return Number(!x) - Number(!y);
  return x.rank - y.rank || x.name.localeCompare(y.name);
};
const near = ["manuscript", "world", "general", "linked"];
export const onShelf = (b: Book, shelf: Shelf, level?: Level | "linked") =>
  b.library
    .filter(
      (p) =>
        !p.removed && shelfOf(p) === shelf && (!level || levelOf(p) === level),
    )
    .sort(
      (a, c) =>
        near.indexOf(levelOf(a)) - near.indexOf(levelOf(c)) ||
        (shelf === "World" ? a.kind.localeCompare(c.kind) : 0) ||
        (shelf === "Cast" ? byTier(a, c) : 0) ||
        a.title.localeCompare(c.title),
    );
// Cast belongs to the manuscript and the rest to its world, unless someone
// adds to another level.
export function levelFor(kind: string): Level {
  const e = useStudio.getState().state!.selection;
  if (e.world === "general") return "general";
  return kind === "Character" && e.product ? "manuscript" : "world";
}
export function scopeAt(level: Level): string {
  const e = useStudio.getState().state!.selection;
  return level === "general"
    ? "*"
    : level === "manuscript"
      ? "product=" + e.product
      : "world=" + e.world;
}
export function openFinding(f: Finding) {
  const b = store.book;
  if (b.library.some((p) => p.id === f.page)) {
    openEntry(f.page);
    return setUi({ comment: f.id });
  }
  const p = b.pages.find((x) => x.id === f.page);
  if (p?.kind === "Experience")
    return go("Storyboard", { plan: p.id, comment: f.id });
  if (p && isPlan(p))
    return go("Threads", { beat: f.part || "", comment: f.id });
  const at =
    b.order.find((o) => o.id === f.placement) ||
    b.order.find((o) => o.page === f.page);
  if (at) jump(at.id, f.part, f.id, true);
  else setUi({ comment: f.id });
}
export const isPlan = (p: Page) => planKinds.includes(p.kind);
export const live = (f: Finding) => f.status === "open" || f.status === "ready";

/* People */
const tones = [
  "#9a4a3c",
  "#2f6690",
  "#7b4c93",
  "#96601a",
  "#a23d6b",
  "#4a5a9c",
  "#4d7a2a",
];
export function toneMap(library: Page[]) {
  const map: Record<string, string> = {};
  let used: string[] = [];
  for (const p of library
    .filter((x) => x.kind === "Character")
    .sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (used.length === tones.length) used = [];
    let n = [...p.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    while (used.includes(tones[n % tones.length])) n++;
    used.push((map[p.id] = tones[n % tones.length]));
  }
  return map;
}
export const useTones = (library: Page[]) =>
  useMemo(() => toneMap(library), [library]);
export function Face({ p, tone }: { p?: Page; tone?: string }) {
  if (!p) return null;
  return (
    <i
      className="av"
      style={{ background: tone || "#756e7c" }}
      data-tip={p.title}
      aria-label={p.title}
      role="img"
    >
      {p.title.slice(0, 1).toUpperCase()}
    </i>
  );
}
export const people = (b: Book) =>
  b.library
    .filter((p) => p.kind === "Character" && !p.removed)
    .sort((a, c) => a.title.localeCompare(c.title));
// Agents and writers separate other names with commas or semicolons.
export const findPerson = (name: string, list = people(store.book)) => {
  const want = name.trim().toLowerCase();
  return (
    list.find((p) => p.title.toLowerCase() === want) ||
    list.find((p) =>
      p.profile?.aliases
        ?.split(/[,;\n]/)
        .some((a) => a.trim().toLowerCase() === want),
    )
  );
};
export function newEntry(kind: string, title: string, level = levelFor(kind)) {
  const p = page(kind, title);
  p.scopes = [scopeAt(level)];
  p.parts = [block("paragraph")];
  return p;
}
export function pickPerson(
  at: Element | { x: number; y: number },
  current: string,
  choose: (id: string, created?: Page) => void,
  extra?: ReactNode,
) {
  const all = people(store.book);
  const tone = toneMap(store.book.library);
  pop(
    at,
    "Choose a character",
    <>
      <Pick
        label="Find or add a character"
        items={all}
        text={(p) => p.title}
        row={(p) => ({
          mark: <Face p={p} tone={tone[p.id]} />,
          on: p.id === current,
        })}
        choose={(p) => choose(p.id)}
        extra={(q) =>
          q && !all.some((p) => p.title.toLowerCase() === q.toLowerCase()) ? (
            <>
              <hr />
              <Item
                icon={UserRoundPlus}
                run={() => {
                  const p = newEntry("Character", q);
                  choose(p.id, p);
                }}
              >
                Add {q} to the cast
              </Item>
            </>
          ) : null
        }
      />
      {extra}
    </>,
  );
}

/* Scenes */
// What a card is known by: its folder and stage, then its own title. In a plain
// folder the kind tells an untitled card apart. The server says the same.
export function nameOf(p: Page, b = store.book) {
  const place = b.order.find((o) => o.page === p.id);
  const stage = stageOf(b, place);
  const title = p.title.trim();
  if (isFolder(b, p) || (!stage && title)) return title;
  let at = b.order.find((o) => o.id === place?.parent);
  let section = "";
  while (at && !section) {
    const { page, parent } = at;
    section = b.pages.find((x) => x.id === page)?.title.trim() ?? "";
    at = b.order.find((o) => o.id === parent);
  }
  const about = b.library.find((x) => x.id === p.subject)?.title;
  const words = stage
    ? [section, stage.display, stage.many && (title || about)]
    : [section, cardName(p.kind)];
  return words.filter(Boolean).join(": ");
}
// The same name where the folder is already in view: the stage or the card's own title.
export function shortName(p: Page, b = store.book) {
  const place = b.order.find((o) => o.page === p.id);
  const stage = stageOf(b, place);
  const title = p.title.trim();
  if (isFolder(b, p) || (!stage && title)) return title;
  if (!stage) return cardName(p.kind);
  const about = b.library.find((x) => x.id === p.subject)?.title;
  return (stage.many && (title || about)) || stage.display;
}
export function scenes(b: Book, all = false) {
  return b.order.flatMap((place) => {
    const card = b.pages.find((p) => p.id === place.page);
    return (all || ordered(place)) && card && !isFolder(b, card)
      ? [{ place, card }]
      : [];
  });
}
export function speakers(p: Page) {
  if (p.loaded === false && p.stats) return p.stats.speakers ?? [];
  return [
    ...new Set(
      p.parts.flatMap((b) => [b.speaker, ...b.balloons.map((l) => l.speaker)]),
    ),
  ].filter(Boolean);
}
export function spoken(p: Page, who: string) {
  if (p.loaded === false && p.stats) return p.stats.spoken?.[who] ?? 0;
  return p.parts.reduce(
    (n, b) =>
      n +
      (b.speaker === who ? 1 : 0) +
      b.balloons.filter((l) => l.speaker === who).length,
    0,
  );
}
export function uses(p: Page, entry: string) {
  if (p.loaded === false && p.stats) {
    return (
      p.subject === entry ||
      p.links.some((l) => l.target === entry) ||
      (p.stats.refs ?? []).includes(entry)
    );
  }
  return (
    p.subject === entry ||
    p.links.some((l) => l.target === entry) ||
    p.parts.some(
      (b) =>
        b.speaker === entry ||
        b.target === entry ||
        b.refs.includes(entry) ||
        b.balloons.some((l) => l.speaker === entry),
    )
  );
}
export function pickScene(
  at: Element,
  label: string,
  choose: (o: Place, p: Page) => void,
  current = "",
  allow: (p: Page) => boolean = () => true,
  extra?: ReactNode,
) {
  pop(
    at,
    label,
    <>
      <Pick
        label={label}
        items={scenes(store.book).filter((x) => allow(x.card))}
        text={(x) => nameOf(x.card)}
        row={(x) => ({
          mark: <Icon kind={x.card.kind} />,
          on: x.place.id === current,
        })}
        choose={(x) => choose(x.place, x.card)}
      />
      {extra}
    </>,
  );
}
export const layoutOf = (kind: string) =>
  catalogNow().formats.find((f) => f.kind === kind)?.layout ?? kind;
// The labels of the text fields a kind of page or folder has.
export const fieldsOf = (kind: string) =>
  store.book.types.find((t) => t.name === kind)?.fields ??
  catalogNow().formats.find((f) => f.kind === kind)?.fields ??
  [];
// Cards that add an entry to the audience's journal.
export const isReveal = (p?: Page) =>
  !!p && ["Dossier", "Lore"].includes(layoutOf(p.kind));
// Author-only mechanical plans, hidden from readers and exports.
export const isGameplay = (p?: Page) => !!p && layoutOf(p.kind) === "Gameplay";
// Neighbouring reveals become one group, so they do not bury the scenes.
export function groupReveals(b: Book, list: Place[]): (Place | Place[])[] {
  const out: Place[][] = [];
  const folds = (o: Place) =>
    ordered(o) && isReveal(b.pages.find((p) => p.id === o.page));
  for (const o of list) {
    const last = out.at(-1)?.[0];
    if (
      last &&
      last.parent === o.parent &&
      last.stage === o.stage &&
      folds(last) &&
      folds(o)
    )
      out.at(-1)!.push(o);
    else out.push([o]);
  }
  return out.map((g) => (g.length > 1 ? g : g[0]));
}
export function describeReveals(b: Book, group: Place[]) {
  const n = group.length;
  const people = group.filter(
    (o) => layoutOf(b.pages.find((p) => p.id === o.page)!.kind) === "Dossier",
  ).length;
  return (
    (stageOf(b, group[0])?.display ?? "Reveals") +
    " · " +
    n +
    (people === n ? " characters" : people ? " entries" : " lore entries")
  );
}
export const unfolded = (group: Place[], open: string[]) =>
  group.some((o) => open.includes(o.id));
export function foldReveals(group: Place[]) {
  const { reveals } = getUi();
  const ids = group.map((o) => o.id);
  setUi({
    reveals: unfolded(group, reveals)
      ? reveals.filter((id) => !ids.includes(id))
      : [...reveals, ...ids],
  });
}
export const showReveal = (place: string) =>
  setUi({ reveals: [...getUi().reveals, place] });
export function fill(field: string) {
  setUi({ filling: field });
  focusOn(field);
}
// An empty field shows once it is asked for.
export const useFilled = (field: string, value: string) =>
  useUi((u) => u.filling === field) || !!value;
// Reveals get a column only when a beat happens in one.
export function threadScenes(b: Book) {
  const used = new Set(
    b.pages.flatMap((p) =>
      p.loaded === false && p.beats_at
        ? p.beats_at
        : p.parts.map((x) => x.kind === "beat" && x.destination),
    ),
  );
  return scenes(b).filter(
    (s) => (!isReveal(s.card) && !isGameplay(s.card)) || used.has(s.place.id),
  );
}
export const sectionWord = (o: { parent: string }) =>
  o.parent ? "section" : "act";
export function cardKinds(current?: Page) {
  return catalogNow()
    .formats.filter(
      (f) =>
        !["Sequence", "Dossier", "Lore"].includes(f.kind) &&
        (!current ||
          ((current.loaded === false && current.stats?.part_kinds
            ? current.stats.part_kinds.every((k) => f.parts.includes(k))
            : current.parts.every((b) => f.parts.includes(b.kind))) &&
            Object.keys(current.fields ?? {}).every((k) =>
              f.fields.includes(k),
            ))),
    )
    .map((f) => f.kind);
}
export const optionCue = () => {
  const n = newId("choice");
  return n + "=" + n.split("-")[1];
};
export function starter(kind: string): Block[] {
  const who = likelySpeaker();
  const panel = (span: number) => ({ ...block("panel"), span, height: 2 });
  const key = newId("choice");
  const option = (n: number) => ({
    ...block("option", n === 1 ? "First choice" : "Second choice"),
    cue: key + "=" + n,
  });
  const ending = (k: string) => ({ ...block(k), guard: "result=" + k });
  switch (layoutOf(kind)) {
    case "Scene":
      return [block("heading"), block("action")];
    case "Dialogue":
      return [who ? line(who) : block("action")];
    case "Interlude":
      return [block("heading"), block("image"), block("paragraph")];
    case "Mission briefing":
      return [
        block("heading"),
        block("briefing"),
        block("objective"),
        block("instruction"),
      ];
    case "Comic":
      return [4, 2, 2, 4].map(panel);
    case "Mission":
      return [
        block("briefing"),
        block("objective"),
        block("instruction"),
        ending("success"),
        ending("failure"),
      ];
    case "Gameplay":
      return [block("requirement"), { ...block("unit"), count: 1 }];
    case "Choice":
      return [option(1), option(2)];
    case "Tutorial":
      return [block("instruction")];
    case "Interface":
      return [block("interface")];
    case "Illustration":
      return [block("image")];
    case "Sequence":
      return [];
    default:
      return [block("paragraph")];
  }
}
// Place a card after another, or last inside an act.
export function addCard(
  kind: string,
  where: {
    after?: string;
    parent?: string;
    stage?: string;
    mode?: Place["mode"];
    game?: Place["game"];
  },
  change: Partial<Page> = {},
) {
  const b = store.book;
  const at = b.order.find((o) => o.id === where.after);
  const parent = at ? at.parent : where.parent || "";
  const typed = b.types.some((t) => t.name === kind);
  const folder = typed || kind === "Sequence";
  // What fills a stage is named after it. The ending keeps it apart from a card
  // that someone else may be adding to the same stage.
  const slot = where.stage && !folder && parent + " " + where.stage;
  const p = {
    ...page(
      kind,
      typed
        ? "New " + kind.toLowerCase()
        : folder
          ? "New " + sectionWord({ parent })
          : "",
      folder ? "act" : cardName(kind),
    ),
    ...(slot && { id: newId(slot) }),
    parts: folder ? [] : starter(kind),
    scopes: [],
    ...change,
  };
  const o = {
    ...placement(p.id, parent),
    stage: where.stage,
    mode: where.mode ?? at?.mode ?? "ordered",
    game:
      where.game ??
      (at?.mode === "unordered"
        ? { anywhere: !at.parent, banter: at.game?.banter }
        : undefined),
  };
  const before = at ? afterTree(b.order, at.id) : undefined;
  const added = store.edit(
    "Added " + (p.title || cardName(kind).toLowerCase()),
    {
      pages: [p],
      order: ordered(o)
        ? insert(b.order, [o], parent, before)
        : [...b.order, o],
    },
  );
  if (!added) return where.after || parent;
  setUi({ place: o.id });
  if (isReveal(p)) showReveal(o.id);
  if (!folder && !locked(store.book, p)) rename(o.id);
  return o.id;
}
export function rename(place: string) {
  if (getUi().view === "Storyboard") setUi({ naming: place });
  focusOn("title-" + place, "all");
}
export function KindMenu({
  choose,
  current,
  act,
}: {
  choose: (kind: string) => void;
  current?: Page;
  act?: boolean;
}) {
  const [defining, define] = useState(false);
  const [filter, search] = useState("");
  const [all, showAll] = useState(false);
  // Kinds made for other manuscripts wait behind a click or a search.
  const used = new Set(store.book.pages.map((p) => p.kind));
  const elsewhere = (k: string) => {
    const f = catalogNow().formats.find((x) => x.kind === k);
    return !!f && f.kind !== f.layout && !used.has(k);
  };
  // A card in a stage can only become what the stage takes.
  const stage =
    current &&
    stageOf(
      store.book,
      store.book.order.find((o) => o.page === current.id),
    );
  const matching = cardKinds(current)
    .filter((k) => !stage || stage.kinds.includes(k))
    .filter((k) => cardName(k).toLowerCase().includes(filter.toLowerCase()));
  const listed = matching.filter((k) => all || filter || !elsewhere(k));
  if (defining) return <DefineKind choose={choose} />;
  const row = (k: string) => (
    <Item
      key={k}
      tip={catalogNow().formats.find((f) => f.kind === k)?.description}
      mark={<Icon kind={k} />}
      run={() => choose(k)}
    >
      {cardName(k)}
    </Item>
  );
  return (
    <>
      <input
        className="kind-search"
        type="search"
        aria-label="Filter page kinds"
        placeholder="Filter page kinds"
        value={filter}
        onChange={(e) => search(e.target.value)}
      />
      {listed.map(row)}
      {listed.length < matching.length && (
        <Item stay icon={Ellipsis} run={() => showAll(true)}>
          Kinds from other manuscripts ({matching.length - listed.length})
        </Item>
      )}
      {!current && (
        <>
          <hr />
          <Item stay icon={Plus} run={() => define(true)}>
            Define page kind…
          </Item>
        </>
      )}
      {act && (
        <>
          <hr />
          {row("Sequence")}
          {store.book.types.map((t) => row(t.name))}
        </>
      )}
    </>
  );
}
function DefineKind({ choose }: { choose: (kind: string) => void }) {
  const [error, fail] = useState("");
  const [pending, saving] = useState(false);
  return (
    <form
      className="kind-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const name = String(data.get("name")).trim();
        const fields = String(data.get("fields"))
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        saving(true);
        try {
          await api("define_page_kind", {
            name,
            layout: data.get("layout"),
            fields,
          });
          await store.catalog();
          shut();
          choose(name);
        } catch (err) {
          fail(String(err));
          saving(false);
        }
      }}
    >
      <strong>New page kind</strong>
      <label>
        Name
        <input name="name" required />
      </label>
      <label>
        Layout
        <select name="layout" defaultValue="Generic">
          {catalogNow()
            .formats.filter((f) => f.kind === f.layout && f.kind !== "Sequence")
            .map((f) => (
              <option key={f.kind}>{f.kind}</option>
            ))}
        </select>
      </label>
      <label>
        Extra text fields
        <input name="fields" placeholder="Separate labels with commas" />
      </label>
      <small>Available to all manuscripts. Fields appear in the reader.</small>
      {error && <span role="alert">{error}</span>}
      <button disabled={pending}>Create kind and add page</button>
    </form>
  );
}
export function shift(place: string, by: number) {
  const { order } = store.book;
  const o = order.find((x) => x.id === place)!;
  const peers = order.filter(
    (x) => ordered(x) && x.parent === o.parent && x.stage === o.stage,
  );
  const i = peers.indexOf(o);
  // The stages have their own order. A card moves among those in its stage.
  if (o.stage && !peers[i + by]) return;
  if (by < 0) {
    if (i > 0)
      return store.edit("Moved " + name(o), {
        order: move(order, place, o.parent, peers[i - 1].id),
      });
  } else if (i < peers.length - 1)
    return store.edit("Moved " + name(o), {
      order: move(order, place, o.parent, peers[i + 2]?.id),
    });
  // Step out of this act into its neighbour.
  const acts = order.filter((x) => !x.parent && isAct(x));
  const next = acts[acts.findIndex((x) => x.id === o.parent) + by];
  if (!o.parent || !next) return;
  const first = order.find((x) => ordered(x) && x.parent === next.id);
  store.edit("Moved " + name(o), {
    order: move(order, place, next.id, by > 0 ? first?.id : undefined),
  });
}
export const name = (o: Place) => {
  const p = store.page(o.page);
  return p ? nameOf(p) : "Untitled";
};
export function remove(place: string, keepScenes = false) {
  const { order } = store.book;
  const o = order.find((x) => x.id === place)!;
  const tree = children(order, place);
  const i = order.indexOf(o);
  const next = keepDiscoveries(
    keepScenes
      ? order
          .filter((x) => x !== o)
          .map((x) => (x.parent === place ? { ...x, parent: o.parent } : x))
      : order.filter((x) => !tree.includes(x)),
  );
  const label = "Removed " + name(o);
  if (getUi().place === place)
    setUi({ place: next[Math.min(i, next.length - 1)]?.id || "" });
  store.edit(label, { order: next });
}
export function setGuard(place: string, guard: string) {
  store.edit("Changed when a page appears", {
    order: store.book.order.map((o) => (o.id === place ? { ...o, guard } : o)),
  });
}
export function splitScene(place: string, part: string) {
  const b = store.book;
  const o = b.order.find((x) => x.id === place)!;
  const p = store.page(o.page)!;
  const n = p.parts.findIndex((x) => x.id === part);
  if (n < 1) return;
  const moved = p.parts.slice(n);
  const next = {
    ...page(p.kind, nameOf(p) + ", continued"),
    scopes: [],
    parts: moved,
    subject: p.subject || "",
  };
  const cont = {
    ...placement(next.id, o.parent),
    game: o.mode === "unordered" ? o.game : undefined,
    mode: o.mode,
    guard: o.guard,
  };
  const links = splitLinks(b.pages, place, cont.id, moved);
  const before = afterTree(b.order, place);
  const split = store.edit("Split " + nameOf(p), {
    pages: [{ ...p, parts: p.parts.slice(0, n) }, next, ...links],
    order: insert(b.order, [cont], o.parent, before),
  });
  if (split) jump(cont.id, "", "", true);
}

/* Passages */
export function addPart(
  p: string,
  after: string,
  b: Block,
  label = "Added a line",
  change?: Partial<Block>,
) {
  store.patch(
    p,
    (x) => {
      const parts = x.parts.map((y) =>
        y.id === after && change ? { ...y, ...change } : y,
      );
      const i = after
        ? parts.findIndex((y) => y.id === after)
        : parts.length - 1;
      parts.splice(i + 1, 0, b);
      return { ...x, parts };
    },
    label,
  );
  focusOn(b.id, change ? 0 : "end");
}
export function dropPart(p: string, part: string, focus = false) {
  const parts = store.page(p)!.parts;
  const i = parts.findIndex((b) => b.id === part);
  store.patch(
    p,
    (x) => ({ ...x, parts: x.parts.filter((b) => b.id !== part) }),
    "Deleted a passage",
  );
  if (focus) focusOn((parts[i - 1] || parts[i + 1])?.id || "");
}
export function shiftPart(p: string, part: string, by: number) {
  store.patch(
    p,
    (x) => {
      const i = x.parts.findIndex((b) => b.id === part);
      const parts = x.parts.slice();
      if (!parts[i + by]) return x;
      const [b] = parts.splice(i, 1);
      parts.splice(i + by, 0, b);
      return { ...x, parts };
    },
    "Moved a passage",
  );
}
// The person who answers is usually the last one who spoke before this speaker.
export function nextSpeaker(parts: Block[], i: number) {
  const said = parts
    .slice(0, i + 1)
    .reverse()
    .filter((b) => b.speaker);
  return (
    said.find((b) => b.speaker !== said[0].speaker)?.speaker ||
    said[0]?.speaker ||
    likelySpeaker()
  );
}
// Someone who already belongs to this manuscript. Otherwise ask.
function likelySpeaker() {
  const b = store.book;
  const said = scenes(b)
    .reverse()
    .flatMap((s) => speakers(s.card));
  const cast = people(b);
  return (
    said.find((id) => cast.some((p) => p.id === id)) ||
    cast.find((p) => levelOf(p) === "manuscript")?.id ||
    ""
  );
}

/* Conditions, in the words of the choices that set them. */
export function outcomes(b: Book) {
  const groups = new Map<
    string,
    { title: string; items: Map<string, string> }
  >();
  const titles: Record<string, string> = {
    optional: "Optional goals",
    outcome: "Results",
  };
  const add = (term: string, title: string, label: string) => {
    const key = term.split("=")[0];
    if (!groups.has(key)) groups.set(key, { title, items: new Map() });
    const g = groups.get(key)!;
    if (!g.items.has(term)) g.items.set(term, label);
  };
  for (const g of b.outcomes ?? []) {
    for (const item of g.items) add(item.term, g.title, item.label);
  }
  for (const p of b.pages)
    for (const x of p.parts) {
      if (setters.includes(x.kind) && x.cue)
        add(
          x.cue,
          titles[x.kind] ? titles[x.kind] + ": " + p.title : p.title,
          x.body,
        );
      if (x.kind === "success" || x.kind === "failure") {
        add("result=success", "A mission ends", "Succeeded");
        add("result=failure", "A mission ends", "Failed");
      }
    }
  const guards = [
    ...b.order.map((o) => o.guard),
    ...b.pages.flatMap((p) => p.parts.map((x) => x.guard)),
  ];
  for (const w of guards.flatMap(tokens).flatMap(ways))
    add(termOf(w), "Set by the game: " + w.key, w.value);
  return groups;
}
export function when(b: Book, guard: string) {
  const known = outcomes(b);
  const say = (w: Way) => {
    const t = termOf(w);
    const g = known.get(w.key);
    if (t === "result=success")
      return w.not ? "the mission does not succeed" : "the mission succeeds";
    if (t === "result=failure")
      return w.not ? "the mission does not fail" : "the mission fails";
    const is = w.not ? " is not " : " is ";
    if (g?.title.startsWith("Set by the game")) return w.key + is + w.value;
    const verb = g?.title.startsWith("Optional goals")
      ? "finished"
      : g?.title.startsWith("Results")
        ? "the result"
        : "chosen";
    return "“" + (g?.items.get(t) || w.value) + "”" + is + verb;
  };
  return tokens(guard)
    .map((t) => ways(t).map(say).join(" or "))
    .join(", and ");
}
// What a condition asks of one choice: any of some answers, or none of them.
// Terms that mix choices are kept as they are.
function asked(guard: string, key: string) {
  const list = tokens(guard).map(ways);
  const about = list.filter((t) => t.every((w) => w.key === key));
  const not =
    about.length > 0 && about.every((t) => t.length === 1 && t[0].not);
  if (!not && (about.length > 1 || about.some((t) => t.some((w) => w.not))))
    return;
  return { not, values: about.flat().map(termOf) };
}
function ask(guard: string, key: string, values: string[], not: boolean) {
  const rest = tokens(guard).filter((t) => ways(t).some((w) => w.key !== key));
  const made = values.map((v) => ({ ...ways(v)[0], not }));
  return [
    ...rest,
    ...(not
      ? made.map((w) => joinWays([w]))
      : made.length
        ? [joinWays(made)]
        : []),
  ].join(" ");
}
// Follow one more answer to the same choice, keeping the ones already followed.
export function alsoAfter(guard: string, cue: string) {
  const key = cue.split("=")[0];
  const now = asked(guard, key);
  const kept = now && !now.not ? now.values.filter((v) => v !== cue) : [];
  return ask(guard, key, [...kept, cue], false);
}
export function Conditions({
  guard,
  set,
  subject,
}: {
  guard: () => string;
  set: (g: string) => void;
  subject: string;
}) {
  const { state } = useStudio();
  const groups = [...outcomes(state!.book)];
  const now = guard();
  const mixed = tokens(now).filter(
    (t) => new Set(ways(t).map((w) => w.key)).size > 1,
  );
  return (
    <>
      <h4>
        {subject === "result"
          ? "This is the result if"
          : `Show this ${subject} only if`}
      </h4>
      <div className="list">
        {!groups.length && (
          <p className="none">
            No choices yet. Add a player choice and its options appear here.
          </p>
        )}
        {groups.map(([key, g]) => {
          const { not, values } = asked(now, key) || { not: false, values: [] };
          return (
            <section key={key}>
              <h5>
                {g.title}
                {values.length > 1 && (not ? ", none of" : ", any of")}
              </h5>
              {[...g.items].map(([term, label]) => (
                <Item
                  key={term}
                  stay
                  icon={GitBranch}
                  on={values.includes(term)}
                  run={() =>
                    set(
                      ask(
                        now,
                        key,
                        values.includes(term)
                          ? values.filter((t) => t !== term)
                          : [...values, term],
                        not,
                      ),
                    )
                  }
                >
                  {label}
                </Item>
              ))}
              {values.length > 0 && (
                <Item
                  stay
                  icon={Ban}
                  on={not}
                  run={() => set(ask(now, key, values, !not))}
                >
                  Only if this did not happen
                </Item>
              )}
            </section>
          );
        })}
        {mixed.map((t) => (
          <section key={t}>
            <h5>Either of these</h5>
            <Item
              stay
              icon={GitBranch}
              on
              run={() =>
                set(
                  tokens(now)
                    .filter((x) => x !== t)
                    .join(" "),
                )
              }
            >
              {when(state!.book, t)}
            </Item>
          </section>
        ))}
      </div>
      <hr />
      <GameFact
        add={(key, value) => {
          const had = asked(now, key) || { not: false, values: [] };
          const term = key + "=" + value;
          set(ask(now, key, [...new Set([...had.values, term])], had.not));
        }}
      />
      {!!now && (
        <>
          <hr />
          <Item icon={Eye} run={() => set("")}>
            Always show
          </Item>
        </>
      )}
    </>
  );
}
// Something only the game knows, which no choice in the story sets.
function GameFact({ add }: { add: (key: string, value: string) => void }) {
  return (
    <details className="fact">
      <summary>Something the game reports…</summary>
      <form
        className="kind-form"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          add(String(data.get("fact")).trim(), String(data.get("is")).trim());
          e.currentTarget.reset();
        }}
      >
        <label>
          Name
          <input
            name="fact"
            required
            pattern="\s*[a-zA-Z0-9_.\-]+\s*"
            title="Letters, numbers, dots and dashes"
            placeholder="pilot"
          />
        </label>
        <label>
          Is
          <input
            name="is"
            required
            pattern="\s*[a-zA-Z0-9_.\-]+\s*"
            title="Letters, numbers, dots and dashes"
            placeholder="safe"
          />
        </label>
        <button>Add condition</button>
      </form>
    </details>
  );
}
export function LinkMenu({
  refs,
  set,
}: {
  refs: () => string[];
  set: (r: string[]) => void;
}) {
  const { state } = useStudio();
  const now = refs();
  return (
    <Pick
      label="Find a person, place or lore"
      stay
      items={state!.book.library
        .filter((p) => !p.removed || now.includes(p.id))
        .sort(
          (a, b) =>
            Number(now.includes(b.id)) - Number(now.includes(a.id)) ||
            a.title.localeCompare(b.title),
        )}
      text={(p) => p.title}
      row={(p) => ({ mark: <Icon kind={p.kind} />, on: now.includes(p.id) })}
      choose={(p) =>
        set(now.includes(p.id) ? now.filter((x) => x !== p.id) : [...now, p.id])
      }
    />
  );
}
