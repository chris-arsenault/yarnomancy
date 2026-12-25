import { Fragment, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock,
  CornerDownRight,
  Crosshair,
  Ellipsis,
  EyeOff,
  Filter,
  Link2Off,
  Merge,
  MessageSquare,
  Plus,
  Spline,
  StickyNote,
  Tag,
  Text as Lines,
  Trash2,
  Waypoints,
} from "lucide-react";
import {
  beatsOf,
  block,
  consequences,
  GUIDE,
  neighbours,
  page,
  storyKinds as tale,
  type Block,
  type Book,
  type Chronology,
  type Page,
} from "./model";
import { rehome } from "./merge";
import { store, useHydrate, useStudio } from "./store";
import { ThreadLines } from "./ThreadLines";
import { Ask, Glyph, Icon, Item, Pick, pop } from "./ui";
import { focusOn, Plain, Rich } from "./Text";
import {
  nameOf,
  shortName,
  jump,
  live,
  openEntry,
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
const pluralKind: Record<string, string> = {
  Thread: "Threads",
  Arc: "Character arcs",
  Event: "Events",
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
  const { key, book } = useStudio().state!;
  const planIds = book.pages
    .filter((p) => tale.includes(p.kind))
    .map((p) => p.id);
  const ready = useHydrate(planIds);
  if (!ready) return <p className="none">Loading threads…</p>;
  return <Lanes key={key} />;
}
function Lanes() {
  const { state } = useStudio();
  const u = useUi();
  const { book, selection: edition, findings } = state!;
  const readOnly = !!edition.frozen;
  const fullStory = threadScenes(book);
  const topFolderOf = (placeId: string) => {
    let cur = book.order.find((o) => o.id === placeId);
    let top = "";
    while (cur?.parent) {
      top = cur.parent;
      cur = book.order.find((o) => o.id === cur!.parent);
    }
    return top;
  };
  const topFolders = (() => {
    const ids: string[] = [];
    for (const s of fullStory) {
      const top = topFolderOf(s.place.id);
      if (top && !ids.includes(top)) ids.push(top);
    }
    return ids;
  })();
  const parentFolders = (() => {
    const ids: string[] = [];
    for (const s of fullStory) {
      if (s.place.parent && !ids.includes(s.place.parent))
        ids.push(s.place.parent);
    }
    return ids;
  })();
  const [scopeFolder, setScopeFolder] = useState("");
  const [kinds, setKinds] = useState<string[]>(["Thread", "Arc", "Event"]);
  const [focus, setFocus] = useState(false);
  const [activeOnly, setActiveOnly] = useState(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  const story = scopeFolder
    ? fullStory.filter((s) => topFolderOf(s.place.id) === scopeFolder)
    : fullStory;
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
  const [folded, setFolded] = useState<string[]>(() =>
    fullStory.length > 20 ? parentFolders : [],
  );
  const [mode, setMode] = useState<"reading" | "chronology">("reading");
  const seat = (p: Page) =>
    p.kind === "Event" ? Infinity : seats.indexOf(p.id) + 1 || seats.length + 1;
  const allPlans = planned(book).sort((a, b) =>
    seat(a) === seat(b) ? 0 : seat(a) - seat(b),
  );
  const detail = useRef<HTMLDivElement>(null);
  const all = allPlans.flatMap((p) => p.parts.map((b) => ({ p, b })));
  const at = all.find((x) => x.b.id === u.beat) || all[0];
  const atCardId = at?.b.destination
    ? book.order.find((o) => o.id === at.b.destination)?.page || ""
    : "";
  useHydrate(atCardId ? [atCardId] : []);
  const tone = (p: Page) => tones[allPlans.indexOf(p) % tones.length];
  const connectedPlanIds = (() => {
    if (!focus || !at) return null;
    const set = new Set<string>([at.p.id]);
    const beatOwner = new Map(all.map((x) => [x.b.id, x.p.id]));
    for (const x of all) {
      if (x.p.id === at.p.id) {
        x.b.threads.forEach((t) => set.add(t));
        x.b.because.forEach((bid) => {
          const owner = beatOwner.get(bid);
          if (owner) set.add(owner);
        });
        if (x.b.event) set.add(x.b.event);
      } else {
        if (x.b.threads.includes(at.p.id)) set.add(x.p.id);
        if (x.b.event === at.p.id) set.add(x.p.id);
        if (x.b.because.some((bid) => beatOwner.get(bid) === at.p.id))
          set.add(x.p.id);
      }
    }
    return set;
  })();
  const planHasBeatInScope = (p: Page) => {
    if (p.parts.some((b) => b.destination && col.has(b.destination)))
      return true;
    if (
      beatsOf(book, p).some((x) => x.b.destination && col.has(x.b.destination))
    )
      return true;
    if (
      p.kind === "Event" &&
      all.some(
        (x) =>
          x.b.event === p.id && x.b.destination && col.has(x.b.destination),
      )
    )
      return true;
    return false;
  };
  const filteredByKindAndFocus = allPlans.filter(
    (p) =>
      kinds.includes(p.kind) &&
      (!connectedPlanIds || connectedPlanIds.has(p.id)),
  );
  const inactiveCount = filteredByKindAndFocus.filter(
    (p) => !planHasBeatInScope(p),
  ).length;
  const plans = activeOnly
    ? filteredByKindAndFocus.filter(
        (p) => planHasBeatInScope(p) || at?.p.id === p.id,
      )
    : filteredByKindAndFocus;
  const toggleKind = (k: string) =>
    setKinds((was) =>
      was.includes(k)
        ? was.length > 1
          ? was.filter((x) => x !== k)
          : was
        : [...was, k],
    );
  const toggleGroup = (k: string) =>
    setClosedGroups((was) =>
      was.includes(k) ? was.filter((x) => x !== k) : [...was, k],
    );
  const showToolbar =
    allPlans.length > 4 || topFolders.length > 1 || fullStory.length > 20;
  const visibleParentFolders = (() => {
    const ids: string[] = [];
    for (const s of story) {
      if (s.place.parent && !ids.includes(s.place.parent))
        ids.push(s.place.parent);
    }
    return ids;
  })();
  const allFolded =
    visibleParentFolders.length > 0 &&
    visibleParentFolders.every((id) => folded.includes(id));
  const toggleAllFolders = () =>
    setFolded(allFolded ? [] : visibleParentFolders);
  const kindCounts = (k: string) => allPlans.filter((p) => p.kind === k).length;
  const toolbar = showToolbar && (
    <div className="th-bar" role="toolbar" aria-label="Filter threads">
      {topFolders.length > 1 && mode === "reading" && (
        <select
          aria-label="Filter by section"
          value={scopeFolder}
          onChange={(e) => {
            const next = e.target.value;
            setScopeFolder(next);
            setActiveOnly(!!next);
            setFolded(next ? [] : fullStory.length > 20 ? parentFolders : []);
          }}
        >
          <option value="">All sections ({fullStory.length})</option>
          {topFolders.map((fid) => {
            const p = book.pages.find(
              (x) => x.id === book.order.find((o) => o.id === fid)?.page,
            );
            const n = fullStory.filter(
              (s) => topFolderOf(s.place.id) === fid,
            ).length;
            return (
              <option key={fid} value={fid}>
                {p?.title || fid} ({n})
              </option>
            );
          })}
        </select>
      )}
      <div className="seg" role="group" aria-label="Plan kinds">
        {(["Thread", "Arc", "Event"] as const)
          .filter((k) => kindCounts(k) > 0)
          .map((k) => (
            <button
              key={k}
              aria-pressed={kinds.includes(k)}
              onClick={() => toggleKind(k)}
            >
              {pluralKind[k]} · {kindCounts(k)}
            </button>
          ))}
      </div>
      {at && allPlans.length > 2 && (
        <button
          className={"quiet mode-btn" + (focus ? " on" : "")}
          aria-pressed={focus}
          data-tip="Show only the selected thread and those connected to it"
          onClick={() => setFocus((v) => !v)}
        >
          <Crosshair aria-hidden />
          Focus
        </button>
      )}
      {inactiveCount > 0 && mode === "reading" && (
        <button
          className={"quiet mode-btn" + (activeOnly ? " on" : "")}
          aria-pressed={activeOnly}
          data-tip="Hide threads with no beats in the visible sections"
          onClick={() => setActiveOnly((v) => !v)}
        >
          <Filter aria-hidden />
          {activeOnly
            ? `Active only (+${inactiveCount} hidden)`
            : `Hide ${inactiveCount} inactive`}
        </button>
      )}
      {visibleParentFolders.length > 0 && mode === "reading" && (
        <button
          className="quiet"
          onClick={toggleAllFolders}
          data-tip={allFolded ? "Expand all sections" : "Collapse all sections"}
        >
          {allFolded ? (
            <ChevronRight aria-hidden />
          ) : (
            <ChevronDown aria-hidden />
          )}
          {allFolded ? "Expand all" : "Collapse all"}
        </button>
      )}
    </div>
  );
  const eras = book.library
    .filter((x) => !x.removed && x.kind === "Era")
    .sort(
      (a, b) =>
        (a.time?.order ?? Number.MAX_SAFE_INTEGER) -
          (b.time?.order ?? Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title),
    );
  const eraRank = new Map(eras.map((er, idx) => [er.id, idx]));
  const effectiveTime = (b: Block): Chronology | undefined => {
    if (b.time && (b.time.era || b.time.order !== undefined)) return b.time;
    const i = b.destination ? (col.get(b.destination) ?? -1) : -1;
    const cardTime = i >= 0 ? story[i]?.card.time : undefined;
    return cardTime && (cardTime.era || cardTime.order !== undefined)
      ? cardTime
      : undefined;
  };
  const hasChronology =
    eras.length > 0 ||
    all.some((x) => !!effectiveTime(x.b)) ||
    story.some((s) => !!(s.card.time?.era || s.card.time?.order !== undefined));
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
  if (!allPlans.length)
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
  // With folders (typed or plain), columns are headed by their folder and can collapse.
  const staged = story.some((s) => s.place.stage);
  const hasFolders = story.some((s) => !!s.place.parent);
  const folder = (id: string) =>
    book.pages.find((p) => p.id === book.order.find((o) => o.id === id)?.page);
  const toggleFolder = (id: string) =>
    setFolded((was) =>
      was.includes(id) ? was.filter((x) => x !== id) : [...was, id],
    );
  const pickSubject = (el: Element, p: Page) =>
    pop(
      el,
      "Subject",
      <Pick
        label="What this thread, arc or event is about"
        items={book.library.filter((x) => !x.removed && x.kind !== GUIDE)}
        text={(x) => x.title}
        row={(x) => ({
          mark: <Icon kind={x.kind} />,
          note: x.kind,
          on: x.id === p.subject,
        })}
        choose={(x) =>
          store.patch(
            p.id,
            (y) => ({ ...y, subject: x.id }),
            "Linked subject to " + p.title,
          )
        }
        extra={() =>
          p.subject && (
            <Item
              icon={Link2Off}
              run={() =>
                store.patch(
                  p.id,
                  (y) => ({ ...y, subject: "" }),
                  "Cleared subject",
                )
              }
            >
              No subject
            </Item>
          )
        }
      />,
    );

  // Chronology view groups beats into era + time slots instead of storyboard order.
  const chronoSlots = (() => {
    if (mode !== "chronology") return [];
    type Slot = {
      key: string;
      era: string;
      eraTitle: string;
      eraOrder: number;
      order: number;
      label: string;
      placeId?: string;
    };
    const byKey = new Map<string, Slot>();
    for (const s of story) {
      const t = s.card.time;
      if (!t || (!t.era && t.order === undefined)) continue;
      const er = t.era || "";
      const ord = t.order ?? Number.MAX_SAFE_INTEGER;
      const key = `${er}|${ord}|card:${s.place.id}`;
      byKey.set(key, {
        key,
        era: er,
        eraTitle: eras.find((e) => e.id === er)?.title || "Timeline",
        eraOrder: er ? (eraRank.get(er) ?? 9999) : 9998,
        order: ord,
        label:
          (t.order !== undefined
            ? `${t.order}${t.end !== undefined && t.end !== t.order ? `–${t.end}` : ""} · `
            : "") + shortName(s.card, book),
        placeId: s.place.id,
      });
    }
    for (const { b } of all) {
      const t = effectiveTime(b);
      if (!t) continue;
      const er = t.era || "";
      const ord = t.order ?? Number.MAX_SAFE_INTEGER;
      const cardSlot =
        b.destination &&
        [...byKey.values()].find(
          (slot) =>
            slot.placeId === b.destination &&
            slot.era === er &&
            slot.order === ord,
        );
      if (cardSlot) continue;
      const key = `${er}|${ord}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          era: er,
          eraTitle: eras.find((e) => e.id === er)?.title || "Timeline",
          eraOrder: er ? (eraRank.get(er) ?? 9999) : 9998,
          order: ord,
          label:
            t.order !== undefined
              ? `${t.order}${t.end !== undefined && t.end !== t.order ? `–${t.end}` : ""}`
              : eras.find((e) => e.id === er)?.title || "Dated",
        });
      }
    }
    return [...byKey.values()].sort(
      (a, b) =>
        a.eraOrder - b.eraOrder ||
        a.order - b.order ||
        a.label.localeCompare(b.label),
    );
  })();
  const chronoKeyOf = (b: Block) => {
    const t = effectiveTime(b);
    if (!t) return "";
    const er = t.era || "";
    const ord = t.order ?? Number.MAX_SAFE_INTEGER;
    const cardMatch =
      b.destination &&
      chronoSlots.find(
        (s) => s.placeId === b.destination && s.era === er && s.order === ord,
      );
    if (cardMatch) return cardMatch.key;
    const exact = chronoSlots.find((s) => s.key === `${er}|${ord}`);
    return exact?.key || "";
  };

  if (mode === "chronology") {
    const undated = all.some((x) => !chronoKeyOf(x.b));
    const eraHeads = chronoSlots.map((s) => s.eraTitle);
    const cols = chronoSlots.map(() => "minmax(96px, 1fr)");
    return (
      <div className="th">
        {toolbar}
        <div className="th-scroll">
          <div
            className="tg"
            style={{
              gridTemplateColumns: `240px ${cols.join(" ")} ${undated ? "104px" : "40px"}`,
            }}
          >
            <ThreadLines
              book={book}
              plans={plans}
              tone={tone}
              beat={at?.b.id}
            />
            {chronoSlots.length > 0 && (
              <>
                <div className="corner" />
                {runs(eraHeads, (x) => x).map((run, i) => (
                  <div
                    key={i}
                    className="over"
                    style={{ gridColumn: "span " + run.length }}
                  >
                    <span>{run[0]}</span>
                  </div>
                ))}
                <div />
              </>
            )}
            <div className="corner th-head">
              {!readOnly && (
                <button
                  className="quiet"
                  onClick={(e) => fresh(e.currentTarget)}
                >
                  <Plus aria-hidden />
                  Thread
                </button>
              )}
              <button
                className="quiet mode-btn on"
                data-tip="Switch back to storyboard reading order"
                onClick={() => setMode("reading")}
              >
                <Clock aria-hidden />
                Chronology
              </button>
            </div>
            {chronoSlots.map((slot) => (
              <button
                key={slot.key}
                className="col"
                data-tip={slot.eraTitle + " · " + slot.label}
                onClick={() => slot.placeId && jump(slot.placeId)}
              >
                <span>{slot.label}</span>
              </button>
            ))}
            <div className="col still" data-tip="Beats without structured time">
              <Clock aria-hidden />
              {undated && "Undated"}
            </div>
            {plans.map((p) => {
              const lane = beatsOf(book, p);
              const subj = p.subject
                ? book.library.find((x) => x.id === p.subject)
                : undefined;
              const undatedBeats = p.parts.filter((b) => !chronoKeyOf(b));
              return (
                <Fragment key={p.id}>
                  <div
                    className="nm"
                    data-row={p.id}
                    style={{ color: tone(p) }}
                  >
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
                    {subj && (
                      <button
                        className="quiet th-sub"
                        onClick={() => openEntry(subj.id)}
                      >
                        <Icon kind={subj.kind} />
                        {subj.title}
                      </button>
                    )}
                    {(!!p.synopsis.trim() || at?.p.id === p.id) && (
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
                    )}
                  </div>
                  {chronoSlots.map((slot) => {
                    const beats = p.parts.filter(
                      (b) => chronoKeyOf(b) === slot.key,
                    );
                    const joined = lane.filter(
                      (x) => x.p !== p && chronoKeyOf(x.b) === slot.key,
                    );
                    return (
                      <div
                        key={slot.key}
                        className={
                          "cl" + (beats.length || joined.length ? "" : " none")
                        }
                        style={{ color: tone(p) }}
                      >
                        {beats.map((b) => dot(p, b))}
                        {joined.map((x) => (
                          <button
                            key={x.b.id}
                            className="bt join"
                            data-tip={label(x.b)}
                            onClick={() => show(x.b)}
                          >
                            <span className="with">with {x.p.title}</span>
                            <span className="said">{label(x.b)}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                  <div
                    className={"cl last" + (undatedBeats.length ? "" : " none")}
                  >
                    {undatedBeats.map((b) => dot(p, b))}
                  </div>
                </Fragment>
              );
            })}
          </div>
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

  // Build visible reading-order columns, collapsing folded top-level folders into one column.
  type Group =
    | {
        kind: "folder";
        folderId: string;
        items: ((typeof story)[number] & { i: number })[];
      }
    | {
        kind: "strip";
        id: string;
        quiet: boolean;
        wide: boolean;
        list: ((typeof story)[number] & { i: number })[];
      };
  const indexed = story.map((s, i) => ({ ...s, i }));
  const groups: Group[] = [];
  for (const run of runs(indexed, (s) => {
    const f = s.place.parent;
    return f && folded.includes(f) ? "fold:" + f : "open";
  })) {
    const f = run[0].place.parent;
    if (f && folded.includes(f)) {
      groups.push({ kind: "folder", folderId: f, items: run });
    } else {
      for (const list of runs(run, (s) => used.has(s.i))) {
        const quiet = !!used.size && !used.has(list[0].i);
        const wide = !quiet || list.some((s) => open.includes(s.place.id));
        groups.push({ kind: "strip", id: list[0].place.id, quiet, wide, list });
      }
    }
  }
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
  const toggle = (list: typeof story, wide: boolean) => {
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
  const groupWidth = (g: Group) =>
    g.kind === "folder" ? 1 : +g.quiet + (g.wide ? g.list.length : 0);
  const groupColumn = (n: number) =>
    groups.slice(0, n).reduce((sum, x) => sum + groupWidth(x), 2);
  const hiding = all.some((x) => position(x.b) < 0);
  const columns = groups.flatMap((g) => {
    if (g.kind === "folder") return ["minmax(128px, 168px)"];
    return [
      ...(g.quiet ? ["24px"] : []),
      ...(g.wide
        ? g.list.map((s) => {
            const n = crowd(s.place.id);
            return `minmax(${n * 72}px, ${n}fr)`;
          })
        : []),
    ];
  });
  const heads = groups.flatMap((g) => {
    if (g.kind === "folder") return [g.folderId];
    const parents = g.list.map((s) => s.place.parent);
    const one = parents.every((x) => x === parents[0]) ? parents[0] : "";
    return [...(g.quiet ? [one] : []), ...(g.wide ? parents : [])];
  });
  const groupKinds =
    plans.length > 6 && new Set(plans.map((p) => p.kind)).size > 1;
  const planRows: (
    | { type: "header"; kind: string; count: number }
    | { type: "plan"; plan: Page }
  )[] = [];
  if (groupKinds) {
    for (const k of ["Thread", "Arc", "Event"]) {
      const bucket = plans.filter((p) => p.kind === k);
      if (!bucket.length) continue;
      planRows.push({ type: "header", kind: k, count: bucket.length });
      if (!closedGroups.includes(k)) {
        for (const p of bucket) planRows.push({ type: "plan", plan: p });
      }
    }
  } else {
    for (const p of plans) planRows.push({ type: "plan", plan: p });
  }
  const renderedPlans = planRows
    .filter((r): r is { type: "plan"; plan: Page } => r.type === "plan")
    .map((r) => r.plan);
  const totalGridCols = columns.length + 2;
  return (
    <div className="th">
      {toolbar}
      <div className="th-scroll">
        <div
          className="tg"
          style={{
            gridTemplateColumns: `240px ${columns.join(" ")} ${hiding ? "88px" : "32px"}`,
          }}
        >
          <ThreadLines
            book={book}
            plans={renderedPlans}
            tone={tone}
            beat={at?.b.id}
          />
          {hasFolders && (
            <>
              <div className="corner" />
              {runs(heads, (id) => id).map((run, i) => {
                const fid = run[0];
                const isFolded = !!fid && folded.includes(fid);
                return (
                  <div
                    key={i}
                    className={"over" + (isFolded ? " folded" : "")}
                    style={{ gridColumn: "span " + run.length }}
                  >
                    {fid ? (
                      <button
                        className="over-btn"
                        aria-expanded={!isFolded}
                        data-tip={
                          isFolded
                            ? "Expand " + folder(fid)?.title
                            : "Collapse " + folder(fid)?.title
                        }
                        onClick={() => toggleFolder(fid)}
                      >
                        {isFolded ? (
                          <ChevronRight aria-hidden />
                        ) : (
                          <ChevronDown aria-hidden />
                        )}
                        <span>{folder(fid)?.title}</span>
                      </button>
                    ) : (
                      <span />
                    )}
                  </div>
                );
              })}
              <div />
            </>
          )}
          <div className="corner th-head">
            {!readOnly && (
              <button className="quiet" onClick={(e) => fresh(e.currentTarget)}>
                <Plus aria-hidden />
                Thread
              </button>
            )}
            {hasChronology && (
              <button
                className="quiet mode-btn"
                data-tip="Order beats by in-world era and time"
                onClick={() => setMode("chronology")}
              >
                <Clock aria-hidden />
                Chronology
              </button>
            )}
          </div>
          {groups.map((g, n) =>
            g.kind === "folder" ? (
              <button
                key={"f-" + g.folderId}
                className="col folded"
                data-tip={`Expand ${folder(g.folderId)?.title} (${g.items.length} ${g.items.length === 1 ? "page" : "pages"})`}
                onClick={() => toggleFolder(g.folderId)}
              >
                <span>
                  {g.items.length} {g.items.length === 1 ? "page" : "pages"}
                </span>
              </button>
            ) : (
              <Fragment key={g.id}>
                {g.quiet && (
                  <button
                    className="fold"
                    style={{
                      gridColumn: groupColumn(n),
                      gridRow: `${hasFolders ? 2 : 1} / span ${planRows.length + 1}`,
                    }}
                    aria-expanded={g.wide}
                    aria-label={
                      (g.wide ? "Fold " : "Show ") +
                      (g.list.length === 1
                        ? "a page"
                        : g.list.length + " pages") +
                      " with no beats"
                    }
                    data-tip={g.wide ? "Fold these pages" : about(g.list)}
                    onClick={() => toggle(g.list, g.wide)}
                    onDragEnter={() =>
                      !g.wide && carried && toggle(g.list, g.wide)
                    }
                  >
                    <span aria-hidden>{g.wide ? "<|>" : ">|<"}</span>
                  </button>
                )}
                {g.wide &&
                  g.list.map(({ place: o, card }) => (
                    <button
                      key={o.id}
                      className="col"
                      data-tip={nameOf(card)}
                      onClick={() => jump(o.id)}
                    >
                      <span>
                        {staged ? shortName(card, book) : nameOf(card)}
                      </span>
                    </button>
                  ))}
              </Fragment>
            ),
          )}
          <div className="col still" data-tip="Beats the audience never sees">
            <EyeOff aria-hidden />
            {hiding && "Not shown"}
          </div>
          {planRows.map((entry) => {
            if (entry.type === "header") {
              const closed = closedGroups.includes(entry.kind);
              return (
                <div
                  key={"grp-" + entry.kind}
                  className="th-grp"
                  style={{ gridColumn: `1 / span ${totalGridCols}` }}
                >
                  <button
                    className="th-grp-btn"
                    aria-expanded={!closed}
                    onClick={() => toggleGroup(entry.kind)}
                  >
                    {closed ? (
                      <ChevronRight aria-hidden />
                    ) : (
                      <ChevronDown aria-hidden />
                    )}
                    <span>{pluralKind[entry.kind]}</span>
                    <b className="n">{entry.count}</b>
                  </button>
                </div>
              );
            }
            const p = entry.plan;
            const lane = beatsOf(book, p);
            const spots = lane.map((x) => position(x.b)).filter((i) => i >= 0);
            const from = Math.min(...spots),
              to = Math.max(...spots);
            const hidden = p.parts.filter((b) => position(b) < 0);
            const shows =
              p.kind === "Event"
                ? all.filter((x) => x.b.event === p.id && x.p !== p)
                : [];
            const subj = p.subject
              ? book.library.find((x) => x.id === p.subject)
              : undefined;
            const showSynopsis = !!p.synopsis.trim() || at?.p.id === p.id;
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
                  {subj && (
                    <button
                      className="quiet th-sub"
                      onClick={() => openEntry(subj.id)}
                    >
                      <Icon kind={subj.kind} />
                      {subj.title}
                    </button>
                  )}
                  {showSynopsis && (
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
                  )}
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
                            <Item icon={Tag} run={() => pickSubject(el, p)}>
                              {subj ? `Subject: ${subj.title}` : "Set subject…"}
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
                {groups.flatMap((g) => {
                  if (g.kind === "folder") {
                    const idxs = new Set(g.items.map((x) => x.i));
                    const beats = p.parts.filter((b) => idxs.has(position(b)));
                    const joined = lane.filter(
                      (x) => x.p !== p && idxs.has(position(x.b)),
                    );
                    const echo = shows.filter((x) => idxs.has(position(x.b)));
                    const minI = g.items[0].i,
                      maxI = g.items.at(-1)!.i;
                    const total = beats.length + joined.length + echo.length;
                    const singleOwn =
                      beats.length === 1 && !joined.length && !echo.length;
                    const singleEcho =
                      echo.length === 1 && !beats.length && !joined.length;
                    const singleJoin =
                      joined.length === 1 && !beats.length && !echo.length;
                    const hasSelected =
                      !!at &&
                      (beats.some((b) => b.id === at.b.id) ||
                        joined.some((x) => x.b.id === at.b.id) ||
                        echo.some((x) => x.b.id === at.b.id));
                    const summaryParts = [
                      beats.length
                        ? `${beats.length} ${beats.length === 1 ? "beat" : "beats"}`
                        : "",
                      joined.length ? `+${joined.length} shared` : "",
                      echo.length
                        ? `${echo.length} ${echo.length === 1 ? "mention" : "mentions"}`
                        : "",
                    ].filter(Boolean);
                    const tipLines = [
                      ...beats.map((b) => "• " + label(b)),
                      ...joined.map(
                        (x) => `• (with ${x.p.title}) ${label(x.b)}`,
                      ),
                      ...echo.map((x) => `• (${x.p.title}) ${label(x.b)}`),
                      `Click to expand ${folder(g.folderId)?.title || "section"}`,
                    ];
                    const firstBeat = beats[0] || joined[0]?.b || echo[0]?.b;
                    return [
                      <div
                        key={"f-" + g.folderId}
                        className={
                          "cl folded" +
                          (maxI >= from && minI <= to ? " run" : "") +
                          (total ? "" : " none")
                        }
                        style={{ color: tone(p) }}
                      >
                        {singleOwn ? (
                          dot(p, beats[0])
                        ) : singleEcho ? (
                          <button
                            className={"bt echo" + (hasSelected ? " on" : "")}
                            data-tip={echo[0].p.title + ": " + label(echo[0].b)}
                            onClick={() => show(echo[0].b)}
                          >
                            <span>{echo[0].p.title}</span>
                          </button>
                        ) : singleJoin ? (
                          <button
                            className={"bt join" + (hasSelected ? " on" : "")}
                            data-tip={`with ${joined[0].p.title}: ${label(joined[0].b)}`}
                            onClick={() => show(joined[0].b)}
                          >
                            <span className="with">
                              with {joined[0].p.title}
                            </span>
                            <span className="said">{label(joined[0].b)}</span>
                          </button>
                        ) : total > 0 ? (
                          <button
                            className={
                              "bt cluster" +
                              (!beats.length ? " echo" : "") +
                              (hasSelected ? " on" : "")
                            }
                            data-dot={
                              beats.length
                                ? beats.map((b) => b.id).join(" ")
                                : undefined
                            }
                            data-tip={tipLines.join("\n")}
                            onClick={() => {
                              if (firstBeat) show(firstBeat);
                              toggleFolder(g.folderId);
                            }}
                          >
                            <span>{summaryParts.join(" · ")}</span>
                          </button>
                        ) : null}
                      </div>,
                    ];
                  }
                  if (!g.wide) return [];
                  return g.list.map(({ place: o, card, i }) => {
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
                  });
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
function BeatTime({ p, part }: { p: string; part: string }) {
  const { book } = useStudio().state!;
  const b = store.page(p)?.parts.find((x) => x.id === part);
  if (!b) return null;
  const eras = book.library
    .filter((x) => !x.removed && x.kind === "Era")
    .sort((a, z) => (a.time?.order ?? 0) - (z.time?.order ?? 0));
  const cur = b.time || {};
  const set = (next: Chronology) => {
    const clean: Chronology = {};
    if (next.era) clean.era = next.era;
    if (next.order !== undefined) clean.order = next.order;
    if (next.end !== undefined) clean.end = next.end;
    store.part(
      p,
      part,
      { time: Object.keys(clean).length ? clean : null },
      "Changed beat chronology",
      part + "time",
    );
  };
  return (
    <div className="card beat-question">
      {eras.length > 0 && (
        <label>
          Era
          <select
            value={cur.era || ""}
            onChange={(e) => set({ ...cur, era: e.target.value })}
          >
            <option value="">None</option>
            {eras.map((er) => (
              <option key={er.id} value={er.id}>
                {er.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Time (year / tick)
        <input
          type="number"
          value={cur.order ?? ""}
          placeholder="0"
          onChange={(e) =>
            set({
              ...cur,
              order: e.target.value === "" ? undefined : Number(e.target.value),
            })
          }
        />
      </label>
      <label>
        End (optional)
        <input
          type="number"
          value={cur.end ?? ""}
          placeholder="Optional"
          onChange={(e) =>
            set({
              ...cur,
              end: e.target.value === "" ? undefined : Number(e.target.value),
            })
          }
        />
      </label>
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
          {(b.time || !readOnly) && (
            <button
              className="quiet"
              disabled={readOnly}
              onClick={(e) =>
                pop(
                  e.currentTarget,
                  "Chronology",
                  <BeatTime p={p.id} part={b.id} />,
                )
              }
            >
              <Clock aria-hidden />
              {b.time?.era || b.time?.order !== undefined
                ? [
                    book.library.find((x) => x.id === b.time?.era)?.title,
                    b.time?.order !== undefined
                      ? `${b.time.order}${b.time.end !== undefined && b.time.end !== b.time.order ? `–${b.time.end}` : ""}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Time…"}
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
