import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Circle,
  Copy,
  Diff,
  GitBranchPlus,
  Globe,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  Play,
  Plus,
  Redo2,
  Search,
  Undo2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { config, connect, signIn, signOut } from "./session";
import { api, depth, children, type Page, type Place } from "./model";
import { store, useStudio } from "./store";
import {
  Ask,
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
  Face,
  getUi,
  go,
  jump,
  live,
  openEntry,
  openFinding,
  restore,
  scenes,
  setUi,
  spoken,
  uses,
  useTones,
  useUi,
  type View,
} from "./studio";
import { example, printScene } from "./example";
import { Board } from "./Board";
import { cardMenu, Manuscript } from "./Manuscript";
import { addEntry, Entry } from "./Entry";
import { Threads } from "./Threads";
import { Read } from "./Read";
import { Compare } from "./Compare";
import { round, StateIcon } from "./Comments";
import "@fontsource-variable/source-sans-3";
import "@fontsource-variable/source-serif-4";
import "./style.css";

const views = [
  ["Storyboard", LayoutGrid],
  ["Manuscript", BookOpen],
  ["Cast", Users],
  ["World", Globe],
  ["Threads", Network],
] as const;

function NewStory({ done }: { done?: () => void }) {
  const { cat } = useStudio();
  const [title, setTitle] = useState("");
  const [terms, setTerms] = useState<string[]>([]);
  const [setting, setSetting] = useState("");
  const [busy, setBusy] = useState(false);
  const known = [...new Set(cat?.editions.flatMap((e) => e.context))].sort();
  return (
    <form
      className="card fresh"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        setBusy(true);
        const slug = setting
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
        try {
          const made = await api<{ edition: string }>("start_product", {
            title: title.trim(),
            context: [...terms, ...(slug ? ["setting=" + slug] : [])],
          });
          await store.open(made.edition);
          done?.();
        } catch (x) {
          store.fail(x);
        }
        setBusy(false);
      }}
    >
      <input
        data-first
        className="big"
        aria-label="Story title"
        placeholder="Story title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {known.length > 0 && (
        <fieldset>
          <legend>Share cast and world with stories that have</legend>
          {known.map((t) => (
            <button
              type="button"
              key={t}
              className="chip"
              aria-pressed={terms.includes(t)}
              onClick={() =>
                setTerms(
                  terms.includes(t)
                    ? terms.filter((x) => x !== t)
                    : [...terms, t],
                )
              }
            >
              {t.replace("=", " ")}
            </button>
          ))}
        </fieldset>
      )}
      <input
        aria-label="Shared setting"
        placeholder="Shared setting, if it has one"
        value={setting}
        onChange={(e) => setSetting(e.target.value)}
      />
      <button className="go" disabled={busy || !title.trim()}>
        Start
      </button>
    </form>
  );
}
function EditionMenu({ at }: { at: Element }) {
  const { cat, state } = useStudio();
  const e = state!.edition;
  const mine = cat!.editions.filter((x) => x.product === e.product);
  const others = [
    ...new Map(
      cat!.editions
        .filter((x) => x.product !== e.product)
        .sort((a, b) => Number(b.frozen) - Number(a.frozen))
        .map((x) => [x.product, x]),
    ).values(),
  ].sort((a, b) => a.title.localeCompare(b.title));
  const create = (op: string, name: string) =>
    void store.call<{ edition: string }>(op, { name }).then(
      (x) => store.open(x.edition),
      () => {},
    );
  return (
    <>
      <h4>{e.title}</h4>
      {mine.map((x) => (
        <Item
          key={x.id}
          icon={x.frozen ? Lock : undefined}
          on={x.id === e.id}
          run={() => void store.open(x.id).catch(() => {})}
        >
          {x.name}
          {x.frozen && <small>Frozen</small>}
        </Item>
      ))}
      <hr />
      <Item icon={Diff} run={() => go("Compare", { since: 0 })}>
        See what changed
      </Item>
      <Item
        icon={GitBranchPlus}
        run={() =>
          pop(
            at,
            "New version",
            <Ask
              label="Version name"
              go="Start"
              done={(v) => create("branch_edition", v)}
            />,
          )
        }
      >
        Try a different version…
      </Item>
      <Item
        icon={Lock}
        run={() =>
          pop(
            at,
            "Freeze",
            <Ask
              label="Name, such as First reading"
              go="Freeze"
              done={(v) => create("freeze_milestone", v)}
            />,
          )
        }
      >
        Freeze a copy…
      </Item>
      <Item
        icon={MessageSquare}
        run={() =>
          pop(
            at,
            "Review round",
            <Ask
              label="Review round"
              start={round()}
              go="Set"
              done={(v) => {
                localStorage.setItem("round", v);
                store.say("New comments go to " + v);
              }}
            />,
          )
        }
      >
        Review round: {round()}
      </Item>
      <hr />
      <div className="list">
        {others.map((x) => (
          <Item
            key={x.product}
            icon={BookOpen}
            run={() => void store.open(x.id).catch(() => {})}
          >
            {x.title}
          </Item>
        ))}
      </div>
      <Item
        icon={Plus}
        run={() => pop(at, "New story", <NewStory done={() => shut()} />)}
      >
        New story…
      </Item>
    </>
  );
}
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
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase();
    const story = scenes(book);
    const cards: Hit[] = story.map(({ place, card }) => ({
      key: place.id,
      mark: <Icon kind={card.kind} />,
      text: card.title,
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
    const lines: Hit[] = story.flatMap(({ place, card }) =>
      card.parts.flatMap((b) => {
        const text = [b.body, b.caption, ...b.balloons.map((l) => l.body)]
          .filter(Boolean)
          .join(" ");
        const i = text.toLowerCase().indexOf(words);
        return i < 0
          ? []
          : [
              {
                key: place.id + b.id,
                mark: b.speaker ? (
                  <Face
                    p={book.library.find((p) => p.id === b.speaker)}
                    tone={tones[b.speaker]}
                  />
                ) : (
                  <Icon kind={card.kind} />
                ),
                text:
                  (i > 30 ? "…" : "") + text.slice(Math.max(0, i - 30), i + 70),
                note: card.title,
                run: () => jump(place.id, b.id),
              },
            ];
      }),
    );
    const match = (h: Hit) => (h.text + h.note).toLowerCase().includes(words);
    return [...cards.filter(match), ...entries.filter(match), ...lines].slice(
      0,
      40,
    );
  }, [q, book, tones]);
  return (
    <>
      <input
        className="find"
        data-first
        aria-label="Find anything"
        placeholder="Find a scene, a line, a character or a place"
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
        {!hits.length && <p className="none">Nothing matches.</p>}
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
  const u = useUi();
  const { book, findings, edition } = state!;
  const tones = useTones(book.library);
  const [fold, setFold] = useState<string[]>([]);
  const toggle = (k: string) =>
    setFold(fold.includes(k) ? fold.filter((x) => x !== k) : [...fold, k]);
  const readOnly = edition.frozen;
  const is = {
    open: (s: string) => s === "open",
    ready: (s: string) => s === "ready",
    done: (s: string) => s === "resolved" || s === "rejected",
  };
  const chip = (
    k: "open" | "ready" | "done",
    label: string,
    I: typeof Circle,
  ) => {
    const n = findings.filter((f) => is[k](f.status)).length;
    return (
      <button
        key={k}
        aria-pressed={u.filter === k}
        aria-label={n + " " + label}
        data-tip={n + " " + label}
        onClick={() => setUi({ filter: u.filter === k ? "" : k })}
      >
        <I aria-hidden />
        {n}
      </button>
    );
  };
  const filter = findings.length > 0 && (
    <div className="chips" role="group" aria-label="Show comments">
      {chip("open", "open comments", Circle)}
      {chip("ready", "ready to check", CircleDot)}
      {chip("done", "finished", Check)}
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
  } else if (u.view === "Cast") {
    const cast = book.library
      .filter((p) => p.kind === "Character" && !p.removed)
      .sort((a, b) => a.title.localeCompare(b.title));
    const now = book.library.some((p) => p.id === u.cast)
      ? u.cast
      : cast[0]?.id;
    const story = scenes(book);
    body = cast.map((p) => {
      const n = story.reduce((s, x) => s + spoken(x.card, p.id), 0);
      return row(
        p.id,
        p.id === now,
        <Face p={p} tone={tones[p.id]} />,
        p.title,
        n > 0 && <b className="n">{n}</b>,
        () => openEntry(p.id),
      );
    });
  } else if (u.view === "World") {
    const all = book.library
      .filter((p) => p.kind !== "Character" && !p.removed)
      .sort((a, b) => a.title.localeCompare(b.title));
    const story = scenes(book);
    const kinds = [...new Set(all.map((p) => p.kind))].sort();
    const first = all[0]?.id;
    const now = book.library.some((p) => p.id === u.world) ? u.world : first;
    body = kinds.map((k) => (
      <div key={k}>
        <button
          className="r act"
          aria-expanded={!fold.includes(k)}
          onClick={() => toggle(k)}
        >
          {fold.includes(k) ? (
            <ChevronRight aria-hidden />
          ) : (
            <ChevronDown aria-hidden />
          )}
          <span>{k}</span>
        </button>
        {!fold.includes(k) &&
          all
            .filter((p) => p.kind === k)
            .map((p) => {
              const n = story.filter((s) => uses(s.card, p.id)).length;
              return row(
                p.id,
                p.id === now,
                <Icon kind={k} />,
                p.title,
                n > 0 && (
                  <b
                    className="n"
                    data-tip={"In " + n + (n === 1 ? " scene" : " scenes")}
                  >
                    {n}
                  </b>
                ),
                () => openEntry(p.id),
                undefined,
                1,
              );
            })}
      </div>
    ));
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
    body = book.order
      .filter((o) => !hidden.has(o.id))
      .map((o) => {
        const p = book.pages.find((x) => x.id === o.page);
        if (!p) return null;
        const d = depth(book.order, o);
        if (p.kind === "Sequence")
          return (
            <button
              key={o.id}
              className="r act"
              style={{ paddingLeft: 8 + d * 12 }}
              aria-expanded={!fold.includes(o.id)}
              onClick={() => toggle(o.id)}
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
              {fold.includes(o.id) ? (
                <ChevronRight aria-hidden />
              ) : (
                <ChevronDown aria-hidden />
              )}
              <span>{p.title}</span>
            </button>
          );
        const n = open(o, p);
        return row(
          o.id,
          o.id === u.place,
          <Icon kind={p.kind} />,
          p.title,
          n > 0 && (
            <b className="n o" aria-label={n + " open comments"}>
              <MessageSquare aria-hidden />
              {n}
            </b>
          ),
          () => {
            setUi({ place: o.id });
            if (getUi().view === "Storyboard" && !u.plan)
              document
                .querySelector(`.k[aria-pressed="true"]`)
                ?.scrollIntoView({ block: "nearest" });
            else jump(o.id);
          },
          (at) => cardMenu(at, o.id, readOnly, "Storyboard"),
          d,
        );
      });
  }
  const person = u.view === "Cast";
  const gone =
    u.filter || (!person && u.view !== "World")
      ? []
      : book.library
          .filter((p) => p.removed && (p.kind === "Character") === person)
          .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <aside className={"rail" + (u.drawer ? " open" : "")} aria-label="Outline">
      <div className="railTop">
        {filter || <span className="sp" />}
        {!readOnly && (person || u.view === "World") && (
          <Glyph
            icon={Plus}
            tip={person ? "Add a character" : "Add to the world"}
            run={(el) => addEntry(el, person)}
          />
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
                  p.id === (person ? u.cast : u.world),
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
function Status() {
  const { saving, dirty, error, said, undo, redo, state } = useStudio();
  const { findings, edition } = state!;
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
        {said}
        {said && undo === said && <button onClick={store.undo}>Undo</button>}
      </span>
      <span className="sp" />
      {(open > 0 || ready > 0) && (
        <span className="tally">
          {[open && open + " open", ready && ready + " ready to check"]
            .filter(Boolean)
            .join(", ")}
        </span>
      )}
    </footer>
  );
}
function Studio() {
  const { state } = useStudio();
  const u = useUi();
  const e = state!.edition;
  const full = u.view === "Read" || u.view === "Compare";
  useEffect(() => {
    const pull = () =>
      document.visibilityState === "visible" && void store.refresh();
    const t = setInterval(pull, 15000);
    document.addEventListener("visibilitychange", pull);
    addEventListener("pagehide", store.keep);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", pull);
      removeEventListener("pagehide", store.keep);
    };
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
            tip="Outline"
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
        <button
          className="ed"
          onClick={(ev) =>
            pop(
              ev.currentTarget,
              "Story and version",
              <EditionMenu at={ev.currentTarget} />,
            )
          }
        >
          <span>{e.title}</span>
          <i>{e.name}</i>
          {e.frozen && <Lock aria-label="Frozen" />}
          <ChevronDown aria-hidden />
        </button>
        <nav aria-label="Views">
          {views.map(([v, I]) => (
            <button
              key={v}
              aria-current={u.view === v ? "page" : undefined}
              onClick={() =>
                v === "Manuscript" && u.place && u.view !== "Manuscript"
                  ? jumpBack()
                  : go(v as View)
              }
            >
              <I aria-hidden />
              {v}
            </button>
          ))}
        </nav>
        <Glyph icon={Search} tip="Find anything  Ctrl K" run={find} />
        <Glyph
          icon={Play}
          tip="Read as the audience"
          className={u.view === "Read" ? "lit" : ""}
          run={() =>
            u.view === "Read" ? go(u.back) : go("Read", { read: u.plan })
          }
        />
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
        aria-label={u.view}
      >
        {u.view === "Storyboard" ? (
          <Board />
        ) : u.view === "Manuscript" ? (
          <Manuscript />
        ) : u.view === "Cast" || u.view === "World" ? (
          <Entry key={u.view} person={u.view === "Cast"} />
        ) : u.view === "Threads" ? (
          <Threads />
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
// Return to where the writer was, unless a different scene was picked meanwhile.
let left = "";
function jumpBack() {
  const { place } = getUi();
  if (left === place) go("Manuscript");
  else jump(place);
}
function App() {
  const { cat, state, loading, error } = useStudio();
  const [auth, setAuth] = useState(false);
  const [busy, setBusy] = useState(false);
  const u = useUi();
  const e = state?.edition.id;
  if (u.view === "Manuscript") left = u.place;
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
  if (e && shown !== e) {
    setShown(e);
    queueMicrotask(() => restore(e));
  }
  if (auth)
    return (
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
    );
  return (
    <>
      {state ? (
        <Studio key={e} />
      ) : cat ? (
        <div className="welcome">
          <h1>Yarnomancy</h1>
          <NewStory />
          <button
            className="sample"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await store.open(await example());
              } catch (x) {
                store.fail(x);
              }
              setBusy(false);
            }}
          >
            <img
              alt=""
              ref={(el) => {
                if (el && !el.src) el.src = printScene(0).toDataURL();
              }}
            />
            <span>
              <b>The Last Light</b>
              {busy ? "Opening…" : "Look around a sample story"}
            </span>
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      ) : (
        <div className="welcome">
          {loading ? (
            <p>Opening your stories…</p>
          ) : (
            <>
              <p role="alert">{error}</p>
              <button className="go" onClick={() => void start()}>
                Try again
              </button>
            </>
          )}
        </div>
      )}
      <PopHost />
      <Tips />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
