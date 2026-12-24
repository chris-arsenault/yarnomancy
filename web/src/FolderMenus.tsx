import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Layers,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  children,
  afterTree,
  insert,
  move,
  ordered,
  type Book,
  type FolderType,
  type Place,
  type Stage,
} from "./model";
import { catalogNow, store } from "./store";
import { cardName, Glyph, Icon, Item, pop, shut } from "./ui";
import { addCard, KindMenu, nameOf } from "./studio";
import { isFolder, openings, typeOf, type Gap } from "./folders";

type Spot = Element | { x: number; y: number };
// Fill a stage. The stage says what kind of card it takes.
export function fillStage(
  at: Spot,
  folder: string,
  stage: Stage,
  then: (place: string) => void = () => {},
) {
  const add = (kind: string) =>
    then(addCard(kind, { parent: folder, stage: stage.id }));
  if (stage.kinds.length === 1) return add(stage.kinds[0]);
  pop(
    at,
    stage.display,
    <>
      {stage.kinds.map((k) => (
        <Item key={k} mark={<Icon kind={k} />} run={() => add(k)}>
          {cardName(k)}
        </Item>
      ))}
    </>,
  );
}
// Add to a folder: by stage when it has them, and by page kind when it does not.
export function addTo(
  at: Spot,
  where: { parent?: string; after?: string },
  then: (place: string) => void = () => {},
  act = false,
) {
  const b = store.book;
  const parent = where.after
    ? b.order.find((o) => o.id === where.after)?.parent
    : where.parent;
  if (parent && typeOf(b, parent)) {
    const free = openings(b, parent);
    return pop(
      at,
      "Add to a stage",
      free.length ? (
        <>
          {free.map((s) => (
            <Item
              key={s.id}
              icon={Plus}
              stay={s.kinds.length > 1}
              run={() => fillStage(at, parent, s, then)}
            >
              {s.display}
            </Item>
          ))}
        </>
      ) : (
        <p className="hint">Every stage has its card.</p>
      ),
    );
  }
  pop(
    at,
    "Add a page",
    <KindMenu act={act} choose={(k) => then(addCard(k, where))} />,
  );
}
export function setStage(place: string, folder: string, stage: Stage) {
  const b = store.book;
  const o = b.order.find((x) => x.id === place);
  const p = o && store.page(o.page);
  if (!p) return;
  if (!stage.kinds.includes(p.kind))
    return store.fail(
      Error(
        `${stage.display} takes ${stage.kinds.map(cardName).join(" or ")}, not ${cardName(p.kind)}.`,
      ),
    );
  store.edit("Moved to " + stage.display, {
    order: move(b.order, place, folder).map((x) =>
      x.id === place ? { ...x, stage: stage.id } : x,
    ),
  });
}
export function stageMenu(at: Spot, place: string) {
  const b = store.book;
  const o = b.order.find((x) => x.id === place)!;
  const { kind } = store.page(o.page)!;
  const free = openings(b, o.parent, kind);
  pop(
    at,
    "Move to a stage",
    <>
      {typeOf(b, o.parent)!
        .stages.filter((s) => s.id === o.stage || free.includes(s))
        .map((s) => (
          <Item
            key={s.id}
            icon={Layers}
            on={s.id === o.stage}
            run={() => s.id !== o.stage && setStage(place, o.parent, s)}
          >
            {s.display}
          </Item>
        ))}
    </>,
  );
}
// A stage nobody has written yet.
export const GapButton = ({
  gap: { folder, stage },
  className,
  then,
}: {
  gap: Gap;
  className: string;
  then: (place: string) => void;
}) => (
  <button
    className={className}
    aria-label={
      "Write " + store.page(folder.page)?.title + ": " + stage.display
    }
    data-tip={stage.kinds.map(cardName).join(" or ")}
    onClick={(e) => fillStage(e.currentTarget, folder.id, stage, then)}
  >
    <Plus aria-hidden />
    {stage.display}
  </button>
);
export function typeMenu(at: Spot, place: string) {
  const b = store.book;
  const p = store.page(b.order.find((o) => o.id === place)!.page)!;
  pop(
    at,
    "Folder type",
    <>
      <Item
        on={p.kind === "Sequence"}
        icon={FolderOpen}
        run={() => {
          store.edit("Made a plain folder", {
            pages: [{ ...p, kind: "Sequence", fields: undefined }],
            order: b.order.map((o) =>
              o.parent === place ? { ...o, stage: undefined } : o,
            ),
          });
        }}
      >
        No stages
      </Item>
      {b.types.map((t) => (
        <Item
          key={t.name}
          stay
          on={p.kind === t.name}
          icon={FolderOpen}
          run={() =>
            p.kind !== t.name &&
            pop(at, "Use as " + t.name, <Assign place={place} type={t} />)
          }
        >
          {t.name}
        </Item>
      ))}
      <hr />
      <Item stay icon={Pencil} run={() => typesMenu(at)}>
        Edit folder types…
      </Item>
    </>,
  );
}
// What has to go somewhere. A plain folder inside gives way to the stages, so its
// pages are listed, along with its condition.
function loose(b: Book, folder: string, t: FolderType, guard = ""): Place[] {
  return b.order
    .filter((o) => o.parent === folder)
    .flatMap((o) => {
      const p = b.pages.find((x) => x.id === o.page)!;
      const both = [guard, o.guard].filter(Boolean).join(" ");
      return isFolder(b, p) && !t.stages.some((s) => s.kinds.includes(p.kind))
        ? loose(b, o.id, t, both)
        : [{ ...o, guard: both }];
    });
}
function Assign({ place, type }: { place: string; type: FolderType }) {
  const b = store.book;
  const folder = b.order.find((o) => o.id === place)!;
  const p = store.page(folder.page)!;
  const list = loose(b, place, type);
  const [to, set] = useState<Record<string, string>>({});
  const unset = list.filter((o) => to[o.id] === undefined);
  const taken = (s: Stage, but: string) =>
    !s.many && list.some((o) => o.id !== but && to[o.id] === s.id);
  const apply = () => {
    const inside = new Set(children(b.order, place).map((o) => o.id));
    const discoveries = b.order.filter(
      (o) => !ordered(o) && inside.has(o.parent),
    );
    discoveries.forEach((o) => inside.add(o.id));
    const kept = list.flatMap((o) => children(b.order, o.id));
    let order = b.order.filter((o) => o.id === place || !inside.has(o.id));
    const put = (o: Place, parent: string, stage?: string, before = "") => {
      const tree = kept.filter((x) =>
        children(b.order, o.id).some((y) => y.id === x.id),
      );
      const group = [{ ...o, parent, stage }, ...tree.slice(1)];
      order = ordered(o)
        ? insert(order, group, parent, before)
        : [...order, ...group];
    };
    for (const o of list) if (to[o.id]) put(o, place, to[o.id]);
    const next = afterTree(order, place);
    for (const o of list) if (!to[o.id]) put(o, folder.parent, undefined, next);
    if (
      store.edit("Made " + p.title + " a " + type.name, {
        pages: [{ ...p, kind: type.name }],
        order,
      })
    )
      shut();
  };
  return (
    <form
      className="kind-form assign"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <strong>
        Use {p.title} as a {type.name}
      </strong>
      {list.map((o) => {
        const c = b.pages.find((x) => x.id === o.page)!;
        const can = type.stages.filter((s) => s.kinds.includes(c.kind));
        return (
          <label key={o.id}>
            <span>
              <Icon kind={c.kind} /> {nameOf(c, b)}
            </span>
            <select
              required
              value={to[o.id] ?? "?"}
              onChange={(e) => set({ ...to, [o.id]: e.target.value })}
            >
              <option value="?" disabled>
                Choose a stage
              </option>
              {can.map((s) => (
                <option key={s.id} value={s.id} disabled={taken(s, o.id)}>
                  {s.display}
                </option>
              ))}
              <option value="">Move out, after this folder</option>
            </select>
          </label>
        );
      })}
      {list.length > 0 && (
        <small>
          A stage that holds one card names it. Its old title moves to the
          card’s notes. Plain folders inside are replaced by the stages.
        </small>
      )}
      <button disabled={unset.length > 0}>Use as {type.name}</button>
    </form>
  );
}
export function typesMenu(at: Spot) {
  const { types } = store.book;
  const edit = (t?: FolderType) =>
    pop(at, t ? "Edit " + t.name : "New folder type", <TypeForm was={t} />);
  pop(
    at,
    "Folder types",
    <>
      {types.map((t) => (
        <Item key={t.name} stay icon={FolderOpen} run={() => edit(t)}>
          {t.name}
        </Item>
      ))}
      {types.length > 0 && <hr />}
      <Item stay icon={Plus} run={() => edit()}>
        New folder type…
      </Item>
    </>,
  );
}
const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
// A new stage gets its ID from its name when it is saved, and then keeps it.
type Row = Omit<Stage, "id"> & { id: string; key: number };
let keys = 0;
function TypeForm({ was }: { was?: FolderType }) {
  const [error, fail] = useState("");
  const [pending, saving] = useState(false);
  const [name, setName] = useState(was?.name ?? "");
  const [fields, setFields] = useState((was?.fields ?? []).join(", "));
  const [rows, setRows] = useState<Row[]>(() =>
    (was?.stages ?? [{ id: "", display: "", kinds: [], many: false }]).map(
      (s) => ({ ...s, key: ++keys }),
    ),
  );
  const book = store.book;
  const kinds = [
    ...catalogNow().formats.map((f) => f.kind),
    ...book.types.map((t) => t.name),
  ];
  const set = (key: number, change: Partial<Row>) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const shift = (i: number, by: number) => {
    const next = rows.slice();
    const [r] = next.splice(i, 1);
    next.splice(i + by, 0, r);
    setRows(next);
  };
  const used = was && book.pages.some((p) => p.kind === was.name);
  const send = async (change: object) => {
    saving(true);
    fail("");
    try {
      await store.call("define_folder_type", { name: name.trim(), ...change });
      await store.refresh();
      store.say("Saved " + name.trim());
      shut();
    } catch (x) {
      store.clearError();
      fail(x instanceof Error ? x.message : String(x));
      saving(false);
    }
  };
  return (
    <form
      className="kind-form folder-type"
      onSubmit={(e) => {
        e.preventDefault();
        const ids = new Set(rows.map((r) => r.id));
        const stages = rows.map(({ id: was, display, kinds, many }) => {
          let id = was;
          for (let n = 1; !id; n++) {
            const want = (slug(display) || "stage") + (n > 1 ? "-" + n : "");
            if (!ids.has(want)) ids.add((id = want));
          }
          return { id, display: display.trim(), kinds, many };
        });
        void send({
          stages,
          fields: fields
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
        });
      }}
    >
      <strong>{was ? was.name : "New folder type"}</strong>
      {!was && (
        <label>
          Name
          <input
            required
            value={name}
            placeholder="Level, chapter, issue"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <label>
        Text fields
        <input
          value={fields}
          placeholder="Separate labels with commas"
          onChange={(e) => setFields(e.target.value)}
        />
      </label>
      <ol>
        {rows.map((r, i) => (
          <li key={r.key}>
            <div className="line">
              <input
                required
                aria-label={"Stage " + (i + 1)}
                placeholder="Stage name"
                value={r.display}
                onChange={(e) => set(r.key, { display: e.target.value })}
              />
              <Glyph
                icon={ArrowUp}
                tip="Move earlier"
                disabled={!i}
                run={() => shift(i, -1)}
              />
              <Glyph
                icon={ArrowDown}
                tip="Move later"
                disabled={i === rows.length - 1}
                run={() => shift(i, 1)}
              />
              <Glyph
                icon={Trash2}
                tip="Remove stage"
                disabled={rows.length === 1}
                run={() => setRows(rows.filter((x) => x !== r))}
              />
            </div>
            <div className="takes">
              {r.kinds.map((k) => (
                <button
                  type="button"
                  className="chip"
                  key={k}
                  aria-label={"Remove " + cardName(k)}
                  onClick={() =>
                    set(r.key, { kinds: r.kinds.filter((x) => x !== k) })
                  }
                >
                  {k === "Sequence" ? "Plain folder" : cardName(k)}
                  <X aria-hidden />
                </button>
              ))}
              <select
                aria-label={"Kinds for stage " + (i + 1)}
                required={!r.kinds.length}
                value=""
                onChange={(e) =>
                  set(r.key, { kinds: [...r.kinds, e.target.value] })
                }
              >
                <option value="" disabled>
                  {r.kinds.length ? "Or…" : "Takes…"}
                </option>
                {kinds
                  .filter((k) => !r.kinds.includes(k))
                  .map((k) => (
                    <option key={k} value={k}>
                      {k === "Sequence" ? "Plain folder" : cardName(k)}
                    </option>
                  ))}
              </select>
              <label className="many">
                <input
                  type="checkbox"
                  checked={r.many}
                  onChange={(e) => set(r.key, { many: e.target.checked })}
                />
                Several cards
              </label>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="quiet"
        onClick={() =>
          setRows([
            ...rows,
            { id: "", display: "", kinds: [], many: false, key: ++keys },
          ])
        }
      >
        <Plus aria-hidden /> Add stage
      </button>
      {error && <span role="alert">{error}</span>}
      <button disabled={pending}>
        {was ? "Save for every " + was.name : "Create folder type"}
      </button>
      {was && !used && (
        <button
          type="button"
          className="quiet"
          disabled={pending}
          onClick={() => void send({ remove: true })}
        >
          <Trash2 aria-hidden /> Delete folder type
        </button>
      )}
    </form>
  );
}
