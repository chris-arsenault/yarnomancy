import { Fragment, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  CircleHelp,
  Ellipsis,
  EyeOff,
  Link2Off,
  MessageSquare,
  Plus,
  Spline,
  StickyNote,
  Text as Lines,
  Trash2,
  Waypoints,
} from "lucide-react";
import {
  block,
  page,
  storyKinds as tale,
  type Block,
  type Page,
} from "./model";
import { store, useStudio } from "./store";
import { Ask, Glyph, Icon, Item, Pick, pop } from "./ui";
import { focusOn, Plain, Rich } from "./Text";
import {
  nameOf,
  jump,
  live,
  people,
  pickScene,
  threadScenes,
  setUi,
  useUi,
} from "./studio";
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
let carried: { p: string; b: string } | undefined;
export function Threads() {
  const { state } = useStudio();
  const u = useUi();
  const { book, selection: edition, findings } = state!;
  const readOnly = !!edition.frozen;
  const story = threadScenes(book);
  const col = new Map(story.map((s, i) => [s.place.id, i]));
  const plans = book.pages
    .filter((p) => tale.includes(p.kind))
    .sort(
      (a, b) =>
        tale.indexOf(a.kind) - tale.indexOf(b.kind) ||
        a.title.localeCompare(b.title),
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
  const addBeat = (p: Page, destination: string) => {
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
  const label = (b: Block) => b.body.replace(/[*_#>]/g, "") || "Untitled beat";
  const show = (b: Block) =>
    setUi({ beat: b.id, comment: "", draft: undefined });
  const dot = (p: Page, b: Block) => {
    const talk = findings.some((f) => live(f) && f.part === b.id);
    return (
      <button
        key={b.id}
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
  return (
    <div className="th">
      <div
        className="tg"
        style={{
          gridTemplateColumns: `168px repeat(${story.length}, minmax(56px, 1fr)) 88px`,
          minWidth: 256 + story.length * 56,
        }}
      >
        <div className="corner">
          {!readOnly && (
            <button className="quiet" onClick={(e) => fresh(e.currentTarget)}>
              <Plus aria-hidden />
              Thread
            </button>
          )}
        </div>
        {story.map(({ place: o, card }) => (
          <button
            key={o.id}
            className="col"
            data-tip={nameOf(card)}
            onClick={() => jump(o.id)}
          >
            <span>{nameOf(card)}</span>
          </button>
        ))}
        <div className="col still" data-tip="Beats the audience never sees">
          <EyeOff aria-hidden />
          Not shown
        </div>
        {plans.map((p) => {
          const spots = p.parts.map(position).filter((i) => i >= 0);
          const from = Math.min(...spots),
            to = Math.max(...spots);
          const hidden = p.parts.filter((b) => position(b) < 0);
          const shows =
            p.kind === "Event"
              ? all.filter((x) => x.b.event === p.id && x.p !== p)
              : [];
          return (
            <Fragment key={p.id}>
              <div className="nm" style={{ color: tone(p) }}>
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
                              const linked = book.pages
                                .filter((x) =>
                                  x.parts.some((b) => b.event === p.id),
                                )
                                .map((x) => ({
                                  ...x,
                                  parts: x.parts.map((b) =>
                                    b.event === p.id ? { ...b, event: "" } : b,
                                  ),
                                }));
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
                const beats = p.parts.filter((b) => position(b) === i);
                const echo = shows.filter((x) => position(x.b) === i);
                return (
                  <div
                    key={o.id}
                    className={
                      "cl" +
                      (i >= from && i <= to ? " run" : "") +
                      (beats.length || echo.length ? "" : " none")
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
                    {!beats.length && !readOnly && (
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
  const src = story[at];
  const i = p.parts.indexOf(b);
  const prior = p.parts
    .slice(0, i)
    .reverse()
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
