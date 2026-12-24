import { useRef, useState, type PointerEvent } from "react";
import {
  Captions,
  Columns2,
  Ellipsis,
  GitBranch,
  ImagePlus,
  MessageCirclePlus,
  MoveLeft,
  MoveRight,
  Plus,
  Trash2,
} from "lucide-react";
import {
  block,
  type Balloon,
  type Block,
  type Book,
  type Page,
  type Place,
} from "./model";
import { store } from "./store";
import { Art, choosePicture, Glyph, Item, pop } from "./ui";
import { Plain } from "./Text";
import { pictureItems } from "./Passage";
import {
  Conditions,
  pickPerson,
  setUi,
  shiftPart,
  speakers,
  when,
} from "./studio";

const heights = [0, 110, 190, 270, 350];
type Sized = { span: number; height: number };
export const wide = (b: Sized) => b.span || 3;
// Panels fill rows six columns wide, in reading order.
export function rows<T extends Sized>(parts: T[]) {
  const out: T[][] = [];
  let room = 0;
  for (const b of parts) {
    if (wide(b) > room) {
      out.push([]);
      room = 6;
    }
    out.at(-1)!.push(b);
    room -= wide(b);
  }
  return out;
}
export const tall = (row: Sized[]) =>
  heights[Math.max(...row.map((b) => b.height || 2))];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function Comic({
  p,
  parts = p.parts,
  place,
  library,
  tones,
  selected,
  marked,
  readOnly,
  book,
}: {
  p: Page;
  parts?: Block[];
  place?: Place;
  library: Page[];
  tones: Record<string, string>;
  selected?: string;
  marked: string[];
  readOnly: boolean;
  book: Book;
}) {
  const [live, setLive] = useState<{
    row: number;
    spans?: number[];
    height?: number;
  }>();
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState("");
  const layout = rows(parts);
  const many = (changes: Map<string, Partial<Block>>, label: string) =>
    store.patch(
      p.id,
      (x) => ({
        ...x,
        parts: x.parts.map((b) => ({ ...b, ...changes.get(b.id) })),
      }),
      label,
    );
  // Resize against the six-column page, and keep the row the same width.
  const spansAt = (row: Block[], i: number, by: number) => {
    const s = row.map(wide);
    const used = s.reduce((a, b) => a + b, 0);
    if (i + 1 < row.length) {
      const d = clamp(by, 1 - s[i], s[i + 1] - 1);
      s[i] += d;
      s[i + 1] -= d;
    } else s[i] += clamp(by, 1 - s[i], 6 - used);
    return s;
  };
  const commit = (row: Block[], spans: number[]) =>
    many(
      new Map(row.map((b, n) => [b.id, { span: spans[n] }])),
      "Resized a panel",
    );
  const drag = (
    e: PointerEvent<HTMLElement>,
    move: (dx: number, dy: number) => () => void,
  ) => {
    e.preventDefault();
    const el = e.currentTarget,
      x = e.clientX,
      y = e.clientY;
    el.setPointerCapture(e.pointerId);
    let done = () => {};
    const go = (f: globalThis.PointerEvent) =>
      (done = move(f.clientX - x, f.clientY - y));
    el.addEventListener("pointermove", go);
    el.addEventListener(
      "lostpointercapture",
      () => {
        el.removeEventListener("pointermove", go);
        setLive(undefined);
        done();
      },
      { once: true },
    );
  };
  return (
    <div className="cx" ref={box}>
      {layout.map((row, r) => {
        const spans = (live?.row === r && live.spans) || row.map(wide);
        const left = 6 - spans.reduce((a, b) => a + b, 0);
        const unit = () => box.current!.clientWidth / 6;
        const h = (live?.row === r && live.height) || tall(row);
        const setHeight = (n: number) =>
          many(
            new Map(row.map((b) => [b.id, { height: n }])),
            "Changed a row height",
          );
        return (
          <div key={row[0].id}>
            <div className="row" style={{ height: h }}>
              {row.map((b, i) => (
                <div className="cell" key={b.id} style={{ flex: spans[i] }}>
                  <Panel
                    {...{ p, b, place, library, tones, readOnly, book }}
                    on={selected === b.id || near === b.id}
                    near={() => setNear(b.id)}
                    marked={marked.includes(b.id)}
                  />
                  {!readOnly && (
                    <div
                      className="vh"
                      tabIndex={0}
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Panel width"
                      aria-valuenow={wide(b)}
                      aria-valuemin={1}
                      aria-valuemax={6}
                      data-tip="Drag to resize"
                      onPointerDown={(e) =>
                        drag(e, (dx) => {
                          const next = spansAt(row, i, Math.round(dx / unit()));
                          setLive({ row: r, spans: next });
                          return () => {
                            if (String(next) !== String(row.map(wide)))
                              commit(row, next);
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                        if (!by) return;
                        e.preventDefault();
                        const next = spansAt(row, i, by);
                        if (String(next) !== String(row.map(wide)))
                          commit(row, next);
                      }}
                    />
                  )}
                </div>
              ))}
              {left > 0 && <div style={{ flex: left }} />}
            </div>
            {readOnly ? (
              <div className="hh" />
            ) : (
              <div
                className="hh"
                tabIndex={0}
                role="separator"
                aria-orientation="horizontal"
                aria-label="Row height"
                aria-valuenow={Math.max(...row.map((b) => b.height || 2))}
                aria-valuemin={1}
                aria-valuemax={4}
                data-tip="Drag to change the row height"
                onPointerDown={(e) =>
                  drag(e, (_, dy) => {
                    const raw = clamp(tall(row) + dy, heights[1], heights[4]);
                    setLive({ row: r, height: raw });
                    const n = clamp(Math.round((raw - 30) / 80), 1, 4);
                    return () => setHeight(n);
                  })
                }
                onKeyDown={(e) => {
                  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
                  if (!by) return;
                  e.preventDefault();
                  setHeight(
                    clamp(
                      Math.max(...row.map((b) => b.height || 2)) + by,
                      1,
                      4,
                    ),
                  );
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
function Panel({
  p,
  b,
  place,
  library,
  tones,
  readOnly,
  on,
  near,
  marked,
  book,
}: {
  p: Page;
  b: Block;
  place?: Place;
  library: Page[];
  tones: Record<string, string>;
  readOnly: boolean;
  on: boolean;
  near: () => void;
  marked: boolean;
  book: Book;
}) {
  const [caption, setCaption] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const balloons = (next: Balloon[], label: string, key = "") =>
    store.part(p.id, b.id, { balloons: next }, label, key);
  const speak = () => {
    const cast = speakers(store.page(p.id)!);
    const last = b.balloons.at(-1)?.speaker;
    balloons(
      [
        ...b.balloons,
        {
          speaker: cast.find((x) => x !== last) || last || "",
          body: "",
          x: 50,
          y: Math.min(80, 15 + b.balloons.length * 30),
        },
      ],
      "Added speech",
    );
    requestAnimationFrame(() =>
      [...(frame.current?.querySelectorAll<HTMLElement>(".bl textarea") || [])]
        .at(-1)
        ?.focus(),
    );
  };
  const split = () => {
    const page = store.page(p.id)!;
    const i = page.parts.findIndex((x) => x.id === b.id);
    const w = wide(b);
    const a = Math.max(1, Math.ceil(w / 2));
    const parts = page.parts.slice();
    parts.splice(
      i,
      1,
      { ...b, span: a },
      { ...block("panel"), span: Math.max(1, w - a), height: b.height },
    );
    store.patch(p.id, (x) => ({ ...x, parts }), "Split a panel");
  };
  const after = () => {
    store.patch(
      p.id,
      (x) => {
        const i = x.parts.findIndex((y) => y.id === b.id);
        const parts = x.parts.slice();
        parts.splice(i + 1, 0, {
          ...block("panel"),
          span: wide(b),
          height: b.height || 2,
        });
        return { ...x, parts };
      },
      "Added a panel",
    );
  };
  const i = p.parts.findIndex((x) => x.id === b.id);
  const menu = (el: HTMLElement) =>
    pop(
      el,
      "Panel actions",
      <>
        <Item icon={Columns2} run={split}>
          Split panel
        </Item>
        <Item icon={Plus} run={after}>
          Add panel after
        </Item>
        {!b.caption && (
          <Item
            icon={Captions}
            run={() => {
              setCaption(true);
              requestAnimationFrame(() =>
                frame.current
                  ?.querySelector<HTMLElement>(".cap textarea")
                  ?.focus(),
              );
            }}
          >
            Add caption
          </Item>
        )}
        <Item
          icon={MoveLeft}
          disabled={i < 1}
          run={() => shiftPart(p.id, b.id, -1)}
        >
          Move earlier
        </Item>
        <Item
          icon={MoveRight}
          disabled={i === p.parts.length - 1}
          run={() => shiftPart(p.id, b.id, 1)}
        >
          Move later
        </Item>
        <hr />
        {pictureItems(el, p.id, b, place)}
        {!b.art && (
          <Item
            icon={MessageCirclePlus}
            run={() =>
              setUi({
                draft: { page: p.id, place: place?.id, part: b.id },
                comment: "",
              })
            }
          >
            Comment
          </Item>
        )}
        <Item
          icon={GitBranch}
          run={() =>
            pop(
              el,
              "When this panel appears",
              <Conditions
                subject="panel"
                guard={() =>
                  store.page(p.id)?.parts.find((x) => x.id === b.id)?.guard ||
                  ""
                }
                set={(guard) =>
                  store.part(
                    p.id,
                    b.id,
                    { guard },
                    "Changed when a panel appears",
                  )
                }
              />,
            )
          }
        >
          Show only if…
        </Item>
        <hr />
        <Item
          icon={Trash2}
          bad
          disabled={p.parts.length < 2}
          run={() =>
            store.patch(
              p.id,
              (x) => ({ ...x, parts: x.parts.filter((y) => y.id !== b.id) }),
              "Deleted a panel",
            )
          }
        >
          Delete panel
        </Item>
      </>,
    );
  return (
    <div
      ref={frame}
      className={"pn" + (on ? " sel" : "") + (marked ? " marked" : "")}
      data-part={b.id}
      onPointerDown={near}
      onFocus={near}
    >
      {b.art ? (
        <Art asset={b.art} crop={b.crop} alt={b.body} />
      ) : (
        <Plain
          className="brief"
          value={b.body}
          label="Art brief"
          owner={b.id}
          placeholder="Describe this panel for the artist"
          readOnly={readOnly}
          change={(body) =>
            store.part(p.id, b.id, { body }, "Typing an art brief", b.id)
          }
        />
      )}
      {!b.art && (b.framing || b.angle || b.focus) && (
        <span className="shot">
          {[b.framing, b.angle, b.focus && "Notice " + b.focus]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}
      {b.guard && (
        <span className="only" data-tip={"Only if " + when(book, b.guard)}>
          <GitBranch aria-hidden />
        </span>
      )}
      {(b.caption || caption) && (
        <div className="cap">
          <Plain
            value={b.caption}
            label="Caption"
            placeholder="Caption"
            single
            readOnly={readOnly}
            change={(text) => {
              setCaption(true);
              store.part(
                p.id,
                b.id,
                { caption: text },
                "Typing a caption",
                b.id + "c",
              );
            }}
            onBlur={() => setCaption(false)}
          />
        </div>
      )}
      {b.balloons.map((l, n) => (
        <Speech
          key={n}
          l={l}
          who={library.find((x) => x.id === l.speaker)?.title || "Narrator"}
          tone={tones[l.speaker]}
          readOnly={readOnly}
          change={(c, label, key) =>
            balloons(
              b.balloons.map((x, j) => (j === n ? { ...x, ...c } : x)),
              label,
              key && b.id + n + key,
            )
          }
          remove={() =>
            balloons(
              b.balloons.filter((_, j) => j !== n),
              "Deleted speech",
            )
          }
          pick={(el) =>
            pickPerson(
              el,
              l.speaker,
              (speaker, made) => {
                const page = store.page(p.id)!;
                store.edit("Changed the speaker", {
                  library: made ? [made] : [],
                  pages: [
                    {
                      ...page,
                      parts: page.parts.map((x) =>
                        x.id === b.id
                          ? {
                              ...x,
                              balloons: x.balloons.map((y, j) =>
                                j === n ? { ...y, speaker } : y,
                              ),
                            }
                          : x,
                      ),
                    },
                  ],
                });
              },
              <>
                <hr />
                <Item
                  run={() =>
                    balloons(
                      b.balloons.map((x, j) =>
                        j === n ? { ...x, speaker: "" } : x,
                      ),
                      "Changed the speaker",
                    )
                  }
                >
                  Narrator
                </Item>
                <Item
                  icon={Trash2}
                  bad
                  run={() =>
                    balloons(
                      b.balloons.filter((_, j) => j !== n),
                      "Deleted speech",
                    )
                  }
                >
                  Delete speech
                </Item>
              </>,
            )
          }
        />
      ))}
      {!readOnly && (
        <div className="pt">
          <Glyph icon={MessageCirclePlus} tip="Add speech" run={speak} />
          {!b.art && (
            <Glyph
              icon={ImagePlus}
              tip="Add picture"
              run={() =>
                choosePicture((art) =>
                  store.part(p.id, b.id, { art, crop: [] }, "Added a picture"),
                )
              }
            />
          )}
          <Glyph icon={Ellipsis} tip="Panel actions" run={menu} />
        </div>
      )}
    </div>
  );
}
function Speech({
  l,
  who,
  tone,
  readOnly,
  change,
  remove,
  pick,
}: {
  l: Balloon;
  who: string;
  tone?: string;
  readOnly: boolean;
  change: (c: Partial<Balloon>, label: string, key?: string) => void;
  remove: () => void;
  pick: (el: HTMLElement) => void;
}) {
  const [at, setAt] = useState<{ x: number; y: number }>();
  const { x, y } = at || l;
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const field = (e.target as HTMLElement).closest("textarea,button");
    if (readOnly || (field && document.activeElement === field)) return;
    const el = e.currentTarget,
      box = el.parentElement!.getBoundingClientRect(),
      own = el.getBoundingClientRect(),
      from = { x: e.clientX, y: e.clientY };
    let to: { x: number; y: number } | undefined;
    const move = (f: globalThis.PointerEvent) => {
      const dx = f.clientX - from.x,
        dy = f.clientY - from.y;
      if (!to && Math.abs(dx) + Math.abs(dy) < 4) return;
      const f2 = (v: number) => Math.round(clamp(v, 0, 100));
      to = {
        x: f2(l.x + (dx / Math.max(1, box.width - own.width)) * 100),
        y: f2(l.y + (dy / Math.max(1, box.height - own.height)) * 100),
      };
      setAt(to);
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      setAt(undefined);
      if (to) change(to, "Moved speech");
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  return (
    <div
      className="bl"
      style={{
        left: x + "%",
        top: y + "%",
        transform: `translate(-${x}%,-${y}%)`,
        borderColor: tone,
      }}
      tabIndex={readOnly ? undefined : 0}
      role="group"
      aria-label={"Speech, " + who + ". Arrow keys move it."}
      onPointerDown={drag}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || readOnly) return;
        const dx = { ArrowLeft: -3, ArrowRight: 3 }[e.key] || 0,
          dy = { ArrowUp: -3, ArrowDown: 3 }[e.key] || 0;
        if (dx || dy) {
          e.preventDefault();
          change(
            { x: clamp(l.x + dx, 0, 100), y: clamp(l.y + dy, 0, 100) },
            "Moved speech",
            "move",
          );
        }
        if (e.key === "Delete") remove();
      }}
    >
      {!readOnly && (
        <button
          className="by"
          style={{ background: tone || "#2c2833" }}
          onClick={(e) => pick(e.currentTarget)}
        >
          {who}
        </button>
      )}
      <Plain
        value={l.body}
        label={who + " says"}
        placeholder="Speech"
        readOnly={readOnly}
        change={(body) => change({ body }, "Typing speech", "body")}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (!l.body.trim()) remove();
        }}
      />
    </div>
  );
}
