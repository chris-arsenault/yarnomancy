export type Block = {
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
  links: { verb: string; target: string }[];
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
};
export type Catalog = {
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
  status: string;
  region: number[];
  replies: {
    id: number;
    author: string;
    body: string;
    addressed: number | null;
  }[];
};
export type Discussion = {
  placement: string;
  mode: string;
  question: string;
  answer: string;
  route: string[];
  revision: number;
};
export type State = {
  edition: Edition;
  book: Book;
  at: number;
  findings: Finding[];
  discussion: Discussion[];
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
export const id = () => crypto.randomUUID();
export const block = (kind: string, body = ""): Block => ({
  id: id(),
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
export const headers = () => ({
  Authorization: "Bearer " + (sessionStorage.getItem("studio") || ""),
});
export async function api<T>(name: string, args: Args = {}): Promise<T> {
  const response = await fetch("/api/" + name, {
    method: "POST",
    headers: { ...headers(), "Content-Type": "application/json" },
    body: JSON.stringify({
      ...args,
      author: localStorage.getItem("author") || "Writer",
    }),
  });
  if (response.status === 401) {
    window.dispatchEvent(new Event("signin"));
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
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(Error("Could not read image"));
    r.readAsDataURL(file);
  });
  return (await api<{ id: string }>("upload_art", { base64: data })).id;
}
