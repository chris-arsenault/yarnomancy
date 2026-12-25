import { request, config } from "./session";
export type Balloon = { speaker: string; body: string; x: number; y: number };
export type Binding = {
  key?: string;
  stage?: string;
  level?: string;
  trigger?: string;
  inputs?: string[];
  consumes?: string[];
};
export type Chronology = {
  era?: string;
  order?: number;
  end?: number;
};
export type Block = {
  game?: Binding;
  destination: string;
  passages: string[];
  event: string;
  span: number;
  height: number;
  balloons: Balloon[];
  id: string;
  kind: string;
  body: string;
  speaker: string;
  direction: string;
  alt: string;
  caption: string;
  treatment: string;
  passage: string;
  anchor: string;
  category: string;
  display: string;
  cue: string;
  guard: string;
  art: string;
  crop: number[];
  refs: string[];
  // A beat's part in a question.
  role: string;
  question: string;
  learner: string;
  // Other threads that share a beat, and the beats that led to it.
  threads: string[];
  because: string[];
  time?: Chronology | null;
  // How a panel is drawn.
  framing: string;
  angle: string;
  focus: string;
  // Mechanical unit fields on Gameplay cards.
  target: string;
  count: number;
};
export type PageStats = {
  parts: number;
  words?: number;
  lines?: number;
  panels?: number;
  options?: number;
  goals?: number;
  units?: number;
  rules?: number;
  branches?: boolean;
  speakers?: string[];
  spoken?: Record<string, number>;
  refs?: string[];
  guards?: string[];
  part_kinds?: string[];
  gameplay?: string[];
};
export type OutcomeGroup = {
  key: string;
  title: string;
  items: { term: string; label: string }[];
};
export type Purpose = { wants: string; obstacle: string; change: string };
export type Page = {
  id: string;
  version: number;
  title: string;
  kind: string;
  synopsis: string;
  notes: string;
  cover: string;
  parts: Block[];
  scopes: string[];
  links: { verb: string; target: string; detail?: string }[];
  fields?: Record<string, string>;
  audio?: string;
  purpose?: Purpose | null;
  time?: Chronology | null;
  subject?: string;
  removed?: boolean;
  profile?: {
    aliases?: string;
    role?: string;
    voice?: string;
    era?: string;
    // The ID of a tier in the catalog.
    importance?: string;
  } | null;
  // Client-only index metadata, stripped before sending to the server.
  loaded?: boolean;
  stats?: PageStats;
  beats_at?: string[];
  display?: string;
  author_only?: boolean;
};
export const ordered = (o: Place) => !o.mode || o.mode === "ordered";
export type Place = {
  game?: {
    key?: string;
    title?: string;
    location?: string;
    after?: string;
    site?: string;
    banter?: boolean;
    anywhere?: boolean;
  };
  mode?: "ordered" | "unordered" | "unplaced";
  id: string;
  page: string;
  parent: string;
  // Which stage of a typed folder this fills.
  stage?: string;
  guard: string;
};
export type Stage = {
  id: string;
  display: string;
  kinds: string[];
  many: boolean;
};
export type FolderType = { name: string; fields: string[]; stages: Stage[] };
export type Edition = {
  id: string;
  head: number;
  product: string;
  title: string;

  name: string;
  frozen: boolean;
  world: string;
  world_title: string;
  removed: boolean;
};
export type World = { id: string; title: string; removed: boolean };
export type Tier = {
  id: string;
  name: string;
  rank: number;
  description: string;
};
export type Catalog = {
  worlds: World[];
  editions: Edition[];
  formats: {
    kind: string;
    layout: string;
    fields: string[];
    description: string;
    parts: string[];
  }[];
  kinds: string[];
  kind_fields?: Record<string, string[]>;
  // Most important first.
  importance: Tier[];
  relations: { name: string; source: string | null; target: string | null }[];
};
export type Book = {
  types: FolderType[];
  order: Place[];
  pages: Page[];
  library: Page[];
  outcomes?: OutcomeGroup[];
};
export type TocEntry = {
  index: number;
  placement?: string;
  page_id?: string;
  kind?: string;
  screen?: string;
  sources?: string[];
  title: string;
  ends?: boolean;
};
export type ScreenWindow = {
  screens: Screen[];
  toc: TocEntry[];
  cursor: number;
  next?: number;
  total: number;
};
export type SearchHit = {
  id: string;
  library: boolean;
  kind: string;
  title: string;
  placement?: string;
  part_id?: string;
  speaker?: string;
  snippet: string;
};
export type Finding = {
  id: string;
  placement: string;
  page: string;
  part: string;
  through: string;
  quote: string;
  round: string;

  reference_version?: number;
  status: string;
  region: number[];
  replies: {
    id: number;
    author: string;
    body: string;
  }[];
};
export type Selection =
  | Edition
  | {
      world: string;
      world_title: string;
      product?: never;
      title?: never;
      name?: never;
      frozen?: never;
    };
export type State = {
  key: string;
  selection: Selection;
  book: Book;
  findings: Finding[];
};
export type Args = Record<string, unknown>;

// A readable ID, such as ibby-k7q2. The server names what agents write from its
// words. Here writing gets its ID before anyone has typed it, and the ending keeps
// apart things that two people add at once.
// getRandomValues also works over HTTP on a private LAN.
export const newId = (name: string) => {
  const stem = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");
  const end = Array.from(
    crypto.getRandomValues(new Uint8Array(4)),
    (n) => "abcdefghjkmnpqrstuvwxyz234567890"[n % 32],
  ).join("");
  return (stem ? stem + "-" : "") + end;
};
const emptyBlock: Block = {
  id: "",
  destination: "",
  passages: [],
  event: "",
  span: 0,
  height: 0,
  balloons: [],
  kind: "",
  body: "",
  speaker: "",
  direction: "",
  alt: "",
  caption: "",
  treatment: "",
  passage: "",
  anchor: "",
  category: "",
  display: "",
  cue: "",
  guard: "",
  art: "",
  crop: [],
  refs: [],
  role: "",
  question: "",
  learner: "",
  threads: [],
  because: [],
  framing: "",
  angle: "",
  focus: "",
  target: "",
  count: 0,
};
export const block = (kind: string, body = ""): Block => ({
  ...emptyBlock,
  id: newId(kind),
  kind,
  body,
});
const cleanTime = (t?: Chronology | null): Chronology | undefined => {
  if (!t) return undefined;
  const out: Chronology = {};
  if (t.era) out.era = t.era;
  if (t.order !== undefined) out.order = t.order;
  if (t.end !== undefined) out.end = t.end;
  return Object.keys(out).length ? out : undefined;
};
// Only the editing controls need defaults for fields absent from this variant.
export const fromWire = (p: Page): Page => ({
  ...p,
  loaded: true,
  parts: (p.parts || []).map((b) => ({ ...emptyBlock, ...b })),
});
export const fromHeader = (
  h: Partial<Page> & { id: string; kind: string },
): Page => ({
  id: h.id,
  version: h.version ?? 0,
  title: h.title ?? "",
  kind: h.kind,
  synopsis: h.synopsis ?? "",
  notes: h.notes ?? "",
  cover: h.cover ?? "",
  audio: h.audio ?? "",
  subject: h.subject ?? "",
  removed: h.removed ?? false,
  scopes: h.scopes ?? [],
  links: h.links ?? [],
  fields: h.fields,
  purpose: h.purpose,
  time: h.time,
  profile: h.profile,
  parts: [],
  loaded: false,
  stats: h.stats,
  beats_at: h.beats_at,
  display: h.display,
  author_only: h.author_only,
});
export const toWire = (p: Page) => {
  const time = cleanTime(p.time);
  const {
    time: _drop,
    loaded: _loaded,
    stats: _stats,
    beats_at: _beatsAt,
    display: _display,
    author_only: _authorOnly,
    ...rest
  } = p;
  void _drop;
  void _loaded;
  void _stats;
  void _beatsAt;
  void _display;
  void _authorOnly;
  return {
    ...rest,
    ...(time ? { time } : {}),
    parts: p.parts.map((b) => {
      const bt = cleanTime(b.time);
      return Object.fromEntries(
        Object.entries({ ...b, time: bt }).filter(
          ([k, v]) =>
            k === "id" ||
            k === "kind" ||
            (v !== undefined &&
              v !== null &&
              v !== "" &&
              v !== 0 &&
              (!Array.isArray(v) || v.length)),
        ),
      );
    }),
  };
};
export const GUIDE = "Writing guide";
export const page = (kind: string, title = "", name = title): Page => ({
  id: newId(name || kind),
  kind,
  title,
  version: 0,
  notes: "",
  synopsis: "",
  cover: "",
  scopes: [],
  links: [],
  parts: [],
  removed: false,
  loaded: true,
});
// A card and its place in the story share an ID. Showing it again needs another.
export const placement = (page: string, parent = "", id = page): Place => ({
  id,
  page,
  parent,
  guard: "",
});
export const tokens = (s: string) => s.split(/\s+/).filter(Boolean);
// The parts of a condition, for the menu that edits it. The server decides what
// appears. tram=ari|nera and a=1|b=2 mean either, and !tow=garden means not.
export type Way = { not: boolean; key: string; value: string };
export function ways(term: string): Way[] {
  let key = "";
  return term.split("|").map((x) => {
    const not = x.startsWith("!");
    const [a, b] = (not ? x.slice(1) : x).split("=");
    if (b !== undefined) key = a;
    return { not, key, value: b ?? a };
  });
}
export const termOf = (w: Way) => w.key + "=" + w.value;
export function joinWays(list: Way[]) {
  return list
    .map((w, i) => {
      const same = list[i - 1]?.key === w.key;
      return (w.not ? "!" : "") + (same ? w.value : termOf(w));
    })
    .join("|");
}
// The outcomes that make a condition true.
export const needs = (guard: string) =>
  tokens(guard)
    .flatMap(ways)
    .filter((w) => !w.not)
    .map(termOf);
// Passages whose cue sets an outcome.
export const setters = ["option", "optional", "outcome"];
export function children(order: Place[], root: string) {
  const ids = new Set([root]);
  return order.filter((p) => {
    if (ordered(p) && ids.has(p.parent)) ids.add(p.id);
    return ids.has(p.id);
  });
}
export function afterTree(order: Place[], root: string) {
  const last = children(order, root).at(-1)!;
  return order[order.indexOf(last) + 1]?.id;
}
export function keepDiscoveries(order: Place[]): Place[] {
  const parents = new Set(order.filter(ordered).map((o) => o.id));
  return order.map((o) =>
    o.mode === "unordered" && !o.game?.anywhere && !parents.has(o.parent)
      ? { ...o, parent: "", mode: "unplaced" }
      : o,
  );
}
export function insert(
  order: Place[],
  group: Place[],
  parent: string,
  before = "",
) {
  const parentTree = parent ? children(order, parent) : order;
  const index = before
    ? order.findIndex((x) => x.id === before)
    : parentTree.length
      ? order.indexOf(parentTree.at(-1)!) + 1
      : order.length;
  return [
    ...order.slice(0, index),
    { ...group[0], parent },
    ...group.slice(1),
    ...order.slice(index),
  ];
}
export function move(
  order: Place[],
  from: string,
  parent: string,
  before = "",
) {
  const tree = children(order, from);
  if (!tree.length || tree.some((x) => x.id === parent || x.id === before))
    return order;
  return insert(
    order.filter((x) => !tree.includes(x)),
    tree,
    parent,
    before,
  );
}
export function depth(order: Place[], item: Place) {
  let n = 0;
  while (item.parent) {
    item = order.find((x) => x.id === item.parent)!;
    n++;
  }
  return n;
}
export async function artwork(id: string) {
  let response = await request("/assets/" + id);
  if (!response.ok) throw Error("Artwork unavailable");
  if (config) response = await fetch((await response.json()).url);
  if (!response.ok) throw Error("Artwork unavailable");
  return response.blob();
}
export async function api<T>(name: string, args: Args = {}): Promise<T> {
  const response = await request("/api/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (response.status === 401) {
    throw Error("Sign in to open this studio.");
  }
  if (!response.ok)
    throw Error(
      (await response.json().catch(() => null))?.error ||
        "Could not complete request (" + response.status + ")",
    );
  return await response.json();
}
export async function upload(file: Blob, op = "upload_art") {
  if (file.size > 3500000) throw Error("Choose a file smaller than 3.5 MB.");
  if (config) {
    const { url, stage } = await api<{ url: string; stage: string }>(
      "stage_art",
      { size: file.size },
    );
    if (!(await fetch(url, { method: "PUT", body: file })).ok)
      throw Error("Could not upload file");
    return (await api<{ id: string }>(op, { stage })).id;
  }
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(Error("Could not read file"));
    r.readAsDataURL(file);
  });
  return (await api<{ id: string }>(op, { base64: data })).id;
}

export const storyKinds = ["Arc", "Thread", "Event"];
export const planKinds = [...storyKinds, "Experience"];
export function source(book: Book, b: Block) {
  const at = book.order.find((o) => o.id === b.destination);
  const card = book.pages.find((p) => p.id === at?.page);
  if (!at || !card) return;
  return {
    at,
    card,
    parts: card.parts.filter(
      (p) => !b.passages.length || b.passages.includes(p.id),
    ),
  };
}
// What the audience sees, as read_experience returns it.
export type Discovery = {
  game?: Place["game"];
  placement: string;
  parent: string;
  kind: string;
  passages: Passage[];
};
export type Passage = {
  id?: string;
  alt?: string;
  label?: string;
  audio?: string;
  kind: string;
  speaker: string;
  text: string;
  caption: string;
  treatment?: string;
  passage?: string;
  anchor?: string;
  category?: string;
  display?: string;
  direction: string;
  art: string;
  crop: number[];
  span: number;
  height: number;
  balloons: { speaker: string; text: string; x: number; y: number }[];
  sets?: string;
  about?: string;
};
export type Screen = {
  sources?: string[];
  placement?: string;
  page_id?: string;
  screen?: string;
  passages: Passage[];
  // A mission waits here until someone says how it went.
  ends?: boolean;
};

// Beats that name this one, and so on, which it therefore cannot follow from.
export function consequences(b: Book, id: string) {
  const all = b.pages.flatMap((p) => p.parts);
  const out = new Set([id]);
  for (const from of out)
    for (const x of all) if (x.because.includes(from)) out.add(x.id);
  return out;
}
// Every beat of a thread with the plan that holds it. A beat shared from another plan
// comes where the story shows it.
export function beatsOf(b: Book, plan: Page) {
  const spot = (x: Block) => b.order.findIndex((o) => o.id === x.destination);
  const out = plan.parts.map((x) => ({ p: plan, b: x }));
  for (const p of b.pages)
    for (const x of p.parts) {
      if (p.id === plan.id || !x.threads.includes(plan.id)) continue;
      const at = spot(x);
      const later = at < 0 ? -1 : out.findIndex((y) => spot(y.b) > at);
      out.splice(later < 0 ? out.length : later, 0, { p, b: x });
    }
  return out;
}
// Threads that share beats or causes sit together, so that their lines stay short.
export function neighbours(b: Book, plans: Page[]): string[] {
  const inside = new Map<string, Set<string>>();
  for (const p of plans)
    for (const x of p.parts)
      inside.set(
        x.id,
        new Set([
          p.id,
          ...x.threads.filter((t) => plans.some((q) => q.id === t)),
        ]),
      );
  const ties = new Map<string, number>();
  const tie = (a: Iterable<string>, z: Iterable<string>, n: number) => {
    for (const i of a)
      for (const j of z)
        if (i !== j)
          for (const k of [i + " " + j, j + " " + i])
            ties.set(k, (ties.get(k) || 0) + n);
  };
  for (const x of plans.flatMap((p) => p.parts)) {
    const own = inside.get(x.id)!;
    tie(own, own, 3);
    for (const c of x.because) tie(inside.get(c) || [], own, 1);
  }
  const pull = (id: string, by: string) => ties.get(id + " " + by) || 0;
  const [first, ...left] = plans.map((p) => p.id);
  const out = first ? [first] : [];
  while (left.length) {
    let best = { id: left[0], top: false, n: 0 };
    for (const id of left)
      for (const top of [false, true]) {
        const n = pull(id, top ? out[0] : out.at(-1)!);
        if (n > best.n) best = { id, top, n };
      }
    left.splice(left.indexOf(best.id), 1);
    if (best.top) out.unshift(best.id);
    else out.push(best.id);
  }
  return out;
}

// Split linked excerpts in the same save as the manuscript. A slot containing
// the full scene should keep showing both halves, in their original order.
export function splitLinks(
  pages: Page[],
  original: string,
  continuation: string,
  moved: Block[],
) {
  const ids = new Set(moved.map((b) => b.id));
  return pages.flatMap((p) => {
    let changed = false;
    const parts = p.parts.flatMap((b) => {
      if (b.destination !== original) return [b];
      const first = b.passages.filter((id) => !ids.has(id));
      const second = b.passages.filter((id) => ids.has(id));
      if (b.passages.length && !second.length) return [b];
      if (b.kind === "beat" && !b.passages.length) return [b];
      changed = true;
      if (b.passages.length && !first.length)
        return [{ ...b, destination: continuation }];
      return [
        { ...b, passages: first },
        {
          ...b,
          id: newId(b.kind),
          destination: continuation,
          passages: second,
          body: "",
        },
      ];
    });
    return changed ? [{ ...p, parts }] : [];
  });
}

// The facts check_story reports.
export type Spot = {
  placement: string;
  title: string;
  part?: string;
  text?: string;
  only_if?: string;
  routes?: string;
};
export type Report = {
  integration: string[];
  routes: {
    played: number;
    every: boolean;
    shortest: { words: number; cards: number } | null;
    longest: { words: number; cards: number } | null;
  };
  choices: {
    choice: string;
    placement: string;
    title: string;
    answers: { sets: string; text: string }[];
    problem: string;
  }[];
  never_reached: Spot[];
  rarely_reached: Spot[];
  empty: Spot[];
  beats_without_a_scene: {
    plan: string;
    title: string;
    beat: string;
    text: string;
  }[];
  separate_threads: { plan: string; title: string; beat: string }[];
  loose_beats: Report["beats_without_a_scene"];
  broken_annotations?: {
    placement: string;
    page: string;
    title: string;
    part: string;
    passage: string;
    anchor: string;
    library?: boolean;
  }[];
  questions: {
    question: string;
    who: string;
    raised: Partial<Spot & { beat: string }>[];
    answered: Partial<Spot & { beat: string; words: string[] }>[];
    cards_open: number | null;
    problems: Partial<Spot & { problem: string; example: string[] }>[];
  }[];
  characters: {
    id: string;
    name: string;
    lines: number;
    optional: number;
    words: number;
    cards: number;
    first: string;
    last: string;
    longest_silence: { cards: number; after: string; until: string } | null;
  }[];
};
export type Effects = {
  answers: {
    sets: string;
    text: string;
    gameplay?: string[];
    changes: {
      placement: string;
      title: string;
      kind: string;
      part: string | null;
      text: string | null;
      through: string[];
      cards_later: number | null;
    }[];
  }[];
};
export type BlindReading = {
  reading: string;
  name: string;
  edited_since: boolean;
  done: boolean;
  stops: {
    screen?: string;
    placement: string;
    title: string | null;
    planned_questions: string[];
    notes: {
      author: string;
      happening: string;
      wondering: string;
      expecting: string;
      stumbled: string;
      held: string;
    } | null;
  }[];
};
