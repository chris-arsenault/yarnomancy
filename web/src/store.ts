import { useSyncExternalStore } from "react";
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
  type World,
} from "./model";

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
  cat?: Catalog;
  state?: State;
  loading: boolean;
  saving: boolean;
  dirty: boolean;
  error: string;
  said: string;
  // A way back, shown beside what was said.
  offer?: { said: string; label: string; run: () => void };
  undo: string;
  redo: string;
  conflicts: Record<string, Block>;
};
const plans = ["Arc", "Thread", "Event", "Experience"];
export const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

function mergeFields<T extends object>(
  base: T,
  mine: T,
  theirs: T,
  skip: string[] = [],
): { value: T; clash: string[] } {
  const value = { ...mine };
  const clash: string[] = [];
  for (const k of Object.keys(theirs) as (keyof T)[]) {
    if (skip.includes(k as string) || same(mine[k], theirs[k])) continue;
    if (same(base[k], mine[k])) value[k] = theirs[k];
    else if (!same(base[k], theirs[k])) clash.push(k as string);
  }
  return { value, clash };
}
// Both sides may edit a card at once. Combine by passage and by field. Where the
// same words changed twice, keep `mine` and report the other version.
export function mergePage(
  base: Page,
  mine: Page,
  theirs: Page,
  clash: (id: string, other: Block) => void = () => {},
): Page {
  const { value } = mergeFields(base, mine, theirs, ["parts"]);
  const find = (p: Page, id: string) => p.parts.find((b) => b.id === id);
  const ids = (p: Page) => p.parts.map((b) => b.id);
  const reordered = !same(ids(base), ids(mine));
  const lead = reordered ? mine : theirs;
  const follow = reordered ? theirs : mine;
  const parts: Block[] = [];
  const resolve = (id: string) => {
    const b = find(base, id),
      m = find(mine, id),
      t = find(theirs, id);
    if (m && t) {
      const r = mergeFields(b || t, m, t);
      if (r.clash.length) clash(id, t);
      parts.push(r.value);
    } else if (!b) parts.push((m || t)!);
    else if (m && !same(m, b)) parts.push(m);
    else if (t && !same(t, b)) parts.push(t);
  };
  for (const id of ids(lead)) resolve(id);
  follow.parts.forEach((x, i) => {
    if (find(lead, x.id)) return;
    const n = parts.length;
    resolve(x.id);
    if (parts.length === n) return;
    const [added] = parts.splice(n, 1);
    const prior = follow.parts
      .slice(0, i)
      .reverse()
      .find((y) => parts.some((z) => z.id === y.id));
    parts.splice(
      prior ? parts.findIndex((z) => z.id === prior.id) + 1 : 0,
      0,
      added,
    );
  });
  return { ...value, version: theirs.version, parts };
}
export function mergeOrder(base: Place[], mine: Place[], theirs: Place[]) {
  const has = (o: Place[], id: string) => o.some((x) => x.id === id);
  let out = mine.filter((x) => has(theirs, x.id) || !has(base, x.id));
  theirs.forEach((x, i) => {
    if (has(base, x.id) || has(out, x.id)) return;
    const parent = has(out, x.parent) ? x.parent : "";
    const next = theirs
      .slice(i + 1)
      .find((y) => y.parent === parent && out.some((z) => z.id === y.id));
    out = insert(out, [x], parent, next?.id);
  });
  return out.map((x) =>
    x.parent && !has(out, x.parent) ? { ...x, parent: "" } : x,
  );
}
// Links into removed writing would make the edition invalid, so drop them in the
// same step that removes their source.
function unlink(b: Book): Page[] {
  return b.pages.flatMap((p) => {
    let touched = false;
    const parts = p.parts.flatMap((x) => {
      if (!x.destination) return [x];
      const at = b.order.find((o) => o.id === x.destination);
      const src = at && b.pages.find((q) => q.id === at.page);
      if (!src) {
        touched = true;
        return x.kind === "slot"
          ? []
          : [{ ...x, destination: "", passages: [] }];
      }
      const kept = x.passages.filter((id) =>
        src.parts.some((q) => q.id === id),
      );
      if (kept.length === x.passages.length) return [x];
      touched = true;
      return x.kind === "slot" && !kept.length
        ? []
        : [{ ...x, passages: kept }];
    });
    return touched ? [{ ...p, parts }] : [];
  });
}
// The server refuses half-made pieces. Hold them back until they have content.
function clean(p: Page): Page {
  return {
    ...p,
    title: p.title.trim() || "Untitled",
    links: p.links.filter((l) => l.target),
    parts: p.parts.map((b) => ({
      ...b,
      body: b.kind === "option" ? b.body.trim() || "Untitled choice" : b.body,
      balloons: b.balloons.filter((l) => l.body.trim()),
    })),
  };
}

// A world can be open without a manuscript. It behaves like an edition that has
// knowledge but no scenes, under the ID "world/ID".
export const worldKey = (id: string) => "world/" + id;
async function load(id: string): Promise<State> {
  if (!id.startsWith(worldKey("")))
    return api<State>("read_edition", { edition: id });
  const world = id.slice(worldKey("").length);
  const found = await api<{ world: World; library: Page[] }>("read_world", {
    world,
  });
  return {
    edition: {
      id,
      head: 0,
      product: "",
      title: "",
      name: "",
      context: [],
      frozen: false,
      removed: false,
      world,
      world_title: found.world.title,
    },
    book: { order: [], pages: [], library: found.library },
    at: 0,
    findings: [],
  };
}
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
export class Store {
  private snap: Snap = {
    loading: true,
    saving: false,
    dirty: false,
    error: "",
    said: "",
    undo: "",
    redo: "",
    conflicts: {},
  };
  private subs = new Set<() => void>();
  private server?: State;
  private touched = new Set<string>();
  private orderTouched = false;
  private dropped = new Set<string>();
  private past: Step[] = [];
  private future: Step[] = [];
  private timer = 0;
  private stash = 0;
  private active?: Promise<void>;
  private epoch = 0;
  // Entries moved out of this world or manuscript leave the library, but undo
  // can still bring them back.
  private saved = new Map<string, number>();

  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  };
  get = () => this.snap;
  private set(change: Partial<Snap>) {
    this.snap = {
      ...this.snap,
      ...change,
      dirty: this.pending(),
      undo: this.past.at(-1)?.label || "",
      redo: this.future.at(-1)?.label || "",
    };
    this.subs.forEach((f) => f());
  }
  private pending() {
    return !!this.touched.size || this.orderTouched || !!this.dropped.size;
  }
  get book() {
    return this.snap.state!.book;
  }
  page(id: string) {
    return (
      this.book.pages.find((p) => p.id === id) ||
      this.book.library.find((p) => p.id === id)
    );
  }
  fail(x: unknown) {
    // Browsers report a lost connection as a TypeError with their own wording.
    const lost =
      x instanceof TypeError && /fetch|network|load/i.test(x.message);
    this.set({
      error: lost
        ? "Can’t reach the studio. Your changes are kept in this browser."
        : x instanceof Error
          ? x.message
          : String(x),
    });
  }
  say(said: string, label = "", run?: () => void) {
    this.set({ said, offer: run && { said, label, run } });
  }
  clearError() {
    this.set({ error: "" });
  }

  async open(id?: string) {
    if (this.server) await this.flush();
    if (this.pending()) return;
    this.set({ loading: true, error: "" });
    try {
      const cat = await api<Catalog>("studio");
      const key = id || localStorage.getItem("edition");
      const at = whereToOpen(cat, key);
      const state = at ? await load(at) : undefined;
      if (state) {
        localStorage.setItem("edition", at);
        localStorage.setItem("last/" + state.edition.world, at);
      }
      this.epoch++;
      this.server = state;
      this.past = [];
      this.future = [];
      this.set({ cat, state, loading: false, said: "", conflicts: {} });
      this.recover();
    } catch (x) {
      this.set({ loading: false });
      this.fail(x);
      throw x;
    }
  }
  async catalog() {
    this.set({ cat: await api<Catalog>("studio") });
  }

  edit(label: string, change: Change, key = "") {
    const s = this.snap.state;
    if (!s || s.edition.frozen) return;
    const last = this.past.at(-1);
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
    let next = this.replace(s.book, pages, lib, order, change.drop);
    if (change.order || removes) {
      const fixed = unlink(next);
      pages = [
        ...pages.filter((p) => !fixed.some((f) => f.id === p.id)),
        ...fixed,
      ];
      next = this.replace(next, fixed, [], order);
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
      this.touched.add(p.id);
      this.dropped.delete(p.id);
    }
    for (const p of s.book.pages)
      if (!next.pages.some((x) => x.id === p.id)) {
        if (!step.before.has(p.id)) step.before.set(p.id, p);
        step.after.set(p.id, undefined);
        this.touched.delete(p.id);
        if (plans.includes(p.kind) && this.known(p.id)) this.dropped.add(p.id);
      }
    if (change.order) {
      step.order = {
        before: step.order?.before || s.book.order,
        after: change.order,
      };
      this.orderTouched = true;
    }
    if (!join) this.past = [...this.past.slice(-199), step];
    this.future = [];
    this.set({ state: { ...s, book: next }, said: key ? "" : label });
    this.later();
  }
  private known(id: string) {
    const b = this.server?.book;
    return (
      b?.pages.find((p) => p.id === id) || b?.library.find((p) => p.id === id)
    );
  }
  private replace(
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
  patch(id: string, fn: (p: Page) => Page, label: string, key = "") {
    const p = this.page(id);
    if (!p) return;
    const next = fn(p);
    if (next === p) return;
    const lib = this.book.library.includes(p);
    this.edit(label, lib ? { library: [next] } : { pages: [next] }, key);
  }
  part(
    id: string,
    part: string,
    change: Partial<Block>,
    label: string,
    key = "",
  ) {
    this.patch(
      id,
      (p) => ({
        ...p,
        parts: p.parts.map((b) => (b.id === part ? { ...b, ...change } : b)),
      }),
      label,
      key,
    );
  }
  private travel(from: Step[], to: Step[], back: boolean) {
    const step = from.at(-1);
    const s = this.snap.state;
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
        now = this.page(id);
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
    this.edit(step.label, { pages, library, drop, order: step.order && order });
    this.past = back ? from : to;
    this.future = back ? to : from;
    this.set({ said: (back ? "Undid: " : "Redid: ") + step.label });
  }
  undo = () => this.travel([...this.past], [...this.future], true);
  redo = () => this.travel([...this.future], [...this.past], false);

  private draftKey() {
    return "unsaved/" + this.server?.edition.id;
  }
  private later() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 1200);
    clearTimeout(this.stash);
    this.stash = window.setTimeout(this.keep, 250);
  }
  // Keep unsent writing on this computer until the server has it.
  keep = () => {
    if (!this.server || !this.snap.state) return;
    if (!this.pending()) return localStorage.removeItem(this.draftKey());
    const pairs = [...this.touched].flatMap((id) => {
      const mine = this.page(id);
      return mine ? [{ base: this.known(id), mine }] : [];
    });
    try {
      localStorage.setItem(
        this.draftKey(),
        JSON.stringify({
          pairs,
          order: this.orderTouched && {
            base: this.server.book.order,
            mine: this.book.order,
          },
        }),
      );
    } catch {
      // Storage is full or blocked. The normal save continues.
    }
  };
  private recover() {
    const text = localStorage.getItem(this.draftKey());
    if (!text || !this.snap.state || this.snap.state.edition.frozen) return;
    try {
      const draft = JSON.parse(text) as {
        pairs: { base?: Page; mine: Page }[];
        order: false | { base: Place[]; mine: Place[] };
      };
      const b = this.book;
      const order = draft.order
        ? mergeOrder(draft.order.base, draft.order.mine, b.order)
        : undefined;
      const pages: Page[] = [],
        library: Page[] = [];
      for (const { base, mine } of draft.pairs) {
        const now = this.page(mine.id);
        const value = base && now ? mergePage(base, mine, now) : mine;
        if (now ? b.library.includes(now) : mine.scopes.length)
          library.push(value);
        else pages.push(value);
      }
      this.edit("Recovered unsaved writing", { pages, library, order });
    } catch {
      localStorage.removeItem(this.draftKey());
    }
  }

  async flush() {
    clearTimeout(this.timer);
    while (this.active) await this.active;
    if (!this.pending() || !this.server) return;
    this.active = this.send().finally(() => {
      this.active = undefined;
    });
    await this.active;
    this.keep();
    if (this.pending() && !this.snap.error) this.later();
  }
  private async send() {
    this.epoch++;
    this.set({ saving: true, error: "" });
    for (let tries = 0; ; tries++) {
      try {
        await this.push();
        break;
      } catch (first) {
        let x = first;
        if (tries < 3 && /changed|Relink/.test(String(x))) {
          try {
            await this.pull();
            continue;
          } catch (y) {
            x = y;
          }
        }
        this.set({ saving: false });
        this.fail(x);
        // Connection failures heal by themselves. Refusals need an edit first.
        if (x instanceof TypeError)
          this.timer = window.setTimeout(() => void this.flush(), 8000);
        return;
      }
    }
    this.set({ saving: false });
  }
  private async push() {
    const server = this.server!;
    const edition = server.edition.id;
    const stamp = (p: Page) => ({
      ...clean(p),
      version: this.known(p.id)?.version || this.saved.get(p.id) || 0,
    });
    const settle = (sent: Page, version: number) => {
      const now = this.page(sent.id);
      if (now === sent) this.touched.delete(sent.id);
      this.saved.set(sent.id, version);
      const saved = { ...sent, version };
      const put = (list: Page[]) =>
        list.some((p) => p.id === sent.id)
          ? list.map((p) => (p.id === sent.id ? saved : p))
          : [...list, saved];
      const lib = this.book.library.some((p) => p.id === sent.id);
      const b = this.server!.book;
      this.server = {
        ...this.server!,
        book: lib
          ? { ...b, library: put(b.library) }
          : { ...b, pages: put(b.pages) },
      };
    };
    const sending = [...this.touched].flatMap((id) => this.page(id) || []);
    for (const p of sending.filter((p) => this.book.library.includes(p))) {
      const saved = await api<Page>("write_reference", { page: stamp(p) });
      settle(p, saved.version);
    }
    const pages = sending.filter(
      (p) =>
        this.book.pages.some((x) => x.id === p.id) && !this.dropped.has(p.id),
    );
    const order = this.orderTouched ? this.book.order : undefined;
    if (pages.length || order) {
      const saved = await api<{ head: number; order: Place[] }>(
        "arrange_storyboard",
        {
          edition,
          expected: this.server!.edition.head,
          pages: pages.map(stamp),
          order,
          summary: pages.length
            ? pages
                .slice(0, 3)
                .map((p) => p.title || "Untitled")
                .join(", ")
            : this.past.at(-1)?.label || "Arranged the storyboard",
        },
      );
      for (const p of pages) settle(p, saved.head);
      if (order === this.book.order) this.orderTouched = false;
      this.advance(saved.head, saved.order);
    }
    for (const id of this.dropped) {
      const saved = await api<{ head: number; order: Place[] }>("remove_plan", {
        edition,
        expected: this.server!.edition.head,
        page_id: id,
      }).catch((x) => {
        if (/Select a story/.test(String(x))) return undefined;
        throw x;
      });
      if (saved) this.advance(saved.head, saved.order);
      this.dropped.delete(id);
    }
    // Adopt saved versions, but leave anything typed during the save alone.
    const s = this.snap.state!;
    const adopt = (p: Page) =>
      this.touched.has(p.id) ? p : this.known(p.id) || p;
    this.set({
      state: {
        ...s,
        edition: this.server!.edition,
        book: {
          ...s.book,
          pages: s.book.pages.map(adopt),
          library: s.book.library.map(adopt),
        },
      },
    });
    const missing = this.server!.book.order.some(
      (o) => !this.server!.book.pages.some((p) => p.id === o.page),
    );
    if (missing) await this.pull();
  }
  private advance(head: number, order: Place[]) {
    const v = this.server!;
    this.server = {
      ...v,
      at: head,
      edition: { ...v.edition, head },
      book: {
        ...v.book,
        order,
        pages: v.book.pages.filter(
          (p) =>
            (plans.includes(p.kind) && !this.dropped.has(p.id)) ||
            order.some((o) => o.page === p.id),
        ),
      },
    };
  }
  private async pull() {
    this.absorb(await load(this.server!.edition.id));
  }
  private absorb(fresh: State) {
    const was = this.server!,
      local = this.snap.state!;
    const conflicts = { ...this.snap.conflicts };
    const combine = (theirs: Page[], old: Page[], mine: Page[]) => {
      const out = theirs.map((t) => {
        const m = mine.find((p) => p.id === t.id);
        if (!m) return t;
        if (!this.touched.has(t.id))
          return m.version === t.version && same(m, t) ? m : t;
        const base = old.find((p) => p.id === t.id);
        if (!base || base.version === t.version) return m;
        return mergePage(base, m, t, (id, other) => (conflicts[id] = other));
      });
      for (const m of mine)
        if (this.touched.has(m.id) && !theirs.some((t) => t.id === m.id))
          out.push(m);
      return out;
    };
    let order = this.orderTouched
      ? mergeOrder(was.book.order, local.book.order, fresh.book.order)
      : fresh.book.order;
    const pages = combine(fresh.book.pages, was.book.pages, local.book.pages);
    // Someone removed a card that has unsent writing here. Put it back.
    for (const p of pages)
      if (!plans.includes(p.kind) && !order.some((o) => o.page === p.id)) {
        const old = local.book.order.find((o) => o.page === p.id);
        if (!old || !this.touched.has(p.id)) continue;
        const parent = order.some((o) => o.id === old.parent) ? old.parent : "";
        order = insert(order, [old], parent);
        this.orderTouched = true;
      }
    let book: Book = {
      order,
      pages: pages.filter(
        (p) =>
          !this.dropped.has(p.id) &&
          (plans.includes(p.kind) || order.some((o) => o.page === p.id)),
      ),
      library: combine(
        fresh.book.library,
        was.book.library,
        local.book.library,
      ),
    };
    this.server = fresh;
    if (this.pending()) {
      const fixed = unlink(book);
      fixed.forEach((p) => this.touched.add(p.id));
      book = this.replace(book, fixed, [], order);
    }
    this.set({ state: { ...fresh, book }, conflicts });
  }
  // Pick up work saved by agents and other writers.
  async refresh() {
    if (this.active || !this.server) return;
    const epoch = this.epoch;
    const fresh = await load(this.server.edition.id).catch(() => undefined);
    if (!fresh || epoch !== this.epoch || this.active || !this.server) return;
    if (this.server.edition.id !== fresh.edition.id) return;
    const v = this.server;
    const stamp = (s: State) =>
      JSON.stringify([
        s.edition.frozen,
        s.edition.title,
        s.edition.world_title,
        s.edition.world,
        s.findings,
        s.book.order,
        [...s.book.pages, ...s.book.library]
          .map((p) => p.id + p.version)
          .sort(),
      ]);
    if (stamp(v) !== stamp(fresh)) this.absorb(fresh);
  }
  settleConflict(page: string, id: string, theirs: boolean) {
    const other = this.snap.conflicts[id];
    const conflicts = { ...this.snap.conflicts };
    delete conflicts[id];
    this.set({ conflicts });
    if (theirs && other) this.part(page, id, other, "Used the other version");
  }
  // Discussion and version operations go straight to the server.
  async call<T>(op: string, args: Record<string, unknown> = {}) {
    await this.flush();
    if (this.pending()) throw Error("Save your writing first.");
    try {
      const out = await api<T>(op, {
        edition: this.server!.edition.id,
        expected: this.server!.edition.head,
        ...args,
      });
      this.epoch++;
      return out;
    } catch (x) {
      this.fail(x);
      throw x;
    }
  }
  async discuss(op: string, args: Record<string, unknown>) {
    const out = await this.call<{ finding: string; last: number }>(op, args);
    await this.pull();
    return out;
  }
}
export const store = new Store();
export const useStudio = () => useSyncExternalStore(store.subscribe, store.get);
export const line = (speaker: string, body = ""): Block => ({
  ...block("line", body),
  speaker,
});
