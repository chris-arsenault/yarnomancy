import { MutationObserver, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import {
  api,
  block,
  insert,
  type Block,
  type Book,
  type Catalog,
  type Page,
  type Place,
  type State,
} from "./model";
import { catalogQuery, client, editionQuery, load, worldKey } from "./query";
import { clean, mergeOrder, mergePage, plans, same, unlink } from "./merge";

// One undoable step. Pages missing from `before` were created by the step.
type Step = {
  label: string;
  key: string;
  time: number;
  before: Map<string, Page | undefined>;
  after: Map<string, Page | undefined>;
  order?: { before: Place[]; after: Place[] };
  library: Set<string>;
};
export type Change = {
  pages?: Page[];
  library?: Page[];
  order?: Place[];
  drop?: string[];
};
export type Snap = {
  state?: State;
  loading: boolean;
  // When the server was last asked for other people’s work. Saving is not asking.
  checked: number;
  dirty: boolean;
  error: string;
  said: string;
  // A way back, shown beside what was said.
  offer?: { said: string; label: string; run: () => void };
  undo: string;
  redo: string;
  conflicts: Record<string, Block>;
};
export function whereToOpen(cat: Catalog, key?: string | null): string {
  const live = cat.editions.filter((e) => !e.removed);
  const worlds = [
    "general",
    ...cat.worlds.flatMap((w) => (w.removed ? [] : w.id)),
  ];
  if (key && live.some((e) => e.id === key)) return key;
  if (key && worlds.some((w) => worldKey(w) === key)) return key;
  return live[0]?.id || (worlds[1] ? worldKey(worlds[1]) : "");
}
// What the writer sees, including edits the server does not have yet.
export const useStudio = create<Snap>()(() => ({
  loading: true,
  checked: 0,
  dirty: false,
  error: "",
  said: "",
  undo: "",
  redo: "",
  conflicts: {},
}));
const snap = useStudio.getState;
// The last version the server is known to have. Edits are merged against it.
let server: State | undefined;
const touched = new Set<string>();
let orderTouched = false;
const dropped = new Set<string>();
let past: Step[] = [];
let future: Step[] = [];
let timer = 0;
let stash = 0;
let active: Promise<void> | undefined;
// Entries moved out of this world or manuscript leave the library, but undo
// can still bring them back.
const versions = new Map<string, number>();

const book = () => snap().state!.book;
const pending = () => !!touched.size || orderTouched || !!dropped.size;
function set(change: Partial<Snap>) {
  useStudio.setState({
    ...change,
    dirty: pending(),
    undo: past.at(-1)?.label || "",
    redo: future.at(-1)?.label || "",
  });
}
function page(id: string) {
  return (
    book().pages.find((p) => p.id === id) ||
    book().library.find((p) => p.id === id)
  );
}
function fail(x: unknown) {
  // Browsers report a lost connection as a TypeError with their own wording.
  const lost = x instanceof TypeError && /fetch|network|load/i.test(x.message);
  set({
    error: lost
      ? "Can’t reach the studio. Your changes are kept in this browser."
      : x instanceof Error
        ? x.message
        : String(x),
  });
}
function say(said: string, label = "", run?: () => void) {
  set({ said, offer: run && { said, label, run } });
}
function clearError() {
  set({ error: "" });
}

async function open(id?: string) {
  if (server) await flush();
  if (pending()) return;
  set({ loading: true, error: "" });
  try {
    const cat = await catalog();
    const key = id || localStorage.getItem("edition");
    const at = whereToOpen(cat, key);
    const state = at
      ? await client.fetchQuery({ ...editionQuery(at), staleTime: 0 })
      : undefined;
    if (state) {
      localStorage.setItem("edition", at);
      localStorage.setItem("last/" + state.edition.world, at);
    }
    server = state;
    past = [];
    future = [];
    set({
      state,
      loading: false,
      checked: Date.now(),
      said: "",
      conflicts: {},
    });
    recover();
  } catch (x) {
    set({ loading: false });
    fail(x);
    throw x;
  }
}
const catalog = () => client.fetchQuery({ ...catalogQuery, staleTime: 0 });

function edit(label: string, change: Change, key = "") {
  const s = snap().state;
  if (!s || s.edition.frozen) return;
  const last = past.at(-1);
  const now = Date.now();
  const join = !!key && last?.key === key && now - last.time < 1200;
  const step: Step = join
    ? last
    : {
        label,
        key,
        time: now,
        before: new Map(),
        after: new Map(),
        library: new Set(),
      };
  step.time = now;
  const lib = change.library || [];
  let pages = change.pages || [];
  const order = change.order || s.book.order;
  const removes = pages.some((p) => {
    const old = s.book.pages.find((x) => x.id === p.id);
    return old?.parts.some((b) => !p.parts.some((x) => x.id === b.id));
  });
  let next = replace(s.book, pages, lib, order, change.drop);
  if (change.order || removes) {
    const fixed = unlink(next);
    pages = [
      ...pages.filter((p) => !fixed.some((f) => f.id === p.id)),
      ...fixed,
    ];
    next = replace(next, fixed, [], order);
  }
  const all = [...s.book.pages, ...s.book.library];
  for (const p of [...pages, ...lib]) {
    if (!step.before.has(p.id))
      step.before.set(
        p.id,
        all.find((x) => x.id === p.id),
      );
    step.after.set(p.id, p);
    if (lib.includes(p)) step.library.add(p.id);
    touched.add(p.id);
    dropped.delete(p.id);
  }
  for (const p of s.book.pages)
    if (!next.pages.some((x) => x.id === p.id)) {
      if (!step.before.has(p.id)) step.before.set(p.id, p);
      step.after.set(p.id, undefined);
      touched.delete(p.id);
      if (plans.includes(p.kind) && known(p.id)) dropped.add(p.id);
    }
  if (change.order) {
    step.order = {
      before: step.order?.before || s.book.order,
      after: change.order,
    };
    orderTouched = true;
  }
  if (!join) past = [...past.slice(-199), step];
  future = [];
  set({ state: { ...s, book: next }, said: key ? "" : label });
  later();
}
function known(id: string) {
  const b = server?.book;
  return (
    b?.pages.find((p) => p.id === id) || b?.library.find((p) => p.id === id)
  );
}
function replace(
  b: Book,
  pages: Page[],
  library: Page[],
  order: Place[],
  drop: string[] = [],
): Book {
  const swap = (old: Page[], fresh: Page[]) =>
    fresh.length
      ? [
          ...old.map((p) => fresh.find((x) => x.id === p.id) || p),
          ...fresh.filter((x) => !old.some((p) => p.id === x.id)),
        ]
      : old;
  const next = swap(b.pages, pages).filter(
    (p) =>
      !drop.includes(p.id) &&
      (plans.includes(p.kind) || order.some((o) => o.page === p.id)),
  );
  return { order, pages: next, library: swap(b.library, library) };
}
function patch(id: string, fn: (p: Page) => Page, label: string, key = "") {
  const p = page(id);
  if (!p) return;
  const next = fn(p);
  if (next === p) return;
  const lib = book().library.includes(p);
  edit(label, lib ? { library: [next] } : { pages: [next] }, key);
}
function part(
  id: string,
  part: string,
  change: Partial<Block>,
  label: string,
  key = "",
) {
  patch(
    id,
    (p) => ({
      ...p,
      parts: p.parts.map((b) => (b.id === part ? { ...b, ...change } : b)),
    }),
    label,
    key,
  );
}
function travel(from: Step[], to: Step[], back: boolean) {
  const step = from.at(-1);
  const s = snap().state;
  if (!step || !s) return;
  const start = back ? step.after : step.before;
  const goal = back ? step.before : step.after;
  const pages: Page[] = [],
    library: Page[] = [],
    drop: string[] = [];
  let order = s.book.order;
  if (step.order) {
    const a = back ? step.order.after : step.order.before,
      b = back ? step.order.before : step.order.after;
    order = same(order, a) ? b : mergeOrder(a, b, order);
  }
  goal.forEach((want, id) => {
    const was = start.get(id),
      now = page(id);
    if (!want) {
      if (now && s.book.library.includes(now))
        library.push({ ...now, removed: true });
      else if (now && plans.includes(now.kind)) drop.push(id);
      return;
    }
    // Reverse only this step, keeping whatever an agent changed since.
    const value =
      !now || !was || now === was ? want : mergePage(was, want, now);
    if (step.library.has(id)) library.push(value);
    else pages.push(value);
  });
  from.pop();
  to.push(step);
  edit(step.label, { pages, library, drop, order: step.order && order });
  past = back ? from : to;
  future = back ? to : from;
  set({ said: (back ? "Undid: " : "Redid: ") + step.label });
}
const undo = () => travel([...past], [...future], true);
const redo = () => travel([...future], [...past], false);

function draftKey() {
  return "unsaved/" + server?.edition.id;
}
function later() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 1200);
  clearTimeout(stash);
  stash = window.setTimeout(keep, 250);
}
// Keep unsent writing on this computer until the server has it.
const keep = () => {
  if (!server || !snap().state) return;
  if (!pending()) return localStorage.removeItem(draftKey());
  const pairs = [...touched].flatMap((id) => {
    const mine = page(id);
    return mine ? [{ base: known(id), mine }] : [];
  });
  try {
    localStorage.setItem(
      draftKey(),
      JSON.stringify({
        pairs,
        order: orderTouched && {
          base: server.book.order,
          mine: book().order,
        },
      }),
    );
  } catch {
    // Storage is full or blocked. The normal save continues.
  }
};
function recover() {
  const text = localStorage.getItem(draftKey());
  const { state } = snap();
  if (!text || !state || state.edition.frozen) return;
  try {
    const draft = JSON.parse(text) as {
      pairs: { base?: Page; mine: Page }[];
      order: false | { base: Place[]; mine: Place[] };
    };
    const b = book();
    const order = draft.order
      ? mergeOrder(draft.order.base, draft.order.mine, b.order)
      : undefined;
    const pages: Page[] = [],
      library: Page[] = [];
    for (const { base, mine } of draft.pairs) {
      const now = page(mine.id);
      const value = base && now ? mergePage(base, mine, now) : mine;
      if (now ? b.library.includes(now) : mine.scopes.length)
        library.push(value);
      else pages.push(value);
    }
    edit("Recovered unsaved writing", { pages, library, order });
  } catch {
    localStorage.removeItem(draftKey());
  }
}

async function flush() {
  clearTimeout(timer);
  while (active) await active;
  if (!pending() || !server) return;
  active = send().finally(() => {
    active = undefined;
  });
  await active;
  keep();
  if (pending() && !snap().error) later();
}
// When someone saved first, take in their version and send ours again.
let behind = false;
const saver = new MutationObserver(client, {
  mutationKey: ["save"],
  mutationFn: async () => {
    if (behind) await pull();
    behind = false;
    await push();
  },
  retry: (tries, x) => {
    behind = /changed|Relink/.test(String(x));
    return behind && tries < 3;
  },
  retryDelay: 0,
});
// The cache holds what the server has, so a poll only reports news. A poll that
// began before this would bring back older writing, so drop it.
async function remember(state: State, updatedAt: number) {
  const { queryKey } = editionQuery(state.edition.id);
  await client.cancelQueries({ queryKey });
  return client.setQueryData(queryKey, state, { updatedAt })!;
}
async function send() {
  set({ error: "" });
  try {
    await saver.mutate();
    server = await remember(server!, snap().checked);
  } catch (x) {
    fail(x);
    // Connection failures heal by themselves. Refusals need an edit first.
    if (x instanceof TypeError)
      timer = window.setTimeout(() => void flush(), 8000);
  }
}
async function push() {
  const edition = server!.edition.id;
  const stamp = (p: Page) => ({
    ...clean(p),
    version: known(p.id)?.version || versions.get(p.id) || 0,
  });
  const settle = (sent: Page, version: number) => {
    const now = page(sent.id);
    if (now === sent) touched.delete(sent.id);
    versions.set(sent.id, version);
    const kept = { ...sent, version };
    const put = (list: Page[]) =>
      list.some((p) => p.id === sent.id)
        ? list.map((p) => (p.id === sent.id ? kept : p))
        : [...list, kept];
    const lib = book().library.some((p) => p.id === sent.id);
    const b = server!.book;
    server = {
      ...server!,
      book: lib
        ? { ...b, library: put(b.library) }
        : { ...b, pages: put(b.pages) },
    };
  };
  const sending = [...touched].flatMap((id) => page(id) || []);
  for (const p of sending.filter((p) => book().library.includes(p))) {
    const saved = await api<Page>("write_reference", { page: stamp(p) });
    settle(p, saved.version);
  }
  const pages = sending.filter(
    (p) => book().pages.some((x) => x.id === p.id) && !dropped.has(p.id),
  );
  const order = orderTouched ? book().order : undefined;
  if (pages.length || order) {
    const saved = await api<{ head: number; order: Place[] }>(
      "arrange_storyboard",
      {
        edition,
        expected: server!.edition.head,
        pages: pages.map(stamp),
        order,
        summary: pages.length
          ? pages
              .slice(0, 3)
              .map((p) => p.title || "Untitled")
              .join(", ")
          : past.at(-1)?.label || "Arranged the storyboard",
      },
    );
    for (const p of pages) settle(p, saved.head);
    if (order === book().order) orderTouched = false;
    advance(saved.head, saved.order);
  }
  for (const id of dropped) {
    const saved = await api<{ head: number; order: Place[] }>("remove_plan", {
      edition,
      expected: server!.edition.head,
      page_id: id,
    }).catch((x) => {
      if (/Select a story/.test(String(x))) return undefined;
      throw x;
    });
    if (saved) advance(saved.head, saved.order);
    dropped.delete(id);
  }
  // Adopt saved versions, but leave anything typed during the save alone.
  const s = snap().state!;
  const adopt = (p: Page) => (touched.has(p.id) ? p : known(p.id) || p);
  set({
    state: {
      ...s,
      edition: server!.edition,
      book: {
        ...s.book,
        pages: s.book.pages.map(adopt),
        library: s.book.library.map(adopt),
      },
    },
  });
  const missing = server!.book.order.some(
    (o) => !server!.book.pages.some((p) => p.id === o.page),
  );
  if (missing) await pull();
}
function advance(head: number, order: Place[]) {
  const v = server!;
  server = {
    ...v,
    at: head,
    edition: { ...v.edition, head },
    book: {
      ...v.book,
      order,
      pages: v.book.pages.filter(
        (p) =>
          (plans.includes(p.kind) && !dropped.has(p.id)) ||
          order.some((o) => o.page === p.id),
      ),
    },
  };
}
async function pull() {
  const checked = Date.now();
  absorb(await remember(await load(server!.edition.id), checked));
  set({ checked });
}
function absorb(fresh: State) {
  const was = server!,
    local = snap().state!;
  const conflicts = { ...snap().conflicts };
  const combine = (theirs: Page[], old: Page[], mine: Page[]) => {
    const out = theirs.map((t) => {
      const m = mine.find((p) => p.id === t.id);
      if (!m) return t;
      if (!touched.has(t.id)) return m.version === t.version ? m : t;
      const base = old.find((p) => p.id === t.id);
      if (!base || base.version === t.version) return m;
      return mergePage(base, m, t, (id, other) => (conflicts[id] = other));
    });
    for (const m of mine)
      if (touched.has(m.id) && !theirs.some((t) => t.id === m.id)) out.push(m);
    return out;
  };
  let order = orderTouched
    ? mergeOrder(was.book.order, local.book.order, fresh.book.order)
    : fresh.book.order;
  const pages = combine(fresh.book.pages, was.book.pages, local.book.pages);
  // Someone removed a card that has unsent writing here. Put it back.
  for (const p of pages)
    if (!plans.includes(p.kind) && !order.some((o) => o.page === p.id)) {
      const old = local.book.order.find((o) => o.page === p.id);
      if (!old || !touched.has(p.id)) continue;
      const parent = order.some((o) => o.id === old.parent) ? old.parent : "";
      order = insert(order, [old], parent);
      orderTouched = true;
    }
  let book: Book = {
    order,
    pages: pages.filter(
      (p) =>
        !dropped.has(p.id) &&
        (plans.includes(p.kind) || order.some((o) => o.page === p.id)),
    ),
    library: combine(fresh.book.library, was.book.library, local.book.library),
  };
  server = fresh;
  if (pending()) {
    const fixed = unlink(book);
    fixed.forEach((p) => touched.add(p.id));
    book = replace(book, fixed, [], order);
  }
  set({ state: { ...fresh, book }, conflicts });
}
// Take in what a poll found. A save in progress reads the server itself.
function receive(fresh: State, checked: number) {
  if (active || fresh.edition.id !== server?.edition.id) return;
  if (fresh !== server) absorb(fresh);
  set({ checked });
}
// Show something that was just changed outside the autosave.
async function refresh() {
  if (server) await pull();
}
function settleConflict(page: string, id: string, theirs: boolean) {
  const other = snap().conflicts[id];
  const conflicts = { ...snap().conflicts };
  delete conflicts[id];
  set({ conflicts });
  if (theirs && other) part(page, id, other, "Used the other version");
}
// Discussion and version operations go straight to the server.
async function call<T>(op: string, args: Record<string, unknown> = {}) {
  await flush();
  if (pending()) throw Error("Save your writing first.");
  const ask = () =>
    api<T>(op, {
      edition: server!.edition.id,
      expected: server!.edition.head,
      ...args,
    });
  try {
    return await ask().catch(async (x) => {
      // Someone saved since the last poll. Show their version and try again.
      if (!/changed/.test(String(x))) throw x;
      await pull();
      return ask();
    });
  } catch (x) {
    fail(x);
    throw x;
  }
}
async function discuss(op: string, args: Record<string, unknown>) {
  const out = await call<{ finding: string; last: number }>(op, args);
  await pull();
  return out;
}

export const store = {
  get book() {
    return book();
  },
  page,
  fail,
  say,
  clearError,
  open,
  catalog,
  edit,
  patch,
  part,
  undo,
  redo,
  keep,
  flush,
  receive,
  refresh,
  settleConflict,
  call,
  discuss,
};
// Worlds and manuscripts, once the studio has opened. Studio keeps them fresh.
export const useCatalog = () =>
  useQuery({ ...catalogQuery, enabled: false }).data;
export const catalogNow = () => client.getQueryData(catalogQuery.queryKey)!;
export const line = (speaker: string, body = ""): Block => ({
  ...block("line", body),
  speaker,
});
