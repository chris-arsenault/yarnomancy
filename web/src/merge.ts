import {
  insert,
  keepDiscoveries,
  ordered,
  planKinds as plans,
  setters,
  type Block,
  type Book,
  type Page,
  type Place,
} from "./model";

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
  const { value } = mergeFields(base, mine, theirs, ["parts", "fields"]);
  if (mine.fields || theirs.fields) {
    const fields = { ...mine.fields };
    for (const key of new Set([
      ...Object.keys(base.fields ?? {}),
      ...Object.keys(theirs.fields ?? {}),
    ])) {
      if (mine.fields?.[key] !== base.fields?.[key]) continue;
      const remote = theirs.fields?.[key];
      if (remote === undefined) delete fields[key];
      else fields[key] = remote;
    }
    value.fields = fields;
  }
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
    if (!ordered(x)) {
      out.push(x);
      return;
    }
    const parent = has(out, x.parent) ? x.parent : "";
    const next = theirs
      .slice(i + 1)
      .find((y) => y.parent === parent && out.some((z) => z.id === y.id));
    out = insert(out, [x], parent, next?.id);
  });
  return keepDiscoveries(
    out.map((x) =>
      x.parent && !has(out, x.parent) ? { ...x, parent: "" } : x,
    ),
  );
}
// Beats of a removed thread stay in the story when another thread shares them.
export function rehome(b: Book, drop: string[]): Page[] {
  const out = new Map<string, Page>();
  const at = (id: string) => out.get(id) || b.pages.find((p) => p.id === id);
  const spot = (x: Block) => b.order.findIndex((o) => o.id === x.destination);
  for (const x of b.pages
    .filter((p) => drop.includes(p.id))
    .flatMap((p) => p.parts)) {
    const id = x.threads.find((t) => !drop.includes(t) && at(t));
    if (!id) continue;
    const home = at(id)!;
    const later = home.parts.findIndex(
      (y) => spot(x) >= 0 && spot(y) > spot(x),
    );
    const parts = home.parts.slice();
    parts.splice(later < 0 ? parts.length : later, 0, {
      ...x,
      threads: x.threads.filter((t) => t !== id),
    });
    out.set(id, { ...home, parts });
  }
  return [...out.values()];
}
// Links into removed writing would make the edition invalid, so drop them in the
// same step that removes their source.
export function unlink(b: Book): Page[] {
  const allPlans = b.pages.filter((p) => plans.includes(p.kind));
  const threads = new Set(allPlans.map((p) => p.id));
  const plansLoaded = allPlans.every((p) => p.loaded !== false);
  const beats = new Set(b.pages.flatMap((p) => p.parts.map((x) => x.id)));
  const links = (x: Block): Block => {
    const lines = x.threads.filter((id) => threads.has(id));
    const because = plansLoaded
      ? x.because.filter((id) => beats.has(id))
      : x.because;
    return lines.length === x.threads.length &&
      because.length === x.because.length
      ? x
      : { ...x, threads: lines, because };
  };
  return b.pages.flatMap((p) => {
    if (p.loaded === false) return [];
    let touched = false;
    const parts = p.parts.flatMap((was) => {
      const x = links(was);
      if (x !== was) touched = true;
      if (!x.destination) return [x];
      const at = b.order.find((o) => o.id === x.destination);
      const src = at && b.pages.find((q) => q.id === at.page);
      if (!src) {
        touched = true;
        return x.kind === "slot"
          ? []
          : [{ ...x, destination: "", passages: [] }];
      }
      if (src.loaded === false) return [x];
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
export function clean(p: Page, folder: boolean): Page {
  return {
    ...p,
    // A card can be known by its section and kind. Everything else needs a name.
    title:
      p.title.trim() ||
      (p.scopes.length || folder || plans.includes(p.kind) ? "Untitled" : ""),
    links: p.links.filter((l) => l.target),
    parts: p.parts.map((b) => ({
      ...b,
      body: setters.includes(b.kind)
        ? b.body.trim() || "Untitled choice"
        : b.body,
      // Clear a dangling target if the passage an annotation attached to was removed.
      ...(b.kind === "annotation" &&
      b.passage &&
      !p.parts.some((x) => x.id === b.passage && x.kind !== "annotation")
        ? { passage: "" }
        : {}),
      // A beat's role waits until its question has been written.
      ...(b.kind === "beat" && !b.question.trim()
        ? { role: "", question: "", learner: "" }
        : {}),
      balloons: b.balloons.filter((l) => l.body.trim()),
    })),
  };
}
