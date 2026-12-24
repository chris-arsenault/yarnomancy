import { useState, useEffect } from "react";
import {
  type Book,
  type Page,
  type Block,
  type Place,
  source,
  path,
  projected,
  screens,
  active,
  tokens,
} from "./model";
import { Writing, Text } from "./Reading";
import { Plus, ArrowRight, ArrowLeft, X } from "lucide-react";
import { Art, Picture, Rect } from "./ui";

export function PanelEditor({
  b,
  people,
  update,
}: {
  b: Block;
  people: Page[];
  update: (change: Partial<Block>) => void;
}) {
  return (
    <>
      <div className="row wrap">
        {b.kind === "panel" && (
          <>
            <label>
              Width
              <select
                value={b.span || 3}
                onChange={(e) => update({ span: +e.target.value })}
              >
                {[
                  "One sixth",
                  "One third",
                  "Half",
                  "Two thirds",
                  "Five sixths",
                  "Full page",
                ].map((v, i) => (
                  <option key={v} value={i + 1}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Height
              <select
                value={b.height || 2}
                onChange={(e) => update({ height: +e.target.value })}
              >
                {["Strip", "Standard", "Tall", "Full"].map((v, i) => (
                  <option value={i + 1} key={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <Picture asset={b.art} change={(art) => update({ art, crop: [] })} />
      </div>
      {b.art && (
        <details>
          <summary>Panel crop</summary>
          <Art asset={b.art} crop={b.crop} />
          <Rect value={b.crop} onChange={(crop) => update({ crop })} />
        </details>
      )}
      <label>
        Visual brief
        <textarea
          value={b.body}
          onChange={(e) => update({ body: e.target.value })}
        />
      </label>
      <label>
        Caption
        <input
          value={b.caption}
          onChange={(e) => update({ caption: e.target.value })}
        />
      </label>
      {b.kind === "panel" && (
        <>
          {b.balloons.map((l, i) => {
            const patch = (c: Partial<typeof l>) =>
              update({
                balloons: b.balloons.map((x, j) =>
                  j === i ? { ...x, ...c } : x,
                ),
              });
            return (
              <div className="balloonTools" key={i}>
                <div className="row">
                  <select
                    aria-label="Balloon speaker"
                    value={l.speaker}
                    onChange={(e) => patch({ speaker: e.target.value })}
                  >
                    <option value="">Narrator</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Balloon text"
                    value={l.body}
                    onChange={(e) => patch({ body: e.target.value })}
                  />
                  <button
                    aria-label="Remove balloon"
                    onClick={() =>
                      update({ balloons: b.balloons.filter((x) => x !== l) })
                    }
                  >
                    <X />
                  </button>
                </div>
                <div className="row">
                  <span>Across</span>
                  <input
                    type="range"
                    aria-label="Across"
                    value={l.x}
                    onChange={(e) => patch({ x: +e.target.value })}
                  />
                  <span>Down</span>
                  <input
                    type="range"
                    aria-label="Down"
                    value={l.y}
                    onChange={(e) => patch({ y: +e.target.value })}
                  />
                </div>
              </div>
            );
          })}
          <button
            className="subtle"
            onClick={() =>
              update({
                balloons: [
                  ...b.balloons,
                  { body: "", speaker: "", x: 10, y: 10 },
                ],
              })
            }
          >
            <Plus />
            Speech balloon
          </button>
        </>
      )}
    </>
  );
}
export function SourcePicker({
  book,
  b,
  mission,
  update,
}: {
  book: Book;
  b: Block;
  mission: boolean;
  update: (x: Partial<Block>) => void;
}) {
  const src = source(book, b);
  return (
    <div className="sourcePicker">
      <select
        aria-label="Source card"
        value={b.destination}
        onChange={(e) => update({ destination: e.target.value, passages: [] })}
      >
        <option value="">
          {b.kind === "beat" ? "Unrevealed" : "Select writing"}
        </option>
        {book.order.map((o, i) => {
          const p = book.pages.find((x) => x.id === o.page)!;
          if (mission && p.kind === "Mission") return null;
          return (
            <option key={o.id} value={o.id}>
              {i + 1} · {p.title} {o.guard}
            </option>
          );
        })}
      </select>
      {src && (
        <details>
          <summary>
            {b.passages.length
              ? b.passages.length +
                (b.passages.length === 1
                  ? " selected passage"
                  : " selected passages")
              : "Whole card"}
          </summary>
          {src.card.parts
            .filter((x) => !["note", "screen"].includes(x.kind))
            .map((x) => (
              <label key={x.id} className="check">
                <input
                  type="checkbox"
                  checked={b.passages.includes(x.id)}
                  onChange={(ev) =>
                    update({
                      passages: ev.target.checked
                        ? [...b.passages, x.id]
                        : b.passages.filter((v) => v !== x.id),
                    })
                  }
                />
                {book.library.find((l) => l.id === x.speaker)?.title || x.kind}{" "}
                · {x.caption || x.body || source(book, x)?.card.title}
              </label>
            ))}
        </details>
      )}
    </div>
  );
}
export function SequencePreview({
  book,
  p,
  onScreen,
}: {
  book: Book;
  p: Page;
  onScreen?: (id: string) => void;
}) {
  const [settings, setSettings] = useState(""),
    [index, setIndex] = useState(0);
  const route = tokens(settings);
  const groups = screens(p)
    .filter((g) => !g.screen || active(g.screen.guard, route))
    .map((g) => ({
      id: g.screen?.id,
      parts: projected(book, { ...p, parts: g.parts }, route),
    }))
    .filter((x) => x.parts.length);
  const i = Math.min(index, groups.length - 1);
  const screen = groups[i]?.id || "";
  useEffect(() => onScreen?.(screen), [screen, onScreen]);
  return (
    <section className="sequencePreview">
      <div className="row">
        <button disabled={i < 1} onClick={() => setIndex(i - 1)}>
          <ArrowLeft />
          Back
        </button>
        <div className="spacer" />
        {i + 1} / {groups.length}
        <div className="spacer" />
        <button
          disabled={i + 1 >= groups.length}
          onClick={() => setIndex(i + 1)}
        >
          Next
          <ArrowRight />
        </button>
      </div>
      {groups[i] ? (
        <Writing
          p={{ ...p, parts: groups[i].parts }}
          route={route}
          library={book.library}
          choose={(v) =>
            setSettings(
              [
                ...route.filter((x) => x.split("=")[0] !== v.split("=")[0]),
                v,
              ].join(" "),
            )
          }
        />
      ) : (
        <p>No visible writing on this route.</p>
      )}
      <label>
        Route
        <input
          placeholder="result=success"
          value={settings}
          onChange={(e) => {
            setSettings(e.target.value);
            setIndex(0);
          }}
        />
      </label>
    </section>
  );
}
export function StoryContext({
  book,
  p,
  b,
  jump,
  open,
}: {
  book: Book;
  p: Page;
  b: Block;
  jump?: (place: Place, part?: string) => void;
  open?: (p: Page) => void;
}) {
  const src = source(book, b);
  const event = book.pages.find((x) => x.id === b.event);
  const intersect = book.pages.filter(
    (x) =>
      x !== event &&
      x.id !== p.id &&
      x.parts.some(
        (v) =>
          v.event === p.id ||
          (v.event && v.event === b.event) ||
          (v.destination && v.destination === b.destination),
      ),
  );
  const visible = path(book.order, []);
  const prior = p.parts
    .slice(0, p.parts.indexOf(b))
    .reverse()
    .find((x) => x.destination);
  const before = visible.findIndex((o) => o.id === prior?.destination);
  const at = src ? visible.indexOf(src.at) : -1;
  const gap = Math.max(0, Math.abs(at - before) - 1);
  return (
    <>
      {event && (
        <div className="eventSummary">
          <button className="link" onClick={() => open?.(event)}>
            {event.title}
          </button>
          <Text text={event.synopsis} />
        </div>
      )}
      {src && (
        <>
          <div className="row wrap">
            <button
              className="link"
              onClick={() => jump?.(src.at, src.parts[0]?.id)}
            >
              {src.card.title}
              <ArrowRight />
            </button>
            {b.kind === "beat" &&
              (at < 0 ? (
                <small>Alternate route</small>
              ) : (
                before >= 0 && (
                  <small>
                    {gap} {gap === 1 ? "card" : "cards"} between reveals
                    {at < before ? " · shown earlier" : ""}
                  </small>
                )
              ))}
          </div>
          <Writing
            p={{ ...src.card, parts: src.parts }}
            library={book.library}
          />
        </>
      )}
      {!!intersect.length && (
        <div className="row wrap">
          <small>Also in</small>
          {intersect.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                if (x.kind === "Mission")
                  jump?.(book.order.find((o) => o.page === x.id)!);
                else open?.(x);
              }}
            >
              {x.title}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
