import {
  children,
  move,
  ordered,
  type Book,
  type FolderType,
  type Page,
  type Place,
  type Stage,
} from "./model";

// An edition says what its folders are made of. A typed folder has stages, and what
// fills a stage is known by the folder and the stage. The server has the same rules.
const cardOf = (b: Book, o?: Place) =>
  o && b.pages.find((p) => p.id === o.page);
export const isFolder = (b: Book, p?: Page) =>
  !!p && (p.kind === "Sequence" || b.types.some((t) => t.name === p.kind));
export const typeOf = (b: Book, folder?: string): FolderType | undefined => {
  if (!folder || !b.types.length) return;
  const kind = cardOf(
    b,
    b.order.find((o) => o.id === folder),
  )?.kind;
  return b.types.find((t) => t.name === kind);
};
export const stageOf = (b: Book, o?: Place): Stage | undefined =>
  o?.stage
    ? typeOf(b, o.parent)?.stages.find((s) => s.id === o.stage)
    : undefined;
export const filled = (b: Book, folder: string, stage: string) =>
  b.order.filter((o) => o.parent === folder && o.stage === stage);
// Stages that can take another card, of any kind or of one.
export const openings = (b: Book, folder: string, kind = "") =>
  (typeOf(b, folder)?.stages ?? []).filter(
    (s) =>
      (!kind || s.kinds.includes(kind)) &&
      (s.many || !filled(b, folder, s.id).length),
  );
// Whether there is more to add than the gaps already shown.
export const roomy = (b: Book, folder: string) =>
  !typeOf(b, folder) ||
  openings(b, folder).some((s) => filled(b, folder, s.id).length > 0);
// A stage that holds one card names it, so the card has no title.
export const locked = (b: Book, p: Page) =>
  !isFolder(b, p) &&
  b.order.some((o) => o.page === p.id && stageOf(b, o)?.many === false);

// Give everything in a typed folder a stage, in the order of the stages. What stayed
// where it was keeps its stage. When a folder has no room, returns why not, or with
// spill moves the card out of it.
export function fit(
  was: Book,
  next: Book,
  spill = false,
): { order: Place[]; pages: Page[] } | string {
  if (!next.types.length && !next.order.some((o) => o.stage)) {
    return { order: next.order, pages: [] };
  }
  const old = new Map(was.order.map((o) => [o.id, o]));
  const taken = new Set<string>();
  const stages = new Map<string, string>();
  const stayed = (o: Place) => {
    const before = old.get(o.id);
    return before?.parent === o.parent && before.stage === o.stage;
  };
  const claim = (o: Place, stage?: Stage) => {
    const kind = cardOf(next, o)?.kind ?? "";
    const spot = o.parent + " " + stage?.id;
    if (!stage?.kinds.includes(kind) || (!stage.many && taken.has(spot)))
      return false;
    taken.add(spot);
    stages.set(o.id, stage.id);
    return true;
  };
  const typed = next.order.filter((o) => typeOf(next, o.parent));
  const asked = (o: Place) =>
    typeOf(next, o.parent)!.stages.find((s) => s.id === o.stage);
  const later = [
    ...typed.filter(stayed),
    ...typed.filter((o) => !stayed(o)),
  ].filter((o) => !claim(o, asked(o)));
  for (const o of later) {
    const t = typeOf(next, o.parent)!;
    if (t.stages.some((s) => claim(o, s))) continue;
    if (spill)
      return fit(was, { ...next, order: move(next.order, o.id, "") }, true);
    const card = cardOf(next, o);
    const folder = cardOf(
      next,
      next.order.find((x) => x.id === o.parent),
    );
    return `${folder?.title} has no free stage for ${card?.title ? "“" + card.title + "”" : "this"}. Its stages: ${t.stages.map((s) => s.display).join(", ")}.`;
  }
  let order = next.order.map((o) => {
    const { stage, ...rest } = o;
    const now = stages.get(o.id);
    return stage === now ? o : now ? { ...rest, stage: now } : rest;
  });
  for (const folder of next.order) {
    const t = typeOf(next, folder.id);
    if (!t) continue;
    const tree = children(order, folder.id);
    const peers = tree.filter((o) => o.parent === folder.id && ordered(o));
    const rank = (o: Place) => t.stages.findIndex((s) => s.id === o.stage);
    if (!peers.some((o, i) => i && rank(peers[i - 1]) > rank(o))) continue;
    const runs = peers
      .sort((a, b) => rank(a) - rank(b))
      .flatMap((o) => children(order, o.id));
    const moved = new Set(runs);
    const at = order.findIndex((o) => o.id === folder.id);
    order = [
      ...order.slice(0, at + 1),
      ...runs,
      ...order.slice(at + 1).filter((o) => !moved.has(o)),
    ];
  }
  // A title that gives way to its stage is kept in the private notes.
  const settled = { ...next, order };
  const named = next.pages
    .filter((p) => p.title.trim() && locked(settled, p))
    .map((p) => ({
      ...p,
      title: "",
      notes: ["Earlier title: " + p.title.trim(), p.notes]
        .filter(Boolean)
        .join("\n\n"),
    }));
  // A card that leaves the stage that named it takes that name along.
  const freed = next.pages.flatMap((p) => {
    const o = was.order.find((x) => x.page === p.id);
    const stage = stageOf(was, o);
    const now = order.find((x) => x.page === p.id);
    if (!stage || stage.many || !now || p.title.trim() || locked(settled, p))
      return [];
    const folder = cardOf(
      was,
      was.order.find((x) => x.id === o!.parent),
    )!.title;
    const title =
      now.parent === o!.parent ? stage.display : folder + ": " + stage.display;
    return [{ ...p, title }];
  });
  return { order, pages: [...named, ...freed] };
}
// What is directly in a folder, with the stages nobody has written yet. A stage can
// hold discoveries, which are outside story order.
export type Gap = { folder: Place; stage: Stage };
export function contents(b: Book, folder: Place): (Place | Gap)[] {
  const t = typeOf(b, folder.id);
  if (!t) return b.order.filter((o) => ordered(o) && o.parent === folder.id);
  return t.stages.flatMap((stage): (Place | Gap)[] => {
    const held = filled(b, folder.id, stage.id);
    return held.length ? held : [{ folder, stage }];
  });
}
// The whole story with each discovery under the folder it belongs to. The saved order
// keeps discoveries at the end.
export function outline(b: Book): Place[] {
  const down = (o: Place): Place[] => [
    o,
    ...(isFolder(b, cardOf(b, o))
      ? typeOf(b, o.id)
        ? contents(b, o).filter((x): x is Place => !("folder" in x))
        : b.order
            .filter((x) => x.parent === o.id)
            .sort((x, y) => Number(ordered(y)) - Number(ordered(x)))
      : []
    ).flatMap(down),
  ];
  return b.order.filter((o) => !o.parent).flatMap(down);
}
