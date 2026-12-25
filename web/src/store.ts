import { useEffect } from "react";
import { MutationObserver, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import {
  api,
  block,
  insert,
  fromWire,
  toWire,
  planKinds as plans,
  type Block,
  type Book,
  type Catalog,
  type Page,
  type Place,
  type State,
} from "./model";
import {
  catalogQuery,
  client,
  editionQuery,
  fetchPages,
  load,
  worldKey,
} from "./query";
import { cacheKey, putCached } from "./cache";
import { fit, isFolder } from "./folders";
import { clean, mergeOrder, mergePage, same, unlink } from "./merge";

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
// Only edited pages need merge bases. Keep the save tokens of entries
// moved to another scope so Undo can bring them back.
const newDraft = () => ({
  touched: new Map<string, Page | undefined>(),
  orderBase: undefined as Place[] | undefined,
  dropped: new Set<string>(),
  versions: new Map<string, number>(),
});
export type Snap = {
  draft: ReturnType<typeof newDraft>;
  past: Step[];
  future: Step[];
  state?: State;
  loading: boolean;
  // When the server was last asked for other people’s work. Saving is not asking.
  checked: number;
  dirty: boolean;
  error: string;
  said: string;
  // A way back, shown beside what was said.
  offer?: { said: string; label: string; run: () => void };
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
  draft: newDraft(),
  past: [],
  future: [],
  conflicts: {},
}));
const snap = useStudio.getState;
function confirmed() {
  const key = snap().state?.key;
  return key ? client.getQueryData(editionQuery(key).queryKey) : undefined;
}
function touch(id: string) {
  const { touched } = snap().draft;
  if (!touched.has(id)) touched.set(id, known(id));
}
let timer = 0;
let stash = 0;
let active: Promise<void> | undefined;
const book = () => snap().state!.book;
function pending() {
  const { touched, orderBase, dropped } = snap().draft;
  return !!touched.size || !!orderBase || !!dropped.size;
}
function set(change: Partial<Snap>) {
  useStudio.setState({
    ...change,
    dirty: pending(),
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
  if (snap().state) await flush();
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
      localStorage.setItem("last/" + state.selection.world, at);
    }
    set({
      draft: newDraft(),
      past: [],
      future: [],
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
  if (!s || s.selection.frozen) return false;
  const { past, draft } = snap();
  const { dropped, touched } = draft;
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
  let order = change.order || s.book.order;
  const removes = pages.some((p) => {
    const old = s.book.pages.find((x) => x.id === p.id);
    return old?.parts.some((b) => !p.parts.some((x) => x.id === b.id));
  });
  let next = replace(s.book, pages, lib, order, change.drop);
  if (change.order) {
    // Whatever moved the cards, folders with stages stay in shape.
    const fits = fit(s.book, next);
    if (typeof fits === "string") {
      fail(Error(fits));
      return false;
    }
    order = fits.order;
    pages = [
      ...pages.filter((p) => !fits.pages.some((f) => f.id === p.id)),
      ...fits.pages,
    ];
    next = replace(next, fits.pages, [], order);
  }
  if (change.order || removes || change.drop?.length) {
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
    touch(p.id);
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
      after: order,
    };
    draft.orderBase ??= s.book.order;
  }
  set({
    past: join ? past : [...past.slice(-199), step],
    future: [],
    state: { ...s, book: next },
    said: key ? "" : label,
    ...(change.order ? { error: "" } : {}),
  });
  later();
  return true;
}
function known(id: string) {
  const b = confirmed()?.book;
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
  return {
    types: b.types,
    order,
    pages: next,
    library: swap(b.library, library),
    outcomes: b.outcomes,
  };
}

function mergeHydrated(old: Page, fetched: Page): Page {
  return {
    ...fetched,
    loaded: true,
    stats: old.stats,
    beats_at: old.beats_at,
    display: old.display,
    author_only: old.author_only,
  };
}

const inflight = new Map<string, Promise<void>>();

async function hydrate(ids: string[]): Promise<void> {
  const s = snap().state;
  if (!s) return;
  const want = [...new Set(ids.filter(Boolean))];
  const waiters: Promise<void>[] = [];
  const need: string[] = [];
  for (const id of want) {
    const key = s.key + ":" + id;
    const pendingReq = inflight.get(key);
    if (pendingReq) {
      waiters.push(pendingReq);
      continue;
    }
    const existing = page(id);
    if (existing && existing.loaded === false) need.push(id);
  }
  if (need.length) {
    const editionKey = s.key;
    const frozen = !!s.selection.frozen;
    const run = fetchPages(editionKey, frozen, need)
      .then(({ pages: fetchedPages, library: fetchedLib }) => {
        const cur = snap().state;
        if (!cur || cur.key !== editionKey) return;
        const pageMap = new Map(fetchedPages.map((p) => [p.id, p]));
        const libMap = new Map(fetchedLib.map((p) => [p.id, p]));
        const { touched } = snap().draft;
        const applyList = (
          list: Page[],
          map: Map<string, Page>,
          respectTouched: boolean,
        ) =>
          list.map((p) => {
            const f = map.get(p.id);
            if (!f) return p;
            if (respectTouched && touched.has(p.id)) return p;
            if (p.loaded !== false && p.version >= f.version) return p;
            return mergeHydrated(p, f);
          });
        const base = confirmed();
        if (base && base.key === editionKey) {
          const nextBase: State = {
            ...base,
            book: {
              ...base.book,
              pages: applyList(base.book.pages, pageMap, false),
              library: applyList(base.book.library, libMap, false),
            },
          };
          client.setQueryData(editionQuery(editionKey).queryKey, nextBase, {
            updatedAt: snap().checked,
          });
        }
        set({
          state: {
            ...cur,
            book: {
              ...cur.book,
              pages: applyList(cur.book.pages, pageMap, true),
              library: applyList(cur.book.library, libMap, true),
            },
          },
        });
      })
      .finally(() => {
        for (const id of need) inflight.delete(editionKey + ":" + id);
      });
    for (const id of need) inflight.set(editionKey + ":" + id, run);
    waiters.push(run);
  }
  if (waiters.length) await Promise.all(waiters);
}

function prefetch(ids: string[]) {
  void hydrate(ids).catch(() => {});
}

export function useHydrate(ids: string[]): boolean {
  const { state } = useStudio();
  const key = state?.key || "";
  const list = [...new Set(ids.filter(Boolean))];
  const unloaded = state
    ? list.filter((id) => {
        const p =
          state.book.pages.find((x) => x.id === id) ||
          state.book.library.find((x) => x.id === id);
        return p?.loaded === false;
      })
    : [];
  const sig = key + "|" + unloaded.join(",");
  useEffect(() => {
    if (!key || !unloaded.length) return;
    void hydrate(unloaded).catch((x) => fail(x));
  }, [sig]);
  return !!state && unloaded.length === 0;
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
  set({
    past: back ? from : to,
    future: back ? to : from,
    said: (back ? "Undid: " : "Redid: ") + step.label,
  });
}
const undo = () => travel([...snap().past], [...snap().future], true);
const redo = () => travel([...snap().future], [...snap().past], false);

function draftKey() {
  return "unsaved/" + snap().state?.key;
}
function later() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 1200);
  clearTimeout(stash);
  stash = window.setTimeout(keep, 250);
}
// Keep unsent writing on this computer until the server has it.
const keep = () => {
  if (!snap().state) return;
  if (!pending()) return localStorage.removeItem(draftKey());
  const { touched, dropped, orderBase } = snap().draft;
  const pairs = [...touched].flatMap(([id, base]) => {
    const mine = page(id);
    return mine ? [{ base, mine }] : [];
  });
  try {
    localStorage.setItem(
      draftKey(),
      JSON.stringify({
        pairs,
        drop: [...dropped],
        order: orderBase && {
          base: orderBase,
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
  if (!text || !state || state.selection.frozen) return;
  try {
    const draft = JSON.parse(text) as {
      pairs: { base?: Page; mine: Page }[];
      drop?: string[];
      order?: { base: Place[]; mine: Place[] };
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
    edit("Recovered unsaved writing", {
      pages,
      library,
      order,
      drop: draft.drop,
    });
  } catch {
    localStorage.removeItem(draftKey());
  }
}

async function flush() {
  clearTimeout(timer);
  while (active) await active;
  if (!pending() || !snap().state) return;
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
  const { queryKey } = editionQuery(state.key);
  await client.cancelQueries({ queryKey });
  return client.setQueryData(queryKey, state, { updatedAt })!;
}
async function send() {
  set({ error: "" });
  try {
    await saver.mutate();
  } catch (x) {
    fail(x);
    // Connection failures heal by themselves. Refusals need an edit first.
    if (x instanceof TypeError)
      timer = window.setTimeout(() => void flush(), 8000);
  }
}
type Receipt = { id: string; version: number };
// Each warning is shown once, since every save of a card repeats its own.
const warned = new Set<string>();
async function push() {
  let warnings: string[] = [];
  const draft = snap().draft;
  const { touched, dropped, versions } = draft;
  const base = confirmed()!;
  const local = snap().state!;
  const sending = [...touched.keys()].flatMap((id) => page(id) ?? []);
  const cards = sending.filter((p) => local.book.pages.includes(p));
  const library = sending.filter((p) => local.book.library.includes(p));
  const order = draft.orderBase ? local.book.order : undefined;
  const drop = [...dropped];
  const stamp = (p: Page) =>
    toWire({
      ...clean(p, isFolder(local.book, p)),
      version:
        touched.get(p.id)?.version ??
        (library.includes(p) ? versions.get(p.id) : 0) ??
        0,
    });
  const references = library.map(stamp);
  let selection = base.selection,
    placements = base.book.order;
  let pages: Page[] = [],
    entries: Receipt[] = [];
  if (cards.length || order || drop.length) {
    if (!("head" in local.selection)) throw Error("Select a manuscript.");
    const saved = await api<{
      head: number;
      order: Place[];
      pages: Page[];
      references?: Receipt[];
      plans?: Page[];
      warnings?: string[];
    }>("arrange_storyboard", {
      edition: base.key,
      expected: local.selection.head,
      pages: cards.map(stamp),
      order,
      remove_plans: drop,
      references: references.length ? references : undefined,
    });
    selection = { ...local.selection, head: saved.head };
    placements = saved.order;
    pages = [...saved.pages, ...(saved.plans ?? [])].map(fromWire);
    warnings = (saved.warnings ?? []).filter((w) => !warned.has(w));
    entries = saved.references ?? [];
  } else if (references.length) {
    entries = (
      await api<{ entries: Receipt[] }>("write_reference", {
        pages: references,
      })
    ).entries;
  }
  const savedLibrary = library.map((p) => {
    const version = entries.find((e) => e.id === p.id)!.version;
    versions.set(p.id, version);
    return { ...clean(p, false), version, loaded: true };
  });
  const frozen = !!selection.frozen;
  putCached([
    ...pages.map((p) => ({
      key: cacheKey(base.key, frozen, p.id, false),
      version: p.version,
      page: p,
    })),
    ...savedLibrary.map((p) => ({
      key: cacheKey(base.key, frozen, p.id, true),
      version: p.version,
      page: p,
    })),
  ]);
  const fresh = await remember(
    {
      ...base,
      selection,
      book: replace(base.book, pages, savedLibrary, placements, drop),
    },
    snap().checked,
  );
  // A keystroke or undo during this request belongs to the next save.
  for (const p of sending) {
    if (page(p.id) === p) touched.delete(p.id);
    else if (page(p.id)) touched.set(p.id, known(p.id));
    else if (plans.includes(p.kind)) dropped.add(p.id);
  }
  for (const id of drop) {
    dropped.delete(id);
    if (touched.has(id)) touched.set(id, undefined);
  }
  if (order === book().order) draft.orderBase = undefined;
  else if (draft.orderBase) draft.orderBase = placements;
  absorb(fresh);
  if (
    placements.some((o) => !fresh.book.pages.some((p) => p.id === o.page)) ||
    library.some(
      (p) =>
        !same(p.scopes, base.book.library.find((x) => x.id === p.id)?.scopes),
    )
  )
    await pull();
  if (warnings.length) {
    warnings.forEach((w) => warned.add(w));
    const more = warnings.length - 1;
    // Keep the way back that this replaces, since it is often the answer.
    say(
      warnings[0] + (more ? ` And ${more} more.` : ""),
      snap().past.length ? "Undo" : "",
      snap().past.length ? undo : undefined,
    );
  }
}
async function resolveRemoteConflicts(fresh: State): Promise<State> {
  const { touched } = snap().draft;
  if (!touched.size) return fresh;
  const conflictIds: string[] = [];
  for (const [id, base] of touched) {
    const remote =
      fresh.book.pages.find((p) => p.id === id) ||
      fresh.book.library.find((p) => p.id === id);
    if (
      remote &&
      remote.loaded === false &&
      (!base || base.version !== remote.version)
    ) {
      conflictIds.push(id);
    }
  }
  if (!conflictIds.length) return fresh;
  const fetched = await fetchPages(
    fresh.key,
    !!fresh.selection.frozen,
    conflictIds,
  );
  const pMap = new Map(fetched.pages.map((p) => [p.id, p]));
  const lMap = new Map(fetched.library.map((p) => [p.id, p]));
  return {
    ...fresh,
    book: {
      ...fresh.book,
      pages: fresh.book.pages.map((p) =>
        pMap.has(p.id) ? mergeHydrated(p, pMap.get(p.id)!) : p,
      ),
      library: fresh.book.library.map((p) =>
        lMap.has(p.id) ? mergeHydrated(p, lMap.get(p.id)!) : p,
      ),
    },
  };
}

async function pull() {
  const checked = Date.now();
  const key = snap().state!.key;
  const fresh = await resolveRemoteConflicts(await load(key));
  absorb(await remember(fresh, checked));
  set({ checked });
}
function absorb(fresh: State) {
  const draft = snap().draft;
  const { touched, dropped, orderBase } = draft;
  const local = snap().state!;
  const conflicts = { ...snap().conflicts };
  const combine = (theirs: Page[], mine: Page[]) => {
    const out = theirs.map((t) => {
      const m = mine.find((p) => p.id === t.id);
      if (!m || !touched.has(t.id)) {
        if (
          m &&
          m.loaded !== false &&
          t.loaded === false &&
          m.version === t.version
        ) {
          return mergeHydrated(t, m);
        }
        return t;
      }
      const base = touched.get(t.id);
      if (!base || base.version === t.version) return m;
      if (t.loaded === false) return m;
      touched.set(t.id, t);
      return mergePage(base, m, t, (id, other) => (conflicts[id] = other));
    });
    for (const m of mine)
      if (touched.has(m.id) && !theirs.some((t) => t.id === m.id)) {
        if (mine === local.book.pages) touched.set(m.id, undefined);
        out.push(m);
      }
    return out;
  };
  let order = orderBase
    ? mergeOrder(orderBase, local.book.order, fresh.book.order)
    : fresh.book.order;
  const pages = combine(fresh.book.pages, local.book.pages);
  // Someone removed a card that has unsent writing here. Put it back.
  for (const p of pages)
    if (!plans.includes(p.kind) && !order.some((o) => o.page === p.id)) {
      const old = local.book.order.find((o) => o.page === p.id);
      if (!old || !touched.has(p.id)) continue;
      const parent = order.some((o) => o.id === old.parent) ? old.parent : "";
      order = insert(order, [old], parent);
      draft.orderBase = fresh.book.order;
    }
  let book: Book = {
    types: fresh.book.types,
    order,
    pages: pages.filter(
      (p) =>
        !dropped.has(p.id) &&
        (plans.includes(p.kind) || order.some((o) => o.page === p.id)),
    ),
    library: combine(fresh.book.library, local.book.library),
    outcomes: fresh.book.outcomes,
  };
  if (orderBase) draft.orderBase = fresh.book.order;
  if (draft.orderBase) {
    // Someone may have filled the stage a new card here was meant for.
    const fits = fit(fresh.book, book, true);
    if (typeof fits !== "string") {
      order = fits.order;
      fits.pages.forEach((p) => touch(p.id));
      book = replace(book, fits.pages, [], order);
    }
  }
  if (pending()) {
    const fixed = unlink(book);
    fixed.forEach((p) => touch(p.id));
    book = replace(book, fixed, [], order);
  }
  set({ state: { ...fresh, book }, conflicts });
}
// Take in what a poll found. A save in progress reads the server itself.
function receive(fresh: State, checked: number) {
  if (active || fresh.key !== snap().state?.key) return;
  if (fresh !== snap().state) {
    void resolveRemoteConflicts(fresh).then((resolved) => {
      if (active || resolved.key !== snap().state?.key) return;
      absorb(resolved);
      set({ checked });
    });
    return;
  }
  set({ checked });
}
// Show something that was just changed outside the autosave.
async function refresh() {
  if (snap().state) await pull();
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
  const ask = () => {
    const selection = snap().state?.selection;
    return api<T>(
      op,
      selection && "head" in selection
        ? { edition: selection.id, expected: selection.head, ...args }
        : args,
    );
  };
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
  const out = await call<{ finding: string; last: number }>(op, {
    ...args,
    author: localStorage.getItem("author") || "Writer",
  });
  await pull();
  return out;
}

export const store = {
  get book() {
    return book();
  },
  page,
  hydrate,
  prefetch,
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
