import { ExportButton, GameLink, ManuscriptExportButton } from "./Game";
import { Fragment, useState, type DragEvent, type KeyboardEvent } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Compass,
  Ellipsis,
  GitBranch,
  Inbox,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  Play,
  Plus,
  Repeat2,
  Rows3,
  SquareSplitVertical,
  Trash2,
} from "lucide-react";
import {
  block,
  children,
  afterTree,
  move,
  ordered,
  page,
  source,
  type Block,
  type Book,
  type Page,
  type Place,
} from "./model";
import { contents, isFolder, locked, roomy, typeOf, type Gap } from "./folders";
import { addTo, GapButton, setStage } from "./FolderMenus";
import { store, useHydrate, useStudio } from "./store";
import { Art, Ask, cardName, Glyph, Icon, Item, Pick, pop } from "./ui";
import { Plain } from "./Text";
import {
  nameOf,
  addCard,
  Conditions,
  describeReveals,
  Face,
  foldReveals,
  go,
  groupReveals,
  isGameplay,
  jump,
  cardKinds,
  layoutOf,
  KindMenu,
  live,
  name,
  scenes,
  sectionWord,
  setUi,
  shift,
  shortName,
  speakers,
  unfolded,
  useTones,
  useUi,
  when,
} from "./studio";
import { cardMenu, runs } from "./Manuscript";
import { choosePassages, slotText } from "./Passage";
import { Thread, Compose } from "./Comments";

const isGap = (x: Place | Gap): x is Gap => "folder" in x;
const say = (n: number, w: string) => n + " " + w + (n === 1 ? "" : "s");
const within = (b: Book, act: string) =>
  children(b.order, act).filter(
    (o) =>
      !isFolder(
        b,
        b.pages.find((p) => p.id === o.page),
      ),
  ).length;
const wordsWithin = (b: Book, act: string) =>
  children(b.order, act).reduce((sum, o) => {
    const p = b.pages.find((x) => x.id === o.page);
    if (!p || isFolder(b, p)) return sum;
    if (p.loaded === false && p.stats) return sum + (p.stats.words ?? 0);
    return (
      sum +
      p.parts.reduce(
        (n, part) => n + part.body.split(/\s+/).filter(Boolean).length,
        0,
      )
    );
  }, 0);
const shortWords = (n: number) =>
  n >= 1000
    ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k words"
    : say(n, "word");
const count = (p: Page) => {
  const st = p.loaded === false ? p.stats : undefined;
  if (isGameplay(p)) {
    const units = st
      ? (st.units ?? 0)
      : p.parts.filter((b) => b.kind === "unit").length;
    const rules = st
      ? (st.rules ?? 0)
      : p.parts.filter((b) => b.kind === "requirement").length;
    return units && rules
      ? `${say(units, "unit")} · ${say(rules, "rule")}`
      : units
        ? say(units, "unit")
        : rules
          ? say(rules, "rule")
          : "Author-only";
  }
  const panels = st
    ? (st.panels ?? 0)
    : p.parts.filter((b) => b.kind === "panel").length;
  const options = st
    ? (st.options ?? 0)
    : p.parts.filter((b) => b.kind === "option").length;
  const lines = st
    ? (st.lines ?? 0)
    : p.parts.filter((b) => b.kind === "line").length;
  const goals = st
    ? (st.goals ?? 0)
    : p.parts.filter((b) => b.kind === "objective").length;
  const words = st
    ? (st.words ?? 0)
    : p.parts.reduce(
        (n, b) => n + b.body.split(/\s+/).filter(Boolean).length,
        0,
      );
  return panels
    ? say(panels, "panel")
    : layoutOf(p.kind) === "Choice"
      ? say(options, "choice")
      : ["Mission", "Mission briefing"].includes(layoutOf(p.kind))
        ? say(goals, "goal")
        : lines
          ? say(lines, "line")
          : say(words, "word");
};
const gameplayPreview = (b: Book, p: Page) => {
  if (p.loaded === false && p.stats?.gameplay) {
    return p.stats.gameplay
      .slice(0, 3)
      .map((x) => x.replace(/^(\d+)x /, "$1× "))
      .join(" · ");
  }
  return p.parts
    .filter((x) => x.kind === "unit" || x.kind === "requirement")
    .slice(0, 3)
    .map((x) => {
      if (x.kind === "unit") {
        const who =
          (x.target && b.library.find((l) => l.id === x.target)?.title) ||
          x.body.trim();
        const lead = x.count > 0 && who ? `${x.count}× ${who}` : who;
        return x.role ? `${lead} (${x.role})` : lead;
      }
      return x.cue && x.body ? `${x.cue}: ${x.body}` : x.body || x.cue;
    })
    .filter(Boolean)
    .join(" · ");
};
let carried = "";
// Dropping on the left half of a card places before it, the right half after.
function useDrop(drop: (id: string, target: string, after: boolean) => void) {
  const [over, setOver] = useState("");
  return {
    over,
    on: (id: string) => ({
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!carried) return;
        e.preventDefault();
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        setOver(id + (e.clientX > r.left + r.width / 2 ? ">" : "<"));
      },
      onDragLeave: () => setOver(""),
      onDrop: (e: DragEvent<HTMLElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setOver("");
        if (carried && carried !== id) drop(carried, id, over.endsWith(">"));
        carried = "";
      },
    }),
    mark: (id: string) =>
      over === id + "<" ? " before" : over === id + ">" ? " after" : "",
  };
}
const shelves = ["unordered", "banter", "unplaced"] as const;
const shelfNames = {
  unordered: "Discoveries",
  banter: "Banter",
  unplaced: "Unplaced",
};
const onBoard = (b: Book, shelf: string) =>
  b.order.filter((o) => (o.game?.banter ? "banter" : o.mode) === shelf).length;
// Ways to hold pages outside story order, offered by name until they are used.
function moreOrders(at: Element, book: Book) {
  const about = {
    unordered: "Optional pages the audience finds by exploring",
    banter: "Short exchanges that play when their speakers are around",
    unplaced: "Drafts kept out of the story until you place them",
  };
  pop(
    at,
    "More ways to arrange pages",
    <>
      {shelves
        .filter((mode) => !onBoard(book, mode))
        .map((mode) => (
          <Item
            key={mode}
            tip={about[mode]}
            icon={
              { unordered: Compass, banter: MessagesSquare, unplaced: Inbox }[
                mode
              ]
            }
            run={() => setUi({ plan: "/" + mode })}
          >
            {shelfNames[mode]}
          </Item>
        ))}
      <Item
        icon={Rows3}
        tip="The same pages, arranged screen by screen for one audience or playthrough"
        run={() =>
          pop(
            at,
            "Another order",
            <>
              <h4>Another order for the same pages</h4>
              <p className="none">
                Arrange pages screen by screen for one audience or playthrough.
                Story order stays as it is.
              </p>
              <Ask
                label="Name, such as Player view"
                go="Create"
                done={(title) => {
                  const p = {
                    ...page("Experience", title),
                    scopes: [],
                    parts: [block("screen", "First screen")],
                  };
                  store.edit("Added " + title, { pages: [p] });
                  setUi({ plan: p.id });
                }}
              />
            </>,
          )
        }
      >
        Another order…
      </Item>
    </>,
  );
}
export function Board() {
  const { state } = useStudio();
  const { plan } = useUi();
  const { book, selection: edition } = state!;
  const plans = book.pages.filter((p) => p.kind === "Experience");
  const shelf =
    plan === "/banter"
      ? "banter"
      : plan === "/unordered"
        ? "unordered"
        : plan === "/unplaced"
          ? "unplaced"
          : undefined;
  const shown = plans.find((p) => p.id === plan);
  return (
    <div className="bd">
      {(book.order.length > 0 || !edition.frozen) && (
        <div className="orders" role="group" aria-label="Which order to show">
          <button
            aria-pressed={!shown && !shelf}
            onClick={() => setUi({ plan: "" })}
          >
            Story order
          </button>
          {shelves
            .filter((mode) => shelf === mode || onBoard(book, mode) > 0)
            .map((mode) => (
              <button
                key={mode}
                aria-pressed={shelf === mode}
                onClick={() => setUi({ plan: "/" + mode })}
              >
                {shelfNames[mode]} · {onBoard(book, mode)}
              </button>
            ))}
          {shown && edition.frozen && (
            <ExportButton edition={state!.key} experience={shown.id} />
          )}
          {!shown && !shelf && book.order.length > 0 && (
            <>
              <a
                className="presswright-link"
                href={`https://presswright.ahara.io/?yarn_edition=${encodeURIComponent(state!.key)}`}
                target="_blank"
                rel="noopener noreferrer"
                title="Open this edition directly in Presswright for print layout"
              >
                <BookOpen aria-hidden /> Typeset in Presswright
              </a>
              <ManuscriptExportButton
                edition={state!.key}
                filename={edition.product || "manuscript"}
              />
            </>
          )}
          {plans.map((p) => (
            <button
              key={p.id}
              aria-pressed={p === shown}
              onClick={() => setUi({ plan: p.id })}
            >
              {p.title}
            </button>
          ))}
          {!edition.frozen && (
            <button
              className="more-orders"
              onClick={(e) => moreOrders(e.currentTarget, book)}
            >
              <Plus aria-hidden /> More
            </button>
          )}
        </div>
      )}
      {shelf ? (
        <LoosePages mode={shelf} book={book} readOnly={!!edition.frozen} />
      ) : shown ? (
        <Audience
          key={shown.id}
          p={shown}
          book={book}
          readOnly={!!edition.frozen}
        />
      ) : (
        <Story book={book} readOnly={!!edition.frozen} />
      )}
    </div>
  );
}
function LoosePages({
  mode,
  book,
  readOnly,
}: {
  mode: "unordered" | "unplaced" | "banter";
  book: Book;
  readOnly: boolean;
}) {
  const banter = mode === "banter";
  const discovery = mode !== "unplaced";
  const targets = book.order.filter(ordered);
  const [parent, select] = useState("");
  const list = book.order.filter(
    (o) =>
      (o.game?.banter ? "banter" : o.mode) === mode &&
      (!discovery || !parent || o.parent === parent),
  );
  return (
    <section className="loose">
      <h2>
        {banter ? "Banter" : discovery ? "Discoveries" : "Unplaced pages"}
      </h2>
      <p>
        {banter
          ? "Short exchanges for available speakers. Choose Show only if… in a page’s menu to restrict when they play."
          : discovery
            ? "Readers can find these pages anywhere in the act or section they belong to."
            : "These pages stay out of the reader until you place them."}
      </p>
      <div>
        {discovery && (
          <select
            aria-label="Act or section"
            value={parent}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">All acts and sections</option>
            {targets.map((o) => (
              <option key={o.id} value={o.id}>
                {name(o)}
              </option>
            ))}
          </select>
        )}
        {!readOnly && (
          <button
            className="add-loose"

            onClick={(e) => {
              if (mode === "banter")
                return jump(
                  addCard("Dialogue", {
                    mode: "unordered",
                    parent,
                    game: { banter: true, anywhere: !parent },
                  }),
                );
              const at = e.currentTarget;
              const choose = (parent: string) =>
                pop(
                  at,
                  "Choose page kind",
                  <KindMenu
                    choose={(k) =>
                      jump(
                        addCard(k, {
                          parent,
                          mode,
                          game: discovery ? { anywhere: !parent } : undefined,
                        }),
                      )
                    }
                  />,
                );
              if (!discovery || parent) choose(discovery ? parent : "");
              else
                pop(
                  at,
                  "Choose act or section",
                  <>
                    {" "}
                    <Item run={() => choose("")}>Anywhere</Item>
                    {targets.map((o) => (
                      <Item key={o.id} run={() => choose(o.id)}>
                        {name(o)}
                      </Item>
                    ))}
                  </>,
                );
            }}
          >
            <Plus />
            {banter
              ? "Add exchange"
              : discovery
                ? "Add discovery"
                : "Add unplaced page"}
          </button>
        )}
      </div>
      {banter &&
        !readOnly &&
        book.library
          .filter((p) => p.kind === "Banter" && !p.removed)
          .map((p) => (
            <button
              key={p.id}
              onClick={() => {
                void store.hydrate([p.id]).then(() => {
                  const full = store.page(p.id) || p;
                  jump(
                    addCard(
                      "Dialogue",
                      {
                        mode: "unordered",
                        parent,
                        game: { banter: true, anywhere: !parent },
                      },
                      { title: full.title, parts: full.parts },
                    ),
                  );
                });
              }}
            >
              Use shared exchange · {p.title}
            </button>
          ))}
      {list.map((o) => {
        const p = book.pages.find((x) => x.id === o.page)!;
        const at = targets.find((t) => t.id === o.parent);
        return (
          <button className="loose-row" key={o.id} onClick={() => jump(o.id)}>
            <Icon kind={p.kind} />
            <span>{cardName(p.kind)}</span>
            <strong>{p.title}</strong>
            <span>
              {at && name(at)}
              {o.guard && " · " + when(book, o.guard)}
            </span>
          </button>
        );
      })}
    </section>
  );
}
const GROUP = "reveals:";
// The arrow keys walk from card to card.
function stepCard(e: KeyboardEvent<HTMLElement>) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const all = [...document.querySelectorAll<HTMLElement>(".k")];
  all[all.indexOf(e.currentTarget) + step]?.focus();
}
function Story({ book, readOnly }: { book: Book; readOnly: boolean }) {
  const { findings } = useStudio().state!;
  const { place: current, naming, reveals: open } = useUi();
  const tones = useTones(book.library);
  const card = (o: Place) => book.pages.find((p) => p.id === o.page)!;
  const drop = useDrop((id, target, after) => {
    const order = book.order;
    if (target.startsWith(GROUP)) {
      const first = target.slice(GROUP.length);
      const group = groupReveals(book, order)
        .filter(Array.isArray)
        .find((g) => g[0].id === first)!;
      // The far side of a folded group is after its last reveal.
      after &&= !unfolded(group, open);
      target = after ? group.at(-1)!.id : first;
      if (target === id) return;
    }
    const t = order.find((o) => o.id === target)!;
    const act =
      isFolder(book, card(t)) &&
      !isFolder(book, card(order.find((o) => o.id === id)!));
    if (act) return arrange(id, move(order, id, t.id));
    let before = t.id;
    if (after) {
      before = afterTree(order, t.id) || "";
      if (before === id) return;
    }
    const next = order.find((o) => o.id === before);
    arrange(id, move(order, id, t.parent, next ? before : ""));
  });
  const arrange = (id: string, order: Place[]) => {
    if (order !== book.order)
      store.edit("Moved " + name(book.order.find((o) => o.id === id)!), {
        order,
      });
    setUi({ place: id });
  };
  const lanes: { act?: Place; cards: Place[] }[] = [];
  for (const o of book.order) {
    if (!ordered(o)) continue;
    if (o.parent) lanes.at(-1)!.cards.push(o);
    else if (isFolder(book, card(o))) lanes.push({ act: o, cards: [] });
    else if (lanes.length && !lanes.at(-1)!.act) lanes.at(-1)!.cards.push(o);
    else lanes.push({ cards: [o] });
  }
  const actIds = lanes.flatMap((l) => (l.act ? [l.act.id] : []));
  const [foldedLanes, setFoldedLanes] = useState<string[]>(() =>
    book.order.length > 60 && actIds.length > 2 ? actIds.slice(1) : [],
  );
  const toggleLane = (id: string) =>
    setFoldedLanes((was) =>
      was.includes(id) ? was.filter((x) => x !== id) : [...was, id],
    );
  const allLanesFolded =
    actIds.length > 1 && actIds.every((id) => foldedLanes.includes(id));
  const toggleAllLanes = () => setFoldedLanes(allLanesFolded ? [] : actIds);
  if (!lanes.length)
    return (
      <div className="blank">
        <h2>Start with a page</h2>
        <p>Every page you add shows up here in story order.</p>
        {!readOnly && (
          <div className="start">
            {cardKinds()
              .filter((k) => k !== "Generic")
              .slice(0, 8)
              .map((k) => (
                <button key={k} onClick={() => jump(addCard(k, {}))}>
                  <Icon kind={k} />
                  {cardName(k)}
                </button>
              ))}
            <button
              onClick={(e) =>
                pop(
                  e.currentTarget,
                  "Choose page kind",
                  <KindMenu act choose={(k) => jump(addCard(k, {}))} />,
                )
              }
            >
              <Plus />
              More kinds…
            </button>
          </div>
        )}
      </div>
    );
  const reveals = (group: Place[]) => {
    const shown = unfolded(group, open);
    const notes = findings.filter(
      (f) =>
        live(f) &&
        group.some((o) =>
          f.placement ? f.placement === o.id : f.page === o.page,
        ),
    ).length;
    const key = GROUP + group[0].id;
    return (
      <article
        className={"k sub" + drop.mark(key)}
        tabIndex={0}
        role="button"
        aria-expanded={shown}
        aria-label={describeReveals(book, group)}
        aria-current={!shown && group.some((o) => o.id === current)}
        {...(readOnly ? {} : drop.on(key))}
        onClick={() => foldReveals(group)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            foldReveals(group);
          } else if (!e.altKey) stepCard(e);
        }}
      >
        <div className="t">
          <span>
            {shown ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          </span>
          <span>{describeReveals(book, group)}</span>
        </div>
        <p>{group.map((o) => shortName(card(o), book)).join(", ")}</p>
        <div className="f">
          <span className="n">Added to the audience’s journal</span>
          {!shown && notes > 0 && (
            <span className="n o" data-tip={say(notes, "open comment")}>
              <MessageSquare aria-hidden />
              {notes}
            </span>
          )}
        </div>
      </article>
    );
  };
  const tile = (o: Place) => {
    const c = card(o);
    const notes = findings.filter(
      (f) =>
        live(f) && f.page === c.id && (!f.placement || f.placement === o.id),
    ).length;
    const routes =
      c.loaded === false && c.stats
        ? !!c.stats.branches
        : c.parts.some((b) => b.kind === "option" || b.kind === "success");
    const repeats = book.order.filter((x) => x.page === c.id).length;
    return (
      <article
        key={o.id}
        className={
          "k" +
          drop.mark(o.id) +
          (isFolder(book, c) ? " sub bar" : "") +
          (isGameplay(c) ? " gp" : "")
        }
        tabIndex={0}
        role="button"
        aria-label={nameOf(c, book)}
        aria-current={o.id === current}
        draggable={!readOnly && ordered(o)}
        onDragStart={() => (carried = o.id)}
        onDragEnd={() => (carried = "")}
        {...(readOnly || !ordered(o) ? {} : drop.on(o.id))}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("textarea")) jump(o.id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setUi({ place: o.id });
          cardMenu(
            { x: e.clientX, y: e.clientY },
            o.id,
            readOnly,
            "Storyboard",
          );
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter") jump(o.id);
          const by =
            e.altKey && !readOnly ? { ArrowLeft: -1, ArrowRight: 1 }[e.key] : 0;
          if (by) {
            e.preventDefault();
            shift(o.id, by);
          }
          if (!e.altKey) stepCard(e);
        }}
        onFocus={(e) => {
          if (e.target === e.currentTarget) setUi({ place: o.id });
        }}
      >
        {c.cover && (
          <div className="pic">
            <Art asset={c.cover} />
          </div>
        )}
        <div className="t">
          <span
            data-tip={
              isFolder(book, c)
                ? c.kind !== "Sequence"
                  ? c.kind
                  : sectionWord(o) === "act"
                    ? "Act"
                    : "Section"
                : cardName(c.kind)
            }
          >
            <Icon kind={c.kind} />
          </span>
          {o.id === naming && !readOnly && !locked(book, c) ? (
            <Plain
              single
              value={c.title}
              placeholder={shortName(c, book)}
              label="Page title"
              owner={"title-" + o.id}
              onBlur={() => setUi({ naming: "" })}
              change={(title) =>
                store.patch(
                  c.id,
                  (x) => ({ ...x, title }),
                  "Renamed a page",
                  c.id + "t",
                )
              }
            />
          ) : (
            <span>{shortName(c, book)}</span>
          )}
        </div>
        <p>{c.synopsis || (isGameplay(c) ? gameplayPreview(book, c) : "")}</p>
        {c.purpose?.change && (
          <p className="change" data-tip="What changes">
            <ArrowRight aria-hidden />
            {c.purpose.change}
          </p>
        )}
        <div className="f">
          <span className="n">
            {isFolder(book, c) ? say(within(book, o.id), "page") : count(c)}
          </span>
          {notes > 0 && (
            <span className="n o" data-tip={say(notes, "open comment")}>
              <MessageSquare aria-hidden />
              {notes}
            </span>
          )}
          {(routes || o.guard) && (
            <span
              className="n branch"
              data-tip={
                o.guard
                  ? "Only if " + when(book, o.guard)
                  : "The story can go two ways from here"
              }
            >
              <GitBranch aria-hidden />
            </span>
          )}
          {repeats > 1 && (
            <span className="n" data-tip={"Shown " + repeats + " times"}>
              <Repeat2 aria-hidden />
            </span>
          )}
          <span className="avs">
            {speakers(c)
              .slice(0, 5)
              .map((s) => (
                <Face
                  key={s}
                  p={book.library.find((x) => x.id === s)}
                  tone={tones[s]}
                />
              ))}
          </span>
        </div>
        {isFolder(book, c) && !readOnly && roomy(book, o.id) && (
          <Glyph
            className="into"
            icon={Plus}
            tip={"Add to " + c.title}
            run={(el) => addTo(el, { parent: o.id })}
          />
        )}
        <Glyph
          className="menu"
          icon={Ellipsis}
          tip={isFolder(book, c) ? "Section actions" : "Page actions"}
          run={(el) => {
            setUi({ place: o.id });
            cardMenu(el, o.id, readOnly, "Storyboard");
          }}
        />
      </article>
    );
  };
  const gap = (x: Gap) => (
    <span
      key={x.folder.id + "." + x.stage.id}
      onDragOver={(e) => carried && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (carried) setStage(carried, x.folder.id, x.stage);
        carried = "";
      }}
    >
      <GapButton gap={x} className="add gap" then={(id) => jump(id)} />
    </span>
  );
  // A folder inside an act is a block of its own, so what follows it is not mistaken
  // for part of it.
  const fill = (list: (Place | Gap)[]) =>
    runs(list, (x) => (isGap(x) || isFolder(book, card(x)) ? x : 0)).map(
      (run) => {
        const x = run[0];
        if (isGap(x)) return !readOnly && gap(x);
        if (isFolder(book, card(x)))
          return (
            <section
              className="nest"
              key={x.id}
              aria-label={shortName(card(x), book)}
            >
              {tile(x)}
              <div className="cards">{fill(contents(book, x))}</div>
            </section>
          );
        return groupReveals(book, run as Place[]).map((g) =>
          Array.isArray(g) ? (
            <Fragment key={"reveals-" + g[0].id}>
              {reveals(g)}
              {unfolded(g, open) && g.map(tile)}
            </Fragment>
          ) : (
            tile(g)
          ),
        );
      },
    );
  return (
    <>
      {actIds.length > 2 && book.order.length > 25 && (
        <div className="bd-tools">
          <button className="quiet" onClick={toggleAllLanes}>
            {allLanesFolded ? (
              <ChevronRight aria-hidden />
            ) : (
              <ChevronDown aria-hidden />
            )}
            {allLanesFolded ? "Expand all sections" : "Collapse all sections"}
          </button>
        </div>
      )}
      {lanes.map(({ act, cards }, n) => {
        const p = act && card(act);
        const isFolded = !!act && foldedLanes.includes(act.id);
        const pageCount = act ? within(book, act.id) : cards.length;
        const wordCount = act ? wordsWithin(book, act.id) : 0;
        return (
          <section
            className={"lane" + (isFolded ? " folded" : "")}
            key={act?.id || "loose" + n}
            aria-label={p?.title || "Pages"}
          >
            <div
              className={"head" + (act ? drop.mark(act.id) : "")}
              {...(act && !readOnly ? drop.on(act.id) : {})}
              draggable={!!act && !readOnly}
              onDragStart={(e) => {
                if ((e.target as HTMLElement).closest("textarea"))
                  return e.preventDefault();
                carried = act!.id;
              }}
            >
              {act && p && (
                <>
                  <div className="lane-title">
                    <button
                      className="twist"
                      aria-expanded={!isFolded}
                      aria-label={
                        (isFolded ? "Expand " : "Collapse ") + p.title
                      }
                      onClick={() => toggleLane(act.id)}
                    >
                      {isFolded ? (
                        <ChevronRight aria-hidden />
                      ) : (
                        <ChevronDown aria-hidden />
                      )}
                    </button>
                    <Plain
                      single
                      value={p.title}
                      label="Act title"
                      owner={"act-" + act.id}
                      readOnly={readOnly}
                      change={(title) =>
                        store.patch(
                          p.id,
                          (x) => ({ ...x, title }),
                          "Renamed an act",
                          p.id + "t",
                        )
                      }
                    />
                  </div>
                  <span className="under">
                    <small>{say(pageCount, "page")}</small>
                    {act.guard && (
                      <GitBranch
                        aria-hidden
                        className="branch"
                        data-tip={"Only if " + when(book, act.guard)}
                      />
                    )}
                    {!readOnly && (
                      <Glyph
                        icon={Ellipsis}
                        tip="Act actions"
                        run={(el) =>
                          cardMenu(el, act.id, readOnly, "Storyboard")
                        }
                      />
                    )}
                  </span>
                </>
              )}
            </div>
            {isFolded && act ? (
              <button className="lane-sum" onClick={() => toggleLane(act.id)}>
                <span>
                  {say(pageCount, "page")}
                  {wordCount > 0 ? " · " + shortWords(wordCount) : ""}
                </span>
                <small>Click to expand</small>
              </button>
            ) : (
              <div className="cards">
                {fill(act ? contents(book, act) : cards)}
                {!readOnly && (!act || roomy(book, act.id)) && (
                  <button
                    className="add"
                    aria-label={"Add to " + (p?.title || "the story")}
                    onClick={(e) =>
                      act && typeOf(book, act.id)
                        ? addTo(e.currentTarget, { parent: act.id })
                        : pop(
                            e.currentTarget,
                            "Add a page",
                            <KindMenu
                              act
                              choose={(k) =>
                                k === "Sequence" ||
                                book.types.some((t) => t.name === k)
                                  ? addCard(k, {
                                      after: act?.id || cards.at(-1)?.id,
                                    })
                                  : addCard(
                                      k,
                                      act
                                        ? { parent: act.id }
                                        : { after: cards.at(-1)?.id },
                                    )
                              }
                            />,
                          )
                    }
                    onDragOver={(e) => carried && e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (carried && carried !== act?.id)
                        arrange(
                          carried,
                          move(book.order, carried, act?.id || ""),
                        );
                      carried = "";
                    }}
                  >
                    <Plus aria-hidden />
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
// The same writing in another order, screen by screen.
function Audience({
  p,
  book,
  readOnly,
}: {
  p: Page;
  book: Book;
  readOnly: boolean;
}) {
  const { findings } = useStudio().state!;
  const { comment, draft } = useUi();
  const tones = useTones(book.library);
  const slotSources = p.parts
    .filter((b) => b.kind === "slot" && b.destination)
    .map((b) => book.order.find((o) => o.id === b.destination)?.page || "")
    .filter(Boolean);
  const ready = useHydrate([p.id, ...slotSources]);
  const groups: { screen: Block; slots: Block[] }[] = [];
  for (const b of p.parts)
    if (b.kind === "screen") groups.push({ screen: b, slots: [] });
    else groups.at(-1)?.slots.push(b);
  const write = (next: typeof groups, label: string) =>
    store.patch(
      p.id,
      (x) => ({ ...x, parts: next.flatMap((g) => [g.screen, ...g.slots]) }),
      label,
    );
  const drop = useDrop((id, target, after) => {
    const slot = p.parts.find((b) => b.id === id);
    if (!slot || slot.kind !== "slot") return;
    write(
      groups.map((g) => {
        const slots = g.slots.filter((b) => b.id !== id);
        if (g.screen.id === target) slots.push(slot);
        const i = slots.findIndex((b) => b.id === target);
        if (i >= 0) slots.splice(after ? i + 1 : i, 0, slot);
        return { ...g, slots };
      }),
      "Moved a page",
    );
  });
  if (p.loaded === false && !ready) {
    return <p className="none">Loading…</p>;
  }
  const notes = findings.filter(
    (f) => f.page === p.id && (live(f) || f.id === comment),
  );
  const addTo = (at: Element, n: number) =>
    pop(
      at,
      "Add a page to this screen",
      <Pick
        label="Find a page"
        items={scenes(book).filter((x) => !isGameplay(x.card))}
        text={(x) => nameOf(x.card)}
        row={(x) => ({ mark: <Icon kind={x.card.kind} /> })}
        choose={(x) =>
          write(
            groups.map((g, i) =>
              i === n
                ? {
                    ...g,
                    slots: [
                      ...g.slots,
                      { ...block("slot"), destination: x.place.id },
                    ],
                  }
                : g,
            ),
            "Added " + nameOf(x.card),
          )
        }
      />,
    );
  return (
    <>
      <div className="plan">
        <Plain
          single
          value={p.title}
          label="Name of this order"
          readOnly={readOnly}
          change={(title) =>
            store.patch(
              p.id,
              (x) => ({ ...x, title }),
              "Renamed an order",
              p.id,
            )
          }
        />
        <Glyph
          icon={Play}
          tip="Read in this order"
          run={() => go("Read", { read: p.id })}
        />
        <Glyph
          icon={MessageSquare}
          tip="Comment on this order"
          run={() => setUi({ draft: { page: p.id }, comment: "" })}
        />
        {!readOnly && (
          <Glyph
            icon={Trash2}
            tip="Delete this order. The pages stay."
            run={() => {
              setUi({ plan: "" });
              store.edit("Deleted " + p.title, { drop: [p.id] });
            }}
          />
        )}
      </div>
      {(notes.length > 0 || draft?.page === p.id) && (
        <div className="inline">
          {notes.map((f) => (
            <Thread key={f.id} f={f} on={f.id === comment} />
          ))}
          {draft?.page === p.id && <Compose p={p} />}
        </div>
      )}
      {groups.map((g, n) => (
        <section className="lane" key={g.screen.id}>
          <div
            className={"head" + drop.mark(g.screen.id)}
            {...(readOnly ? {} : drop.on(g.screen.id))}
          >
            <Plain
              single
              value={g.screen.body}
              label="Screen name"
              placeholder={"Screen " + (n + 1)}
              readOnly={readOnly}
              change={(body) =>
                store.part(
                  p.id,
                  g.screen.id,
                  { body },
                  "Renamed a screen",
                  g.screen.id,
                )
              }
            />
            <span className="under">
              <small>Screen {n + 1}</small>
              {g.screen.guard && (
                <GitBranch
                  className="branch"
                  aria-hidden
                  data-tip={"Only if " + when(book, g.screen.guard)}
                />
              )}
              {!readOnly && (
                <Glyph
                  icon={Ellipsis}
                  tip="Screen actions"
                  run={(el) => {
                    const swap = (d: number) => {
                      const next = groups.slice();
                      next.splice(n, 1);
                      next.splice(n + d, 0, g);
                      write(next, "Moved a screen");
                    };
                    pop(
                      el,
                      "Screen actions",
                      <>
                        <Item
                          icon={GitBranch}
                          run={() =>
                            pop(
                              el,
                              "Game binding",
                              <GameLink page={p.id} b={g.screen} />,
                            )
                          }
                        >
                          Game binding
                        </Item>
                        <Item
                          icon={GitBranch}
                          run={() =>
                            pop(
                              el,
                              "When this screen appears",
                              <Conditions
                                subject="screen"
                                guard={() =>
                                  store
                                    .page(p.id)
                                    ?.parts.find((b) => b.id === g.screen.id)
                                    ?.guard || ""
                                }
                                set={(guard) =>
                                  store.part(
                                    p.id,
                                    g.screen.id,
                                    { guard },
                                    "Changed when a screen appears",
                                  )
                                }
                              />,
                            )
                          }
                        >
                          Show only if…
                        </Item>
                        <Item icon={ArrowUp} disabled={!n} run={() => swap(-1)}>
                          Move up
                        </Item>
                        <Item
                          icon={ArrowDown}
                          disabled={n === groups.length - 1}
                          run={() => swap(1)}
                        >
                          Move down
                        </Item>
                        <Item
                          icon={SquareSplitVertical}
                          run={() =>
                            write(
                              [
                                ...groups.slice(0, n + 1),
                                { screen: block("screen"), slots: [] },
                                ...groups.slice(n + 1),
                              ],
                              "Added a screen",
                            )
                          }
                        >
                          Add screen after
                        </Item>
                        <hr />
                        <Item
                          icon={Trash2}
                          bad
                          disabled={groups.length < 2}
                          run={() =>
                            write(
                              groups.filter((x) => x !== g),
                              "Deleted a screen",
                            )
                          }
                        >
                          Delete screen
                        </Item>
                      </>,
                    );
                  }}
                />
              )}
            </span>
          </div>
          <div className="cards">
            {g.slots.map((b) => {
              const src = source(book, b);
              if (!src) return null;
              const text = slotText(book, b);
              const all = slotText(book, { ...b, passages: [] }).length;
              return (
                <article
                  key={b.id}
                  className={"k" + drop.mark(b.id)}
                  tabIndex={0}
                  aria-label={nameOf(src.card)}
                  draggable={!readOnly}
                  onDragStart={() => (carried = b.id)}
                  onDragEnd={() => (carried = "")}
                  {...(readOnly ? {} : drop.on(b.id))}
                  role="button"
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest("button"))
                      jump(src.at.id, b.passages[0]);
                  }}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && e.key === "Enter")
                      jump(src.at.id, b.passages[0]);
                  }}
                >
                  <div className="t">
                    <Icon kind={src.card.kind} />
                    <span>{nameOf(src.card)}</span>
                  </div>
                  <p>{text.map((x) => x.caption || x.body).join(" ")}</p>
                  <div className="f">
                    <button
                      className="quiet"
                      disabled={readOnly}
                      onClick={(e) => choosePassages(e.currentTarget, p.id, b)}
                    >
                      {b.passages.length
                        ? `${text.length} of ${all} lines`
                        : "Whole page"}
                    </button>
                    <span className="avs">
                      {speakers({ ...src.card, parts: text }).map((s) => (
                        <Face
                          key={s}
                          p={book.library.find((x) => x.id === s)}
                          tone={tones[s]}
                        />
                      ))}
                    </span>
                  </div>
                  <Glyph
                    className="menu"
                    icon={Ellipsis}
                    tip="Page actions"
                    run={(el) =>
                      pop(
                        el,
                        "Page actions",
                        <>
                          <Item
                            icon={BookOpen}
                            run={() => jump(src.at.id, b.passages[0])}
                          >
                            Open
                          </Item>
                          {!readOnly && (
                            <>
                              <Item
                                icon={ListChecks}
                                run={() => choosePassages(el, p.id, b)}
                              >
                                Choose lines…
                              </Item>
                              <hr />
                              <Item
                                icon={Trash2}
                                bad
                                run={() =>
                                  write(
                                    groups.map((x) => ({
                                      ...x,
                                      slots: x.slots.filter((y) => y !== b),
                                    })),
                                    "Left out " + nameOf(src.card),
                                  )
                                }
                              >
                                Leave out of this order
                              </Item>
                            </>
                          )}
                        </>,
                      )
                    }
                  />
                </article>
              );
            })}
            {!readOnly && (
              <button
                className="add"
                aria-label={"Add a page to screen " + (n + 1)}
                onClick={(e) => addTo(e.currentTarget, n)}
              >
                <Plus aria-hidden />
              </button>
            )}
          </div>
        </section>
      ))}
      {!readOnly && (
        <button
          className="quiet row"
          onClick={() =>
            write(
              [...groups, { screen: block("screen"), slots: [] }],
              "Added a screen",
            )
          }
        >
          <Rows3 aria-hidden />
          Add screen
        </button>
      )}
    </>
  );
}
