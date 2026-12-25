import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClientProvider,
  useIsMutating,
  useQuery,
} from "@tanstack/react-query";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  Globe,
  Landmark,
  LayoutGrid,
  ListChecks,
  LoaderCircle,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  ScrollText,
  Search,
  Undo2,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { config, connect, signIn, signOut } from "./session";
import {
  depth,
  children,
  type Page,
  type Place,
  type SearchHit,
} from "./model";
import {
  catalogQuery,
  client,
  editionQuery,
  POLL,
  searchStudio,
} from "./query";
import { isFolder, outline } from "./folders";
import { store, useCatalog, useStudio } from "./store";
import {
  cardName,
  Glyph,
  Icon,
  Item,
  pop,
  PopHost,
  popped,
  shut,
  Tips,
} from "./ui";
import {
  nameOf,
  describeReveals,
  Face,
  foldReveals,
  getUi,
  go,
  groupReveals,
  isShelf,
  jump,
  levelName,
  levels,
  live,
  onShelf,
  shelfOf,
  tierOf,
  openEntry,
  openFinding,
  openPages,
  restore,
  scenes,
  setUi,
  shortName,
  spoken,
  unfolded,
  uses,
  useTones,
  useUi,
  type View,
} from "./studio";
import { Board } from "./Board";
import { cardMenu, Manuscript } from "./Manuscript";
import { addEntry, Entry } from "./Entry";
import { Threads } from "./Threads";
import { Read } from "./Read";
import { Compare } from "./Compare";
import { StateIcon } from "./Comments";
import { addGuide, Guide } from "./Guide";
import { Begin, GoneWorlds, Where } from "./Where";
import { Overview } from "./Overview";
import { Check } from "./Check";
import "@fontsource-variable/source-sans-3";
import "@fontsource-variable/source-serif-4";
import "./style.css";

// The view, what its tab says, and whether it needs a manuscript.
const views: [View, string, LucideIcon, boolean][] = [
  ["Overview", "Overview", Globe, false],
  ["Storyboard", "Storyboard", LayoutGrid, true],
  ["Manuscript", "Pages", BookOpen, true],
  ["Cast", "Cast", Users, false],
  ["World", "Lore", Landmark, false],
  ["Threads", "Threads", Network, true],
  ["Check", "Check", ListChecks, true],
  ["Guides", "Guides", ScrollText, false],
];
const listName = (v: View) => (isShelf(v) ? title(v) + " list" : "Page list");
const title = (v: View) => views.find((x) => x[0] === v)?.[1] || v;

function Account() {
  const [name, setName] = useState(localStorage.getItem("author") || "");
  const url = (config?.apiBaseUrl || location.origin) + "/mcp";
  return (
    <div className="card">
      <label>
        Your name on comments
        <input
          data-first
          value={name}
          placeholder="Writer"
          onChange={(e) => {
            setName(e.target.value);
            localStorage.setItem("author", e.target.value.trim());
          }}
        />
      </label>
      <label>
        Connect a chat agent
        <span className="row">
          <input
            readOnly
            value={url}
            aria-label="Agent address"
            onFocus={(e) => e.target.select()}
          />
          <Glyph
            icon={Copy}
            tip="Copy address"
            run={() =>
              navigator.clipboard?.writeText(url).then(
                () => store.say("Address copied"),
                () => {},
              )
            }
          />
        </span>
      </label>
      {config && (
        <button className="quiet" onClick={() => void signOut()}>
          <LogOut aria-hidden />
          Sign out
        </button>
      )}
    </div>
  );
}
type Hit = {
  key: string;
  mark: ReactNode;
  text: string;
  note: string;
  run: () => void;
};
function Finder() {
  const { state } = useStudio();
  const { book } = state!;
  const tones = useTones(book.library);
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setRemote([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const id = window.setTimeout(() => {
      void searchStudio(state!.key, trimmed, 30)
        .then((res) => {
          if (alive) setRemote(res.hits);
        })
        .catch(() => {
          if (alive) setRemote([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q, state]);
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase();
    const story = scenes(book, true);
    const cards: Hit[] = story.map(({ place, card }) => ({
      key: place.id,
      mark: <Icon kind={card.kind} />,
      text: nameOf(card),
      note: cardName(card.kind),
      run: () => jump(place.id),
    }));
    const entries: Hit[] = book.library
      .filter((p) => !p.removed)
      .map((p) => ({
        key: p.id,
        mark:
          p.kind === "Character" ? (
            <Face p={p} tone={tones[p.id]} />
          ) : (
            <Icon kind={p.kind} />
          ),
        text: p.title,
        note: p.profile?.role || p.kind,
        run: () => openEntry(p.id),
      }));
    if (!words) return [...cards.slice(0, 6), ...entries.slice(0, 6)];
    const match = (h: Hit) => (h.text + h.note).toLowerCase().includes(words);
    const localHits = [...cards.filter(match), ...entries.filter(match)];
    const seen = new Set(localHits.map((h) => h.key));
    const lines: Hit[] = remote.flatMap((hit) => {
      const key = hit.part_id
        ? (hit.placement || hit.id) + ":" + hit.part_id
        : hit.placement || hit.id;
      if (!hit.part_id && seen.has(key)) return [];
      seen.add(key);
      return [
        {
          key,
          mark: hit.speaker ? (
            <Face
              p={book.library.find((p) => p.id === hit.speaker)}
              tone={tones[hit.speaker]}
            />
          ) : (
            <Icon kind={hit.kind} />
          ),
          text: hit.snippet,
          note: hit.title,
          run: () =>
            hit.library
              ? openEntry(hit.id)
              : hit.placement
                ? jump(hit.placement, hit.part_id || "")
                : go("Threads", { beat: hit.part_id || "" }),
        },
      ];
    });
    return [...localHits, ...lines].slice(0, 40);
  }, [q, book, tones, remote]);
  return (
    <>
      <input
        className="find"
        data-first
        aria-label="Find anything"
        placeholder="Find a page, a line, a character or a place"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) {
            shut();
            hits[0].run();
          }
        }}
      />
      <div className="list wide">
        {hits.map((h) => (
          <Item key={h.key} mark={h.mark} run={h.run}>
            {h.text}
            <small>{h.note}</small>
          </Item>
        ))}
        {!hits.length && (
          <p className="none">
            {searching ? "Searching…" : "Nothing matches."}
          </p>
        )}
      </div>
    </>
  );
}
const find = () =>
  pop(
    { x: Math.max(8, innerWidth / 2 - 260), y: 48 },
    "Find anything",
    <Finder />,
  );

function Rail() {
  const { state } = useStudio();
  useCatalog();
  const u = useUi();
  const { book, findings, selection: edition } = state!;
  const tones = useTones(book.library);
  const topFolders = useMemo(
    () =>
      book.order
        .filter(
          (o) =>
            !o.parent &&
            isFolder(
              book,
              book.pages.find((p) => p.id === o.page),
            ),
        )
        .map((o) => o.id),
    [book],
  );
  const [fold, setFold] = useState<string[]>(() => {
    if (book.order.length <= 30 || topFolders.length <= 1) return [];
    const activeTop = (() => {
      let cur = book.order.find((o) => o.id === u.place);
      while (cur?.parent) cur = book.order.find((o) => o.id === cur!.parent);
      return cur?.id || topFolders[0];
    })();
    return topFolders.filter((id) => id !== activeTop);
  });
  const [railQuery, setRailQuery] = useState("");
  const toggle = (k: string) =>
    setFold(fold.includes(k) ? fold.filter((x) => x !== k) : [...fold, k]);
  const q = railQuery.trim().toLowerCase();
  // Previous and next can move past what the outline shows.
  useEffect(() => {
    document
      .querySelector('.rail [aria-current="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [u.place]);
  useEffect(() => {
    setRailQuery("");
  }, [state!.key, u.view]);
  const readOnly = !!edition.frozen;
  const is = {
    open: (s: string) => s === "open",
    ready: (s: string) => s === "ready",
    done: (s: string) => s === "resolved" || s === "rejected",
  };
  const chip = (
    k: "open" | "ready" | "done",
    label: string,
    status: string,
  ) => {
    const n = findings.filter((f) => is[k](f.status)).length;
    if (!n && u.filter !== k) return null;
    return (
      <button
        key={k}
        aria-pressed={u.filter === k}
        onClick={() => setUi({ filter: u.filter === k ? "" : k })}
      >
        <StateIcon status={status} />
        {n + " " + label}
      </button>
    );
  };
  const filter = findings.length > 0 && (
    <div className="chips" role="group" aria-label="Show comments">
      {chip("open", "open", "open")}
      {chip("ready", "to check", "ready")}
      {chip("done", "resolved", "resolved")}
    </div>
  );
  const row = (
    key: string,
    on: boolean,
    mark: ReactNode,
    text: string,
    note: ReactNode,
    run: () => void,
    more?: (el: Element | { x: number; y: number }) => void,
    indent = 0,
  ) => (
    <button
      key={key}
      className="r"
      style={{ paddingLeft: 8 + indent * 12 }}
      aria-current={on}
      onClick={() => {
        setUi({ drawer: false });
        run();
      }}
      onContextMenu={
        more &&
        ((e) => {
          e.preventDefault();
          more({ x: e.clientX, y: e.clientY });
        })
      }
    >
      {mark}
      <span>{text}</span>
      {note}
    </button>
  );
  const shelf = isShelf(u.view) && !u.filter ? u.view : undefined;
  const shelfCount = shelf ? onShelf(book, shelf).length : 0;
  const showSearch =
    !u.filter && (shelf ? shelfCount > 12 : book.order.length > 16);
  const allFoldersFolded =
    !shelf &&
    topFolders.length > 1 &&
    topFolders.every((id) => fold.includes(id));
  const toggleAllFolders = () => {
    if (allFoldersFolded) {
      setFold((was) => was.filter((id) => !topFolders.includes(id)));
    } else {
      setFold((was) => [...new Set([...was, ...topFolders])]);
    }
  };
  let body: ReactNode;
  if (u.filter) {
    const list = findings.filter((f) => is[u.filter as "open"](f.status));
    const at = (f: (typeof list)[number]) => {
      const i = book.order.findIndex(
        (o) => o.id === f.placement || (!f.placement && o.page === f.page),
      );
      return i < 0 ? 1e6 : i;
    };
    list.sort((a, b) => at(a) - at(b));
    let last = "";
    body = list.length ? (
      list.map((f) => {
        const where =
          [...book.pages, ...book.library].find((p) => p.id === f.page)
            ?.title || "Removed";
        const head = where !== last;
        last = where;
        return (
          <div key={f.id}>
            {head && <div className="r act flat">{where}</div>}
            <button
              className="note"
              aria-current={u.comment === f.id}
              onClick={() => {
                setUi({ drawer: false });
                openFinding(f);
              }}
            >
              <StateIcon status={f.status} />
              <span>
                {f.replies[0].body}
                <small>
                  {f.replies[0].author.split(" · ")[0]}
                  {f.round && f.round !== "Editorial" ? ", " + f.round : ""}
                </small>
              </span>
            </button>
          </div>
        );
      })
    ) : (
      <p className="none">
        {u.filter === "open"
          ? "No open comments."
          : u.filter === "ready"
            ? "Nothing to check."
            : "Nothing finished yet."}
      </p>
    );
  } else if (shelf) {
    const all = onShelf(book, shelf);
    const open = { Cast: u.cast, World: u.world, Guides: u.guide }[shelf];
    const now = book.library.some((p) => p.id === open) ? open : all[0]?.id;
    const story = scenes(book);
    const add = {
      Cast: "Add a character to ",
      World: "Add lore to ",
      Guides: "Add a guide to ",
    }[shelf];
    const entry = (p: Page) => {
      const n =
        shelf === "Cast"
          ? story.reduce((s, x) => s + spoken(x.card, p.id), 0)
          : story.filter((s) => uses(s.card, p.id)).length;
      const what = shelf === "Cast" ? "line" : "page";
      return row(
        p.id,
        p.id === now,
        shelf === "Cast" ? (
          <Face p={p} tone={tones[p.id]} />
        ) : (
          <Icon kind={p.kind} />
        ),
        p.title,
        n > 0 && (
          <b
            className="n"
            data-tip={
              (shelf === "Cast" ? "" : "In ") +
              n +
              " " +
              what +
              (n === 1 ? "" : "s")
            }
          >
            {n}
          </b>
        ),
        () => openEntry(p.id),
      );
    };
    body = [...levels(), "linked" as const].map((level) => {
      const raw = onShelf(book, shelf, level);
      const mine = q
        ? raw.filter((p) =>
            [p.title, p.kind, p.profile?.aliases, p.profile?.role, p.synopsis]
              .filter(Boolean)
              .join(" ")
              .toLowerCase()
              .includes(q),
          )
        : raw;
      const name =
        level === "linked" ? "From elsewhere, used here" : levelName(level);
      if ((level === "linked" || q) && !mine.length) return null;
      const shutUp = !q && fold.includes(level);
      // Long lists of lore are easier to scan by kind.
      const headed =
        shelf === "World"
          ? mine.length > 8
          : shelf === "Cast" && mine.some(tierOf);
      const collapsibleKinds =
        headed && (shelf === "World" || mine.length > 15);
      const heading = (p?: Page) =>
        p && (shelf === "Cast" ? tierOf(p)?.name || "Not set" : p.kind);
      const kindCount = (h: string) =>
        mine.filter((x) => heading(x) === h).length;
      return (
        <section key={level} aria-label={name}>
          <div className="grp">
            <button
              className="r act"
              aria-expanded={!shutUp}
              onClick={() => toggle(level)}
            >
              {shutUp ? (
                <ChevronRight aria-hidden />
              ) : (
                <ChevronDown aria-hidden />
              )}
              <span>{name}</span>
              <b className="n">{mine.length}</b>
            </button>
            {!readOnly && level !== "linked" && (
              <Glyph
                icon={Plus}
                tip={add + (level === "general" ? "every world" : name)}
                run={(el) =>
                  shelf === "Guides"
                    ? addGuide(el, level)
                    : addEntry(el, shelf === "Cast", level)
                }
              />
            )}
          </div>
          {!shutUp &&
            mine.map((p, i) => {
              const h = heading(p) || "";
              const first = headed && h !== heading(mine[i - 1]);
              const kKey = `kind:${level}:${h}`;
              const kindFolded = collapsibleKinds && !q && fold.includes(kKey);
              return (
                <Fragment key={p.id}>
                  {first &&
                    (collapsibleKinds ? (
                      <button
                        className="kind kind-btn"
                        aria-expanded={!kindFolded}
                        onClick={() => toggle(kKey)}
                      >
                        {kindFolded ? (
                          <ChevronRight aria-hidden />
                        ) : (
                          <ChevronDown aria-hidden />
                        )}
                        <span>{h}</span>
                        <b className="n">{kindCount(h)}</b>
                      </button>
                    ) : (
                      <div className="kind">{h}</div>
                    ))}
                  {!kindFolded && entry(p)}
                </Fragment>
              );
            })}
        </section>
      );
    });
  } else {
    const hidden = new Set(
      fold.flatMap((x) =>
        children(book.order, x)
          .slice(1)
          .map((o) => o.id),
      ),
    );
    const open = (o: Place, p: Page) =>
      findings.filter(
        (f) =>
          live(f) && f.page === p.id && (!f.placement || f.placement === o.id),
      ).length;
    const line = (o: Place, inset = 0) => {
      const p = book.pages.find((x) => x.id === o.page);
      if (!p) return null;
      const d = depth(book.order, o);
      if (isFolder(book, p)) {
        const subCount = children(book.order, o.id)
          .slice(1)
          .filter(
            (c) =>
              !isFolder(
                book,
                book.pages.find((x) => x.id === c.page),
              ),
          ).length;
        return (
          <div
            key={o.id}
            className="r act"
            style={{ paddingLeft: 4 + d * 12 }}
            aria-current={o.id === u.place}
            onContextMenu={(e) => {
              e.preventDefault();
              cardMenu(
                { x: e.clientX, y: e.clientY },
                o.id,
                readOnly,
                "Storyboard",
              );
            }}
          >
            <button
              className="twist"
              aria-expanded={!fold.includes(o.id)}
              aria-label={"Contents of " + nameOf(p, book)}
              onClick={() => toggle(o.id)}
            >
              {fold.includes(o.id) ? (
                <ChevronRight aria-hidden />
              ) : (
                <ChevronDown aria-hidden />
              )}
            </button>
            <button
              className="into"
              onClick={() => {
                setUi({ drawer: false });
                jump(o.id);
              }}
            >
              {nameOf(p, book)}
            </button>
            {subCount > 0 && <b className="n">{subCount}</b>}
          </div>
        );
      }
      const n = open(o, p);
      return row(
        o.id,
        o.id === u.place,
        <Icon kind={p.kind} />,
        shortName(p, book),
        <>
          {o.mode && o.mode !== "ordered" && (
            <small>
              {o.game?.banter
                ? "Banter"
                : o.mode === "unordered"
                  ? "Discovery"
                  : "Unplaced"}
            </small>
          )}
          {n > 0 && (
            <b className="n o" aria-label={n + " open comments"}>
              <MessageSquare aria-hidden />
              {n}
            </b>
          )}
        </>,
        () => jump(o.id),
        (at) => cardMenu(at, o.id, readOnly, "Storyboard"),
        d + inset,
      );
    };
    const visibleOutline = q
      ? outline(book).filter((o) => {
          const p = book.pages.find((x) => x.id === o.page);
          if (!p) return false;
          if (isFolder(book, p)) return false;
          return [nameOf(p, book), p.title, p.kind, p.synopsis]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q);
        })
      : outline(book).filter((o) => !hidden.has(o.id));
    body = groupReveals(book, visibleOutline).map((x) => {
      if (!Array.isArray(x)) return line(x);
      const shown = unfolded(x, u.reveals);
      const n = x.reduce(
        (sum, o) =>
          sum +
          open(
            o,
            book.pages.find((p) => p.id === o.page)!,
          ),
        0,
      );
      return (
        <Fragment key={"reveals-" + x[0].id}>
          <button
            className="r fold"
            style={{ paddingLeft: 8 + depth(book.order, x[0]) * 12 }}
            aria-expanded={shown}
            aria-current={!shown && x.some((o) => o.id === u.place)}
            onClick={() => foldReveals(x)}
          >
            {shown ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            <span>{describeReveals(book, x)}</span>
            {!shown && n > 0 && (
              <b className="n o" aria-label={n + " open comments"}>
                <MessageSquare aria-hidden />
                {n}
              </b>
            )}
          </button>
          {shown && x.map((o) => line(o, 1))}
        </Fragment>
      );
    });
  }
  const gone = !shelf
    ? []
    : book.library
        .filter((p) => p.removed && shelfOf(p) === shelf)
        .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <aside
      className={"rail" + (u.drawer ? " open" : "")}
      aria-label={listName(u.view)}
    >
      <div className="railTop">
        {filter}
        {(showSearch || (!shelf && topFolders.length > 1 && !u.filter)) && (
          <div className="railSearch">
            {showSearch && (
              <input
                type="search"
                aria-label="Filter list"
                placeholder={
                  shelf
                    ? `Filter ${title(shelf).toLowerCase()}…`
                    : "Filter pages…"
                }
                value={railQuery}
                onChange={(e) => setRailQuery(e.target.value)}
              />
            )}
            {!shelf && topFolders.length > 1 && !u.filter && !q && (
              <Glyph
                icon={allFoldersFolded ? ChevronRight : ChevronDown}
                tip={
                  allFoldersFolded
                    ? "Expand all sections"
                    : "Collapse all sections"
                }
                run={toggleAllFolders}
              />
            )}
          </div>
        )}
      </div>
      <nav aria-label="Contents">
        {body}
        {gone.length > 0 && (
          <>
            <button
              className="r act"
              aria-expanded={fold.includes("gone")}
              onClick={() => toggle("gone")}
            >
              {fold.includes("gone") ? (
                <ChevronDown aria-hidden />
              ) : (
                <ChevronRight aria-hidden />
              )}
              <span>Deleted</span>
              <b className="n">{gone.length}</b>
            </button>
            {fold.includes("gone") &&
              gone.map((p) =>
                row(
                  p.id,
                  [u.cast, u.world, u.guide].includes(p.id),
                  <Icon kind={p.kind} />,
                  p.title,
                  null,
                  () => openEntry(p.id),
                  undefined,
                  1,
                ),
              )}
          </>
        )}
      </nav>
    </aside>
  );
}
// The same credit and links as the other Ahara sites.
function Credits() {
  const link = (path: string, name: string) => (
    <a href={"https://ahara.io/" + path} target="_blank" rel="noreferrer">
      {name}
    </a>
  );
  return (
    <span className="credits">
      <span>© {new Date().getFullYear()} Ahara</span>
      <nav aria-label="Ahara links">
        {link("", "Ahara home")}
        {link("projects", "Projects")}
        {link("contact", "Contact")}
      </nav>
    </span>
  );
}
function Status() {
  const { dirty, error, said, offer, past, future, state } = useStudio();
  const undo = past.at(-1)?.label,
    redo = future.at(-1)?.label;
  const saving = useIsMutating({ mutationKey: ["save"] }) > 0;
  const { findings, selection: edition } = state!;
  const open = findings.filter((f) => f.status === "open").length;
  const ready = findings.filter((f) => f.status === "ready").length;
  const word = edition.frozen
    ? "Frozen copy, read only"
    : saving || dirty
      ? "Saving…"
      : "Saved";
  return (
    <footer>
      {error ? (
        <span className="err" role="alert">
          {error.replace(/^Error: /, "")}
          {dirty && (
            <button onClick={() => void store.flush()}>Try again</button>
          )}
          <button aria-label="Dismiss" onClick={() => store.clearError()}>
            <X aria-hidden />
          </button>
        </span>
      ) : (
        <span className="state" role="status">
          {word}
        </span>
      )}
      <Glyph
        icon={Undo2}
        tip={undo ? "Undo: " + undo + "  Ctrl Z" : "Nothing to undo"}
        disabled={!undo}
        run={store.undo}
      />
      <Glyph
        icon={Redo2}
        tip={redo ? "Redo: " + redo + "  Ctrl Shift Z" : "Nothing to redo"}
        disabled={!redo}
        run={store.redo}
      />
      <span className="said" role="status">
        {said && <span data-tip={said}>{said}</span>}
        {said && undo === said && <button onClick={store.undo}>Undo</button>}
        {said && offer?.said === said && (
          <button onClick={offer.run}>{offer.label}</button>
        )}
      </span>
      <span className="sp" />
      {(open > 0 || ready > 0) && (
        <span className="tally">
          {[open && open + " open", ready && ready + " ready to check"]
            .filter(Boolean)
            .join(", ")}
        </span>
      )}
      <Credits />
    </footer>
  );
}
function age(ms: number) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return ["now", "just now"];
  const [n, unit] =
    m < 60
      ? [m, "minute"]
      : m < 1440
        ? [Math.floor(m / 60), "hour"]
        : [Math.floor(m / 1440), "day"];
  return [n + unit[0], n + " " + unit + (n === 1 ? "" : "s") + " ago"];
}
// Shows how old the page is, and brings in what others have saved since.
function Reload() {
  const { checked, state } = useStudio();
  const edition = useQuery({
    ...editionQuery(state!.key),
    enabled: false,
  });
  const catalog = useQuery({ ...catalogQuery, enabled: false });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  const [short, long] = age(now - checked);
  const busy = edition.isFetching || catalog.isFetching;
  const tip = edition.isError
    ? "Could not reload. Last checked " + long
    : "Reload. Last checked " + long;
  return (
    <button
      className={
        "g reload" + (busy ? " busy" : "") + (edition.isError ? " bad" : "")
      }
      aria-label={tip}
      data-tip={tip}
      onClick={async () => {
        await store.flush();
        const [found] = await Promise.all([
          edition.refetch(),
          catalog.refetch(),
        ]);
        if (found.error) store.fail(found.error);
      }}
    >
      <RefreshCw aria-hidden />
      {short}
    </button>
  );
}
function Studio() {
  const { state } = useStudio();
  const u = useUi();
  const e = state!.selection;
  const full = ["Read", "Compare", "Overview", "Threads"].includes(u.view);
  // Pick up work saved by agents and other writers. Hidden tabs wait, and catch
  // up when they are next looked at.
  const { data: fresh, dataUpdatedAt } = useQuery({
    ...editionQuery(state!.key),
    refetchInterval: POLL,
  });
  useQuery({ ...catalogQuery, refetchInterval: POLL });
  useEffect(() => {
    if (fresh) store.receive(fresh, dataUpdatedAt);
  }, [fresh, dataUpdatedAt]);
  useEffect(() => {
    addEventListener("pagehide", store.keep);
    return () => removeEventListener("pagehide", store.keep);
  }, []);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      const mod = ev.ctrlKey || ev.metaKey;
      const k = ev.key.toLowerCase();
      if (mod && k === "k") {
        ev.preventDefault();
        find();
      }
      if (mod && k === "s") {
        ev.preventDefault();
        void store.flush();
      }
      const own = (ev.target as HTMLElement).closest?.(".pop input, .say");
      if (mod && (k === "z" || k === "y") && !own) {
        ev.preventDefault();
        ev.stopPropagation();
        if (k === "y" || ev.shiftKey) store.redo();
        else store.undo();
      }
      if (ev.key === "Escape" && !popped() && getUi().drawer)
        setUi({ drawer: false });
    };
    // Capture first, so fields do not run their own partial undo.
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, []);
  return (
    <>
      <header>
        {!full && (
          <Glyph
            className="ph"
            icon={Menu}
            tip={listName(u.view)}
            run={() => setUi({ drawer: !u.drawer })}
          />
        )}
        <a
          className="brand"
          href="https://ahara.io/"
          target="_blank"
          rel="noreferrer"
        >
          <img src="/ahara-a.svg" width="20" height="18" alt="Ahara" />
          Yarnomancy
        </a>
        <Where />
        <nav aria-label="Views">
          {views.map(([v, name, I, needs]) => (
            <button
              hidden={
                v === "Overview"
                  ? !!e.product || e.world === "general"
                  : needs && !e.product
              }
              key={v}
              aria-current={u.view === v ? "page" : undefined}
              onClick={() =>
                v === "Manuscript" && u.view !== v ? openPages() : go(v)
              }
            >
              <I aria-hidden />
              {name}
            </button>
          ))}
        </nav>
        <Reload />
        <Glyph icon={Search} tip="Find anything  Ctrl K" run={find} />
        {e.product && (
          <Glyph
            icon={Play}
            tip="Read as the audience"
            className={u.view === "Read" ? "lit" : ""}
            run={() =>
              u.view === "Read" ? go(u.back) : go("Read", { read: u.plan })
            }
          />
        )}
        <Glyph
          icon={UserRound}
          tip="You and your agents"
          run={(el) => pop(el, "You and your agents", <Account />)}
        />
      </header>
      {!full && <Rail />}
      {u.drawer && (
        <div className="shade" onClick={() => setUi({ drawer: false })} />
      )}
      <main
        className={full ? "full " + u.view.toLowerCase() : ""}
        aria-label={title(u.view)}
      >
        {u.view === "Storyboard" ? (
          <Board />
        ) : u.view === "Manuscript" ? (
          <Manuscript />
        ) : u.view === "Cast" || u.view === "World" ? (
          <Entry key={u.view} person={u.view === "Cast"} />
        ) : u.view === "Overview" ? (
          <Overview />
        ) : u.view === "Guides" ? (
          <Guide />
        ) : u.view === "Threads" ? (
          <Threads />
        ) : u.view === "Check" ? (
          <Check />
        ) : u.view === "Read" ? (
          <Read />
        ) : (
          <Compare />
        )}
      </main>
      <Status />
    </>
  );
}
function App() {
  const { state, loading, error } = useStudio();
  const cat = useCatalog();
  const [auth, setAuth] = useState(false);
  const e = state?.key;
  const start = async () => {
    try {
      if (await connect()) await store.open();
      else setAuth(true);
    } catch (x) {
      store.fail(x);
      if (config) setAuth(true);
    }
  };
  useEffect(() => {
    const show = () => setAuth(true);
    addEventListener("signin", show);
    void start();
    return () => removeEventListener("signin", show);
  }, []);
  const [shown, setShown] = useState<string>();
  if (!e && shown) setShown(undefined);
  if (e && shown !== e) {
    setShown(e);
    queueMicrotask(() => restore(e));
  }
  if (auth)
    return (
      <>
        <div className="welcome">
          <h1>Yarnomancy</h1>
          <p>Sign in with an Ahara account that can open this studio.</p>
          <button
            className="go"
            onClick={() => void signIn().catch((x) => store.fail(x))}
          >
            Sign in with Ahara
          </button>
          {config && (
            <button className="quiet" onClick={() => void signOut()}>
              Use another account
            </button>
          )}
        </div>
        <footer>
          <Credits />
        </footer>
      </>
    );
  return (
    <>
      {state ? (
        <Studio key={e} />
      ) : loading ? (
        <div className="welcome opening" role="status">
          <h1>Yarnomancy</h1>
          <p>
            <LoaderCircle aria-hidden />
            Opening your studio…
          </p>
        </div>
      ) : error ? (
        <div className="welcome">
          <p role="alert">{error}</p>
          <button className="go" onClick={() => void start()}>
            Try again
          </button>
        </div>
      ) : cat ? (
        <div className="welcome">
          <h1>Yarnomancy</h1>
          <p>
            Plan, write and review illustrated and interactive stories. Each
            manuscript takes place in a world, and a world can hold many.
          </p>
          <Begin />
          <GoneWorlds />
        </div>
      ) : null}
      {!state && (
        <footer>
          <Credits />
        </footer>
      )}
      <PopHost />
      <Tips />
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
