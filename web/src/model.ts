import { request, config } from "./session";
export type Balloon = { speaker: string; body: string; x: number; y: number };
export type Block = {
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
  caption: string;
  cue: string;
  guard: string;
  art: string;
  crop: number[];
  refs: string[];
};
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
  subject?: string;
  removed?: boolean;
  profile?: {
    aliases?: string;
    role?: string;
    voice?: string;
    era?: string;
  } | null;
};
export type Place = { id: string; page: string; parent: string; guard: string };
export type Edition = {
  id: string;
  head: number;
  product: string;
  title: string;
  context: string[];
  name: string;
  frozen: boolean;
  world: string;
  world_title: string;
  removed: boolean;
};
export type World = { id: string; title: string; removed: boolean };
export type Catalog = {
  worlds: World[];
  editions: Edition[];
  cards: string[];
  blocks: string[];
  kinds: string[];
  relations: { name: string; source: string | null; target: string | null }[];
};
export type Book = { order: Place[]; pages: Page[]; library: Page[] };
export type Finding = {
  id: string;
  placement: string;
  page: string;
  part: string;
  through: string;
  quote: string;
  round: string;
  revision: number;
  reference_version?: number;
  status: string;
  region: number[];
  replies: {
    id: number;
    author: string;
    body: string;
    addressed: number | null;
  }[];
};
export type State = {
  edition: Edition;
  book: Book;
  at: number;
  findings: Finding[];
};
export type Revision = {
  id: number;
  basis: number | null;
  author: string;
  summary: string;
  created: string;
};
export type Args = Record<string, unknown>;
export type Command = (name: string, args: Args) => Promise<boolean>;
// getRandomValues also works over HTTP on a private LAN.
export const id = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export const block = (kind: string, body = ""): Block => ({
  id: id(),
  destination: "",
  passages: [],
  event: "",
  span: 0,
  height: 0,
  balloons: [],
  kind,
  body,
  speaker: "",
  direction: "",
  caption: "",
  cue: "",
  guard: "",
  art: "",
  crop: [],
  refs: [],
});
export const GUIDE = "Writing guide";
export const page = (kind: string, title = ""): Page => ({
  id: id(),
  kind,
  title,
  version: 0,
  notes: "",
  synopsis: "",
  cover: "",
  scopes: ["*"],
  links: [],
  parts: [],
  removed: false,
});
export const placement = (page: string, parent = ""): Place => ({
  id: id(),
  page,
  parent,
  guard: "",
});
export const tokens = (s: string) => s.split(/\s+/).filter(Boolean);
export function active(guard: string, route: string[]) {
  return tokens(guard).every((t) => route.includes(t));
}
export function path(order: Place[], route: string[]) {
  const visible = new Set([""]);
  return order.filter((p) => {
    if (!visible.has(p.parent) || !active(p.guard, route)) return false;
    visible.add(p.id);
    return true;
  });
}
export function children(order: Place[], root: string) {
  const ids = new Set([root]);
  return order.filter((p) => {
    if (ids.has(p.parent)) ids.add(p.id);
    return ids.has(p.id);
  });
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
    body: JSON.stringify({
      ...args,
      author: localStorage.getItem("author") || "Writer",
    }),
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
export async function upload(file: Blob) {
  if (file.size > 3500000) throw Error("Choose an image smaller than 3.5 MB.");
  if (config) {
    const { url, stage } = await api<{ url: string; stage: string }>(
      "stage_art",
      { size: file.size },
    );
    if (!(await fetch(url, { method: "PUT", body: file })).ok)
      throw Error("Could not upload artwork");
    return (await api<{ id: string }>("upload_art", { stage })).id;
  }
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(Error("Could not read image"));
    r.readAsDataURL(file);
  });
  return (await api<{ id: string }>("upload_art", { base64: data })).id;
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
export function screens(p: Page) {
  const groups: { screen?: Block; parts: Block[] }[] = [];
  for (const b of p.parts) {
    if (b.kind === "screen") groups.push({ screen: b, parts: [] });
    else {
      if (!groups.length) groups.push({ parts: [] });
      groups.at(-1)!.parts.push(b);
    }
  }
  return groups;
}
export function projected(
  book: Book,
  p: Page,
  route: string[],
  ids: string[] = [],
): Block[] {
  const visible = path(book.order, route);
  return screens(p).flatMap(({ screen, parts }) => {
    if (screen && !active(screen.guard, route)) return [];
    return parts.flatMap((b) => {
      if (
        (ids.length && !ids.includes(b.id)) ||
        !active(b.guard, route) ||
        b.kind === "note"
      )
        return [];
      if (b.kind !== "slot") return [b];
      const src = source(book, b);
      return src && visible.includes(src.at)
        ? projected(book, src.card, route, b.passages).map((x) => ({
            ...x,
            id: b.id + "-" + x.id,
          }))
        : [];
    });
  });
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
          id: id(),
          destination: continuation,
          passages: second,
          body: "",
        },
      ];
    });
    return changed ? [{ ...p, parts }] : [];
  });
}
