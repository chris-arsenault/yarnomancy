import { Fragment, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  CircleHelp,
  CornerDownRight,
  Ellipsis,
  EyeOff,
  Link2Off,
  Merge,
  MessageSquare,
  Plus,
  Spline,
  StickyNote,
  Text as Lines,
  Trash2,
  Waypoints,
} from "lucide-react";
import {
  beatsOf,
  block,
  consequences,
  neighbours,
  page,
  storyKinds as tale,
  type Block,
  type Book,
  type Page,
} from "./model";
import { rehome } from "./merge";
import { store, useStudio } from "./store";
import { ThreadLines } from "./ThreadLines";
import { Ask, Glyph, Icon, Item, Pick, pop } from "./ui";
import { focusOn, Plain, Rich } from "./Text";
import {
  nameOf,
  shortName,
  jump,
  live,
  people,
  pickScene,
  threadScenes,
  setUi,
  useUi,
} from "./studio";
import { runs } from "./Manuscript";
import { choosePassages, startComment } from "./Passage";
import { Compose, StateIcon, Thread } from "./Comments";

const tones = [
  "#9a4a3c",
  "#5d6b2f",
  "#2f6690",
  "#96601a",
  "#7b4c93",
  "#2b7a6b",
];

const what: Record<string, string> = {
  Arc: "Character arc",
  Thread: "Thread",
  Event: "Event",
};
const label = (b: Block) => b.body.replace(/[*_#>]/g, "") || "Untitled beat";
const show = (b: Block) => setUi({ beat: b.id, comment: "", draft: undefined });
const planned = (b: Book) =>
  b.pages
    .filter((p) => tale.includes(p.kind))
    .sort(
      (a, z) =>
        tale.indexOf(a.kind) - tale.indexOf(z.kind) ||
        a.title.localeCompare(z.title),
    );
let carried: { p: string; b: string } | undefined;
export function Threads() {
  const { key } = useStudio().state!;
  return <Lanes key={key} />;
}
function Lanes() {
  const { state } = useStudio();
  const u = useUi();
  const { book, selection: edition, findings } = state!;
  const readOnly = !!edition.frozen;
  const story = threadScenes(book);
  const col = new Map(story.map((s, i) => [s.place.id, i]));
  // Linking a beat should not move the rows under the pointer, so they keep the
  // places they had when the view opened. Events come last.
  const [seats] = useState(() =>
    neighbours(
      book,
      planned(book).filter((p) => p.kind !== "Event"),
    ),
  );
  const [open, setOpen] = useState<string[]>([]);
  const seat = (p: Page) =>
    p.kind === "Event" ? Infinity : seats.indexOf(p.id) + 1 || seats.length + 1;
  const plans = planned(book).sort((a, b) =>
    seat(a) === seat(b) ? 0 : seat(a) - seat(b),
  );
  const detail = useRef<HTMLDivElement>(null);
  const all = plans.flatMap((p) => p.parts.map((b) => ({ p, b })));
  const at = all.find((x) => x.b.id === u.beat) || all[0];
  const tone = (p: Page) => tones[plans.indexOf(p) % tones.length];
  const create = (at: Element, kind: string) =>
    pop(
      at,
      "New " + what[kind].toLowerCase(),
      <Ask
        label={kind === "Event" ? "What happened" : "Name it"}
        go="Add"
        done={(title) =>
          store.edit("Added " + title, {
            pages: [{ ...page(kind, title), scopes: [], parts: [] }],
          })
        }
      />,
    );
  const fresh = (el: Element) =>
    pop(
      el,
      "Add",
      <>
        <Item icon={Waypoints} run={() => create(el, "Thread")}>
          Thread the audience follows
        </Item>
        <Item icon={Spline} run={() => create(el, "Arc")}>
          Character arc
        </Item>
        <Item icon={Calendar} run={() => create(el, "Event")}>
          Event that happened
        </Item>
      </>,
    );
  if (!plans.length)
    return (
      <div className="blank">
        <h2>Follow a question through the story</h2>
        <p>
          A thread marks each page where the audience learns something, so long
          gaps are easy to see.
        </p>
        {!readOnly && (
          <button className="go" onClick={(e) => fresh(e.currentTarget)}>
            Start a thread
          </button>
        )}
      </div>
    );
  const position = (b: Block) =>
    b.destination ? (col.get(b.destination) ?? -1) : -1;
  const used = new Set(all.map((x) => position(x.b)));
  used.delete(-1);
  const addBeat = (p: Page, destination: string) => {
    // The first beat should not fold away everything around it.
    if (!used.size) setOpen(story.map((s) => s.place.id));
    const b = { ...block("beat"), destination };
    store.patch(
      p.id,
      (x) => {
        // Keep beats in the order the audience meets them.
        const i = destination
          ? x.parts.findIndex((y) => position(y) > (col.get(destination) ?? 0))
          : -1;
        const parts = x.parts.slice();
        parts.splice(i < 0 ? parts.length : i, 0, b);
        return { ...x, parts };
      },
      "Added a beat to " + p.title,
    );
    setUi({ beat: b.id });
    focusOn(b.id);
  };
  const dot = (p: Page, b: Block) => {
    const talk = findings.some((f) => live(f) && f.part === b.id);
    return (
      <button
        key={b.id}
        data-dot={b.id}
        className={
          "bt" + (at?.b.id === b.id ? " on" : "") + (b.guard ? " cond" : "")
        }
        style={{ color: tone(p) }}
        draggable={!readOnly}
        onDragStart={() => (carried = { p: p.id, b: b.id })}
        onDragEnd={() => (carried = undefined)}
        onClick={() => show(b)}
        data-tip={label(b)}
        data-scene={
          (story[position(b)]?.card && nameOf(story[position(b)].card)) ||
          "Not shown yet"
        }
      >
        <span>{label(b)}</span>
        {talk && <StateIcon status="open" />}
      </button>
    );
  };
  const place = (p: Page, destination: string) => {
    if (!carried || carried.p !== p.id) return;
    const { b } = carried;
    carried = undefined;
    store.part(p.id, b, { destination, passages: [] }, "Moved a beat");
  };
  // With stages, columns are headed by folder and each goes by its stage.
  const staged = story.some((s) => s.place.stage);
  const folder = (id: string) =>
    book.pages.find((p) => p.id === book.order.find((o) => o.id === id)?.page);
  // Cards where no beat happens fold into one narrow strip until it is opened.
  const strips = runs(
    story.map((s, i) => ({ ...s, i })),
    (s) => used.has(s.i),
  ).map((list) => {
    const quiet = !!used.size && !used.has(list[0].i);
    const wide = !quiet || list.some((s) => open.includes(s.place.id));
    return { list, quiet, wide, id: list[0].place.id };
  });
  const about = (list: typeof story) => {
    const names = runs(list, (s) => s.place.parent).map((run) => {
      const title = staged && folder(run[0].place.parent)?.title;
      return title
        ? title + ": " + run.map((s) => shortName(s.card, book)).join(", ")
        : run.map((s) => nameOf(s.card)).join("\n");
    });
    const lines = names.join("\n").split("\n");
    const more = lines.length - 12;
    return [
      `No beats in ${list.length === 1 ? "this page" : `these ${list.length} pages`}`,
      ...lines.slice(0, 12),
      ...(more > 0 ? [`and ${more} more`] : []),
    ].join("\n");
  };
  const toggle = ({ list, wide }: (typeof strips)[number]) => {
    const ids = list.map((s) => s.place.id);
    setOpen((was) =>
      wide ? was.filter((id) => !ids.includes(id)) : [...was, ...ids],
    );
  };
  const crowd = (id: string) =>
    Math.max(
      1,
      ...plans.map((p) => {
        const here = all.filter((x) => x.b.destination === id);
        return here.filter((x) => x.p === p || x.b.event === p.id).length;
      }),
    );
  // Cells flow around the strips, which run the whole height in a set column.
  const width = (x: (typeof strips)[number]) =>
    +x.quiet + (x.wide ? x.list.length : 0);
  const column = (n: number) =>
    strips.slice(0, n).reduce((sum, x) => sum + width(x), 2);
  const hiding = all.some((x) => position(x.b) < 0);
  const columns = strips.flatMap(({ list, quiet, wide }) => [
    ...(quiet ? ["24px"] : []),
    ...(wide
      ? list.map((s) => {
          const n = crowd(s.place.id);
          return `minmax(${n * 72}px, ${n}fr)`;
        })
      : []),
  ]);
  // What each column sits under. A strip that spans folders belongs to none.
  const heads = strips.flatMap(({ list, quiet, wide }) => {
    const parents = list.map((s) => s.place.parent);
    const one = parents.every((x) => x === parents[0]) ? parents[0] : "";
    return [...(quiet ? [one] : []), ...(wide ? parents : [])];
  });
  return (
    <div className="th">
      <div
        className="tg"
        style={{
          gridTemplateColumns: `240px ${columns.join(" ")} ${hiding ? "88px" : "32px"}`,
        }}
      >
        <ThreadLines book={book} plans={plans} tone={tone} beat={at?.b.id} />
        {staged && (
          <>
            <div className="corner" />
            {runs(heads, (id) => id).map((run, i) => (
              <div
                key={i}
                className="over"
                style={{ gridColumn: "span " + run.length }}
              >
                <span>{folder(run[0])?.title}</span>
              </div>
            ))}
            <div />
          </>
        )}
        <div className="corner">
          {!readOnly && (
            <button className="quiet" onClick={(e) => fresh(e.currentTarget)}>
              <Plus aria-hidden />
              Thread
            </button>
          )}
        </div>
        {strips.map((strip, n) => (
          <Fragment key={strip.id}>
            {strip.quiet && (
              <button
                className="fold"
                style={{
                  gridColumn: column(n),
                  gridRow: `${staged ? 2 : 1} / span ${plans.length + 1}`,
                }}
                aria-expanded={strip.wide}
                aria-label={
                  (strip.wide ? "Fold " : "Show ") +
                  (strip.list.length === 1
                    ? "a page"
                    : strip.list.length + " pages") +
                  " with no beats"
                }
                data-tip={strip.wide ? "Fold these pages" : about(strip.list)}
                onClick={() => toggle(strip)}
                onDragEnter={() => !strip.wide && carried && toggle(strip)}
              >
                <span aria-hidden>{strip.wide ? "<|>" : ">|<"}</span>
              </button>
            )}
            {strip.wide &&
              strip.list.map(({ place: o, card }) => (
                <button
                  key={o.id}
                  className="col"
                  data-tip={nameOf(card)}
                  onClick={() => jump(o.id)}
                >
                  <span>{staged ? shortName(card, book) : nameOf(card)}</span>
                </button>
              ))}
          </Fragment>
        ))}
        <div className="col still" data-tip="Beats the audience never sees">
          <EyeOff aria-hidden />
          {hiding && "Not shown"}
        </div>
        {plans.map((p) => {
          const lane = beatsOf(book, p);
          const spots = lane.map((x) => position(x.b)).filter((i) => i >= 0);
          const from = Math.min(...spots),
            to = Math.max(...spots);
          const hidden = p.parts.filter((b) => position(b) < 0);
          const shows =
            p.kind === "Event"
              ? all.filter((x) => x.b.event === p.id && x.p !== p)
              : [];
          return (
            <Fragment key={p.id}>
              <div className="nm" data-row={p.id} style={{ color: tone(p) }}>
                <Plain
                  single
                  value={p.title}
                  label={what[p.kind] + " name"}
                  readOnly={readOnly}
                  change={(title) =>
                    store.patch(
                      p.id,
                      (x) => ({ ...x, title }),
                      "Renamed a thread",
                      p.id + "t",
                    )
                  }
                />
                <Plain
                  className="soft"
                  value={p.synopsis}
                  label="The question it asks"
                  placeholder={
                    p.kind === "Event"
                      ? "What happened"
                      : "What does the audience want to know?"
                  }
                  readOnly={readOnly}
                  change={(synopsis) =>
                    store.patch(
                      p.id,
                      (x) => ({ ...x, synopsis }),
                      "Typing in " + p.title,
                      p.id + "s",
                    )
                  }
                />
                {!readOnly && (
                  <Glyph
                    className="hov"
                    icon={Ellipsis}
                    tip="Thread actions"
                    run={(el) =>
                      pop(
                        el,
                        "Thread actions",
                        <>
                          <Item icon={Plus} run={() => addBeat(p, "")}>
                            Add a beat nobody sees yet
                          </Item>
                          <Item
                            icon={MessageSquare}
                            run={() => {
                              setUi({ beat: p.parts[0]?.id || "" });
                              startComment({ page: p.id });
                            }}
                          >
                            Comment
                          </Item>
                          <Item
                            icon={StickyNote}
                            run={() =>
                              pop(el, "Notes", <PlanNotes id={p.id} />)
                            }
                          >
                            Notes…
                          </Item>
                          <hr />
                          <Item
                            icon={Trash2}
                            bad
                            run={() => {
                              const linked = [
                                ...rehome(book, [p.id]),
                                ...book.pages
                                  .filter((x) =>
                                    x.parts.some((b) => b.event === p.id),
                                  )
                                  .map((x) => ({
                                    ...x,
                                    parts: x.parts.map((b) =>
                                      b.event === p.id
                                        ? { ...b, event: "" }
                                        : b,
                                    ),
                                  })),
                              ];
                              store.edit("Deleted " + p.title, {
                                drop: [p.id],
                                pages: linked,
                              });
                            }}
                          >
                            Delete {what[p.kind].toLowerCase()}
                          </Item>
                        </>,
                      )
                    }
                  />
                )}
              </div>
              {story.map(({ place: o, card }, i) => {
                const strip = strips.find((x) => x.list.some((s) => s.i === i));
                if (!strip?.wide) return null;
                const joined = lane.filter(
                  (x) => x.p !== p && position(x.b) === i,
                );
                const beats = p.parts.filter((b) => position(b) === i);
                const echo = shows.filter((x) => position(x.b) === i);
                return (
                  <div
                    key={o.id}
                    className={
                      "cl" +
                      (i >= from && i <= to ? " run" : "") +
                      (beats.length || echo.length || joined.length
                        ? ""
                        : " none")
                    }
                    style={{ color: tone(p) }}
                    onDragOver={(e) =>
                      carried?.p === p.id && e.preventDefault()
                    }
                    onDrop={() => place(p, o.id)}
                  >
                    {beats.map((b) => dot(p, b))}
                    {echo.map((x) => (
                      <button
                        key={x.b.id}
                        className="bt echo"
                        data-scene={nameOf(card)}
                        data-tip={x.p.title + ": " + label(x.b)}
                        onClick={() => show(x.b)}
                      >
                        <span>{x.p.title}</span>
                      </button>
                    ))}
                    {joined.map((x) => (
                      <button
                        key={x.b.id}
                        className="bt join"
                        data-scene={nameOf(card)}
                        data-tip={label(x.b)}
                        aria-label={`${label(x.b)}, shared with ${x.p.title}`}
                        onClick={() => show(x.b)}
                      >
                        <span className="with">with {x.p.title}</span>
                        <span className="said">{label(x.b)}</span>
                      </button>
                    ))}
                    {!beats.length && !joined.length && !readOnly && (
                      <button
                        className="put"
                        aria-label={`Add a beat to ${p.title} in ${nameOf(card)}`}
                        data-tip={"Add a beat in " + nameOf(card)}
                        onClick={() => addBeat(p, o.id)}
                      >
                        <Plus aria-hidden />
                      </button>
                    )}
                  </div>
                );
              })}
              <div
                className={"cl last" + (hidden.length ? "" : " none")}
                onDragOver={(e) => carried?.p === p.id && e.preventDefault()}
                onDrop={() => place(p, "")}
              >
                {hidden.map((b) => dot(p, b))}
              </div>
            </Fragment>
          );
        })}
      </div>
      <div className="det" ref={detail}>
        {at && (
          <Beat
            key={at.b.id}
            p={at.p}
            b={at.b}
            tone={tone(at.p)}
            readOnly={readOnly}
            position={position}
          />
        )}
        {at && (
          <div className="inline">
            {findings
              .filter(
                (f) =>
                  f.page === at.p.id &&
                  (!f.part || f.part === at.b.id) &&
                  (live(f) || f.id === u.comment),
              )
              .map((f) => (
                <Thread key={f.id} f={f} on={f.id === u.comment} />
              ))}
            {u.draft?.page === at.p.id && <Compose p={at.p} />}
          </div>
        )}
      </div>
    </div>
  );
}
const beatLink = ({ p, b }: { p: Page; b: Block }) => (
  <button key={b.id} className="link" onClick={() => show(b)}>
    {label(b)}
    <small>{p.title}</small>
  </button>
);
const roles: Record<string, string> = {
  raises: "Raises",
  hints: "Hints at",
  answers: "Answers",
  needs: "Needs the answer to",
};
// Beats about the same question use the same words, so offer those in use.
function BeatQuestion({ p, part }: { p: string; part: string }) {
  const { book } = useStudio().state!;
  const b = store.page(p)?.parts.find((x) => x.id === part);
  const [draft, edit] = useState({
    role: b?.role || "",
    question: b?.question || "",
    learner: b?.learner || "",
  });
  if (!b) return null;
  const used = [
    ...new Set(
      book.pages.flatMap((x) => x.parts.map((y) => y.question)).filter(Boolean),
    ),
  ];
  // A role and its question are saved together, once both are there.
  const set = (c: Partial<typeof draft>) => {
    const next = { ...draft, ...c };
    edit(next);
    const whole = next.role && next.question.trim();
    store.part(
      p,
      part,
      whole ? next : { role: "", question: "", learner: "" },
      "Changed a question",
      part + "u",
    );
  };
  return (
    <div className="card beat-question">
      <label>
        This beat
        <select
          data-first
          value={draft.role}
          onChange={(e) => set({ role: e.target.value })}
        >
          <option value="">Has no question</option>
          <option value="raises">Raises a question</option>
          <option value="hints">Hints at the answer</option>
          <option value="answers">Answers it</option>
          <option value="needs">Only works if it is known</option>
        </select>
      </label>
      {draft.role && (
        <>
          <label>
            Question
            <input
              list="questions"
              value={draft.question}
              placeholder="Who rang the bell?"
              onChange={(e) => set({ question: e.target.value })}
            />
            <datalist id="questions">
              {used.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>
          <label>
            For
            <select
              value={draft.learner}
              onChange={(e) => set({ learner: e.target.value })}
            >
              <option value="">The audience</option>
              {people(book).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
function PlanNotes({ id }: { id: string }) {
  useStudio();
  return (
    <div className="card">
      <label>
        Notes
        <Plain
          value={store.page(id)?.notes || ""}
          label="Notes"
          placeholder="Only writers see these"
          change={(notes) =>
            store.patch(id, (x) => ({ ...x, notes }), "Typing notes", id + "n")
          }
        />
      </label>
    </div>
  );
}
function Beat({
  p,
  b,
  tone,
  readOnly,
  position,
}: {
  p: Page;
  b: Block;
  tone: string;
  readOnly: boolean;
  position: (b: Block) => number;
}) {
  const { book } = useStudio().state!;
  const story = threadScenes(book);
  const at = position(b);
  const lane = beatsOf(book, p);
  const whole = planned(book).flatMap((x) =>
    x.parts.map((y) => ({ p: x, b: y })),
  );
  const causes = whole.filter((x) => b.because.includes(x.b.id));
  const effects = whole.filter((x) => x.b.because.includes(b.id));
  const others = planned(book).filter(
    (x) => x.kind !== "Event" && x.id !== p.id,
  );
  const shared = others.filter((x) => b.threads.includes(x.id));
  const flip = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  const src = story[at];
  const i = p.parts.indexOf(b);
  const prior = lane
    .slice(
      0,
      lane.findIndex((x) => x.b === b),
    )
    .reverse()
    .map((x) => x.b)
    .find((x) => position(x) >= 0);
  const gap = prior && at >= 0 ? at - position(prior) - 1 : 0;
  const event = book.pages.find((x) => x.id === b.event);
  const events = book.pages.filter((x) => x.kind === "Event" && x.id !== p.id);
  const set = (c: Partial<Block>, label: string, key = "") =>
    store.part(p.id, b.id, c, label, key);
  const move = (d: number) =>
    store.patch(
      p.id,
      (x) => {
        const parts = x.parts.slice();
        const [y] = parts.splice(i, 1);
        parts.splice(i + d, 0, y);
        return { ...x, parts };
      },
      "Moved a beat",
    );
  const said = src
    ? src.card.parts.filter((x) => b.passages.includes(x.id))
    : [];
  return (
    <>
      <div className="lead">
        <b style={{ color: tone }}>{p.title}</b>
        {shared.length > 0 && (
          <span>with {shared.map((x) => x.title).join(", ")}</span>
        )}
        <span>
          {at < 0
            ? "Not shown yet"
            : !prior
              ? "Opens the thread"
              : gap < 0
                ? "Shown before the beat above it"
                : gap === 0
                  ? "Right after the last beat"
                  : gap +
                    (gap === 1 ? " page" : " pages") +
                    " since the last beat"}
        </span>
        {(p.kind === "Event" || b.cue) && (
          <Plain
            single
            className="soft"
            value={b.cue}
            label="When it happens"
            placeholder="When it happens"
            readOnly={readOnly}
            change={(cue) => set({ cue }, "Typing a date", b.id + "q")}
          />
        )}
      </div>
      <div className="q">
        <Rich
          value={b.body}
          label="What changes here"
          owner={b.id}
          placeholder="What changes here?"
          readOnly={readOnly}
          change={(body) => set({ body }, "Typing in " + p.title, b.id)}
        />
        {said.map((x) => (
          <blockquote key={x.id}>
            {book.library.find((l) => l.id === x.speaker)?.title && (
              <b>{book.library.find((l) => l.id === x.speaker)?.title} </b>
            )}
            {x.caption || x.body}
          </blockquote>
        ))}
        {causes.length + effects.length > 0 && (
          <dl className="why">
            {causes.length > 0 && (
              <>
                <dt>Because</dt>
                <dd>{causes.map(beatLink)}</dd>
              </>
            )}
            {effects.length > 0 && (
              <>
                <dt>Leads to</dt>
                <dd>{effects.map(beatLink)}</dd>
              </>
            )}
          </dl>
        )}
        <div className="row tools">
          {src ? (
            <button
              className="link"
              onClick={() => jump(src.place.id, b.passages[0])}
            >
              <BookOpen aria-hidden />
              {nameOf(src.card)}
            </button>
          ) : (
            !readOnly && (
              <button
                className="link"
                onClick={(e) =>
                  pickScene(e.currentTarget, "Show it in", (o) =>
                    set({ destination: o.id, passages: [] }, "Placed a beat"),
                  )
                }
              >
                <BookOpen aria-hidden />
                Show it on a page…
              </button>
            )
          )}
          {src && (
            <button
              className="quiet"
              disabled={readOnly}
              onClick={(e) => choosePassages(e.currentTarget, p.id, b)}
            >
              <Lines aria-hidden />
              {b.passages.length
                ? b.passages.length +
                  (b.passages.length === 1 ? " line" : " lines")
                : "Choose the lines…"}
            </button>
          )}
          {!readOnly && whole.length > 1 && (
            <button
              className="quiet"
              onClick={(e) => {
                const after = consequences(book, b.id);
                pop(
                  e.currentTarget,
                  "What led to this",
                  <Pick
                    label="What led to this"
                    items={whole
                      .filter((x) => !after.has(x.b.id))
                      .sort((x, y) => position(x.b) - position(y.b))}
                    text={(x) => label(x.b)}
                    row={(x) => ({
                      mark: <Icon kind={x.p.kind} />,
                      on: b.because.includes(x.b.id),
                      note: x.p.title,
                    })}
                    choose={(x) =>
                      set(
                        { because: flip(b.because, x.b.id) },
                        "Changed what led to a beat",
                      )
                    }
                  />,
                );
              }}
            >
              <CornerDownRight aria-hidden />
              Because of…
            </button>
          )}
          {!readOnly && p.kind !== "Event" && others.length > 0 && (
            <button
              className="quiet"
              onClick={(e) =>
                pop(
                  e.currentTarget,
                  "Also part of",
                  <Pick
                    label="Also part of"
                    items={others}
                    text={(x) => x.title}
                    row={(x) => ({
                      mark: <Icon kind={x.kind} />,
                      on: b.threads.includes(x.id),
                    })}
                    choose={(x) =>
                      set(
                        { threads: flip(b.threads, x.id) },
                        "Changed the threads a beat is in",
                      )
                    }
                  />,
                )
              }
            >
              <Merge aria-hidden />
              Also part of…
            </button>
          )}
          {p.kind !== "Event" && (events.length > 0 || event) && (
            <button
              className="quiet"
              disabled={readOnly}
              onClick={(e) =>
                pop(
                  e.currentTarget,
                  "What it reveals",
                  <>
                    <Pick
                      label="What it reveals"
                      items={events}
                      text={(x) => x.title}
                      row={(x) => ({
                        mark: <Icon kind="Event" />,
                        on: x.id === b.event,
                      })}
                      choose={(x) => set({ event: x.id }, "Linked an event")}
                    />
                    {event && (
                      <Item
                        icon={Link2Off}
                        run={() => set({ event: "" }, "Unlinked an event")}
                      >
                        No event
                      </Item>
                    )}
                  </>,
                )
              }
            >
              <Calendar aria-hidden />
              {event ? "Reveals: " + event.title : "Reveals an event…"}
            </button>
          )}
          {(b.role || !readOnly) && (
            <button
              className="quiet"
              disabled={readOnly}
              onClick={(e) =>
                pop(
                  e.currentTarget,
                  "Question",
                  <BeatQuestion p={p.id} part={b.id} />,
                )
              }
            >
              <CircleHelp aria-hidden />
              {b.role
                ? roles[b.role] + ": " + (b.question || "…")
                : "Question…"}
            </button>
          )}
          {!readOnly && (
            <Glyph
              icon={Ellipsis}
              tip="Beat actions"
              run={(el) =>
                pop(
                  el,
                  "Beat actions",
                  <>
                    {src && (
                      <Item
                        icon={BookOpen}
                        run={() =>
                          pickScene(
                            el,
                            "Show it in",
                            (o) =>
                              set(
                                { destination: o.id, passages: [] },
                                "Moved a beat",
                              ),
                            b.destination,
                          )
                        }
                      >
                        Move to another page…
                      </Item>
                    )}
                    {src && (
                      <Item
                        icon={EyeOff}
                        run={() =>
                          set({ destination: "", passages: [] }, "Hid a beat")
                        }
                      >
                        Don’t show it yet
                      </Item>
                    )}
                    <Item icon={ArrowUp} disabled={!i} run={() => move(-1)}>
                      Earlier in the thread
                    </Item>
                    <Item
                      icon={ArrowDown}
                      disabled={i === p.parts.length - 1}
                      run={() => move(1)}
                    >
                      Later in the thread
                    </Item>
                    <Item
                      icon={MessageSquare}
                      run={() => startComment({ page: p.id, part: b.id })}
                    >
                      Comment
                    </Item>
                    <hr />
                    <Item
                      icon={Trash2}
                      bad
                      run={() => {
                        store.patch(
                          p.id,
                          (x) => ({
                            ...x,
                            parts: x.parts.filter((y) => y.id !== b.id),
                          }),
                          "Deleted a beat",
                        );
                        setUi({
                          beat: (p.parts[i - 1] || p.parts[i + 1])?.id || "",
                        });
                      }}
                    >
                      Delete beat
                    </Item>
                  </>,
                )
              }
            />
          )}
        </div>
      </div>
    </>
  );
}
