import { Library } from "./Library";
import { Storyboard } from "./Storyboard";
import { createPortal } from "react-dom";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Plus,
  ChevronRight,
  ChevronDown,
  LayoutGrid,
  BookOpen,
  BookMarked,
  MessagesSquare,
  History as Clock,
  Play,
  Lock,
  PenLine,
  MoreHorizontal,
  ArrowLeft,
  ArrowRight,
  X,
  RefreshCw,
  Layers,
  Menu,
  Copy,
  Trash2,
  UserRound,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import {
  api,
  block,
  children,
  depth,
  move,
  insert,
  page,
  placement,
  path,
  tokens,
  active,
  type Place,
  type State,
  type Page,
  type Catalog,
  type Args,
  type Block,
} from "./model";
import { Icon, Logo, Modal } from "./ui";
import { Editor } from "./Editor";
import { example, printScene } from "./example";
import { ManuscriptCard, Writing } from "./Reading";
import { Review, Thread } from "./Review";
import { History } from "./History";
import "@fontsource-variable/source-sans-3";
import "@fontsource-variable/source-serif-4";
import "./style.css";
const tabs = [
  ["Storyboard", LayoutGrid],
  ["Manuscript", BookOpen],
  ["Library", BookMarked],
  ["Reviews", MessagesSquare],
  ["Versions", Clock],
] as const;
const reading = "Read";
function Product({
  create,
  busy,
}: {
  create: (title?: string, terms?: string) => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState(""),
    [terms, setTerms] = useState("");
  return (
    <div className="newProduct">
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          create(title, terms);
        }}
      >
        <h1>Start a story</h1>
        <label>
          Product title
          <input
            required
            autoFocus
            placeholder="Untitled story"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Library context
          <input
            placeholder="setting=coast medium=game"
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy || !title.trim()}>
          <Plus />
          Create product
        </button>
      </form>
      <button disabled={busy} className="example" onClick={() => create()}>
        <img
          alt=""
          ref={(el) => {
            if (el && !el.src) el.src = printScene(0).toDataURL();
          }}
        />
        <div>
          <small>Illustrated example</small>
          <h2>The Last Light</h2>Open a sample project <ArrowRight />
        </div>
      </button>
    </div>
  );
}
function App() {
  const [cat, setCat] = useState<Catalog>(),
    [data, setData] = useState<State>(),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [modal, setModal] = useState(""),
    [auth, setAuth] = useState(false),
    [tick, setTick] = useState(0);
  useEffect(() => {
    const show = () => setAuth(true);
    window.addEventListener("signin", show);
    return () => window.removeEventListener("signin", show);
  }, []);
  function fail(x: string) {
    setErr(x);
  }
  async function load(id?: string) {
    const cat = await api<Catalog>("studio");
    const key = id || localStorage.getItem("edition");
    const e = cat.editions.find((x) => x.id === key) || cat.editions[0];
    const state = e
      ? await api<State>("read_edition", { edition: e.id })
      : undefined;
    if (e) localStorage.setItem("edition", e.id);
    setCat(cat);
    setData(state);
  }
  async function attempt(fn: () => Promise<void>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
      return true;
    } catch (x) {
      fail(String(x));
      return false;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void attempt(() => load());
  }, [tick]);
  async function create(title?: string, terms?: string) {
    await attempt(async () => {
      const edition = title
        ? (
            await api<{ edition: string }>("start_product", {
              title,
              context: tokens(terms || ""),
            })
          ).edition
        : await example();
      await load(edition);
      setModal("");
    });
  }
  async function save(op: string, args: Args) {
    const selected = data!.edition;
    return attempt(async () => {
      const result = await api<{ edition?: string }>(op, {
        edition: selected.id,
        expected: selected.head,
        ...args,
      });
      await load(result.edition || selected.id);
    });
  }
  function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const value = String(new FormData(ev.currentTarget).get("name"));
    if (auth) {
      sessionStorage.setItem("studio", value);
      setAuth(false);
      setTick((n) => n + 1);
    } else {
      localStorage.setItem("author", value);
      setModal("");
    }
  }
  return (
    <>
      {err &&
        createPortal(
          <div className="notice" role="alert">
            {err}
            <button aria-label="Dismiss error" onClick={() => setErr("")}>
              <X />
            </button>
          </div>,
          document.querySelector("dialog[open]") || document.body,
        )}
      <header className="top">
        <Logo />
        {data && cat && (
          <>
            <select
              aria-label="Product and edition"
              value={data.edition.id}
              onChange={(e) => attempt(() => load(e.target.value))}
            >
              {cat.editions.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.title} · {e.name}
                  {e.frozen ? " · Frozen" : ""}
                </option>
              ))}
            </select>
            <button
              aria-label="New product"
              onClick={() => setModal("product")}
            >
              <Plus />
            </button>
          </>
        )}
        <div className="spacer" />
        {busy && <span>Working…</span>}
        {data && (
          <button aria-label="Reload" onClick={() => attempt(() => load())}>
            <RefreshCw />
          </button>
        )}
        <button onClick={() => setModal("user")} aria-label="Writer name">
          <UserRound />
          {localStorage.getItem("author") || "Writer"}
        </button>
      </header>
      {data && cat ? (
        <Studio key={data.edition.id} {...{ cat, data, save, fail, busy }} />
      ) : cat ? (
        <main className="welcome">
          <Product create={create} busy={busy} />
        </main>
      ) : (
        <main className="welcome">
          {!busy && (
            <button onClick={() => setTick((n) => n + 1)}>Reconnect</button>
          )}
        </main>
      )}
      {modal === "product" && (
        <Modal title="New product" close={() => setModal("")}>
          <Product create={create} busy={busy} />
        </Modal>
      )}
      {(auth || modal === "user") && (
        <Modal
          title={auth ? "Sign in" : "Writer name"}
          close={() => {
            setAuth(false);
            setModal("");
          }}
        >
          <form className="pad" onSubmit={submit}>
            <input
              aria-label={auth ? "Studio token" : "Name"}
              autoFocus
              required
              name="name"
              type={auth ? "password" : "text"}
              placeholder={auth ? "Studio token" : "Your name"}
              defaultValue={auth ? "" : localStorage.getItem("author") || ""}
            />
            <button className="primary">{auth ? "Sign in" : "Save"}</button>
          </form>
        </Modal>
      )}
    </>
  );
}
type Props = {
  cat: Catalog;
  data: State;
  save: (op: string, args: Args) => Promise<boolean>;
  fail: (s: string) => void;
  busy: boolean;
};
function Studio({ cat, data, save, fail, busy }: Props) {
  const {
    edition: e,
    book: { pages, order, library },
    findings,
  } = data;
  const pref = "place/" + e.id;
  const [tab, setTab] = useState("Storyboard"),
    [pick, setPick] = useState(localStorage.getItem(pref) || ""),
    [part, setPart] = useState(""),
    [quote, setQuote] = useState(""),
    [popup, setPopup] = useState(""),
    [editor, setEditor] = useState<Page>(),
    [mode, setMode] = useState(""),
    [side, setSide] = useState(false),
    [nav, setNav] = useState(false),
    [fold, setFold] = useState<string[]>([]),
    [speaker, setSpeaker] = useState(""),
    [route, setRoute] = useState<string[]>([]),
    [at, setAt] = useState(0),
    [parent, setParent] = useState(""),
    [region, setRegion] = useState<number[]>([]);
  const [filter, setFilter] = useState(""),
    [libId, setLibId] = useState(""),
    [all, setAll] = useState<Page[]>(),
    [showAll, setShowAll] = useState(false),
    [round, setRound] = useState(""),
    [state, setState] = useState(""),
    [draftRoute, setDraftRoute] = useState("");
  const main = useRef<HTMLElement>(null);
  const lib = tab === "Library",
    board = tab === "Storyboard",
    read = tab === reading;
  const byId = new Map(pages.map((p) => [p.id, p]));
  const lookup = (o: Place) => byId.get(o.page)!;
  const routeOrder = path(order, route).filter((o) =>
    lookup(o).parts.some((b) => b.kind !== "note" && active(b.guard, route)),
  );
  const current =
      order.find((o) => o.id === pick) ||
      order.find((o) => lookup(o).kind !== "Sequence") ||
      order[0],
    card = current && lookup(current);
  const visibleLib = showAll && all ? all : library;
  const results = visibleLib.filter((x) =>
    [x.kind, x.title, x.synopsis, ...x.parts.map((b) => b.body)]
      .join(" ")
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const entry = results.find((x) => x.id === libId) || results[0];
  const point = read
    ? routeOrder.find((o) => o === current) || routeOrder[0]
    : current;
  const p = point && lookup(point);
  const idx = routeOrder.indexOf(point);
  const editable = !e.frozen;
  const hide = order
    .filter((o) => fold.includes(o.id))
    .flatMap((o) => children(order, o.id).slice(1));
  const shown = order.filter((x) => !hide.includes(x));
  const [drag, setDrag] = useState("");
  const [stale, setStale] = useState(false);
  useEffect(() => {
    setStale(false);
    const t = setInterval(() => {
      api<Catalog>("studio")
        .then((c) =>
          setStale(c.editions.find((x) => x.id === e.id)?.head !== e.head),
        )
        .catch(() => {});
    }, 12000);
    return () => clearInterval(t);
  }, [e.head]);
  useEffect(() => {
    if (showAll)
      api<Page[]>("read_library")
        .then(setAll)
        .catch((x) => fail(String(x)));
  }, [showAll, data]);
  useEffect(() => {
    if (tab !== "Manuscript" && tab !== "Storyboard")
      main.current?.scrollTo(0, 0);
  }, [tab, pick]);
  function choose(o: Place, b?: Block) {
    setPick(o.id);
    localStorage.setItem(pref, o.id);
    setPart(b?.id || "");
    setRegion([]);
    setQuote(b ? window.getSelection()?.toString().slice(0, 1200) || "" : "");
    setNav(false);
  }
  function jump(o: Place, b = "", region: number[] = []) {
    choose(o);
    setSpeaker("");
    setPart(b);
    setRegion(region);
    setTab("Manuscript");
    requestAnimationFrame(() =>
      document.getElementById(o.id)?.scrollIntoView({ block: "start" }),
    );
  }
  function openHistory(n: number) {
    setAt(n);
    setTab("Versions");
    setSide(false);
  }
  function edit(x: Page) {
    setEditor(x);
    setPopup("edit");
  }
  function add(par: string) {
    setParent(par);
    setPopup("add");
  }
  function changeTab(t: string) {
    if (t === "Versions") setAt(0);
    setTab(t);
    setSide(false);
    setNav(false);
    if (t === reading) {
      setPart("");
      setQuote("");
      setMode("first");
      if (routeOrder[0]) choose(routeOrder[0]);
    }
    if (t === "Manuscript" && current) jump(current, part, region);
  }
  function arrange(list: Place[]) {
    return save("arrange_storyboard", { order: list });
  }
  const review = point && (
    <Review
      key={point.id + part}
      {...{
        data,
        place: point,
        p,
        part,
        quote,
        route,
        save,
        history: openHistory,
        mode,
        setMode,
      }}
    />
  );
  function form(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    return Object.fromEntries(new FormData(ev.currentTarget));
  }
  const status = state || "all";
  const reviews = findings.filter(
    (f) =>
      (!round || round === f.round) &&
      (status === "all" || f.status === status),
  );
  const addBtn = editable && (
    <button
      className="primary"
      onClick={() =>
        add(
          lib
            ? ""
            : current
              ? card.kind === "Sequence"
                ? current.id
                : current.parent
              : "",
        )
      }
    >
      <Plus />
      {lib ? "New entry" : "Add card"}
    </button>
  );
  return (
    <div className={"studio " + (read ? "reader" : "")}>
      <div className="toolbar">
        <button
          aria-label="Toggle outline"
          className="compact"
          onClick={() => setNav(!nav)}
        >
          <Menu />
        </button>
        <nav>
          {tabs.map(([t, I]) => (
            <button
              aria-label={t}
              className={t === tab ? "active" : ""}
              key={t}
              onClick={() => changeTab(t)}
            >
              <I />
              <span>{t}</span>
            </button>
          ))}
        </nav>
        <div className="spacer" />
        {e.frozen && (
          <small>
            <Lock />
            Frozen
          </small>
        )}
        {stale && <small>New revision · reload</small>}
        <button
          className={read ? "active" : "subtle"}
          onClick={() => changeTab(read ? "Storyboard" : reading)}
        >
          {read ? <X /> : <Play />}
          {read ? "Exit" : "Read"}
        </button>
      </div>
      <div className="workspace">
        {(board || tab === "Manuscript" || lib) && (
          <aside className={"rail " + (nav ? "open" : "")}>
            <div className="row">
              <small>{lib ? "Reference library" : "Outline"}</small>
              <div className="spacer" />
              <button className="compact" onClick={() => setNav(false)}>
                <X />
              </button>
              {!lib && editable && (
                <button aria-label="Add top-level card" onClick={() => add("")}>
                  <Plus />
                </button>
              )}
            </div>
            {lib ? (
              <>
                <input
                  placeholder="Search library"
                  value={filter}
                  onChange={(ev) => setFilter(ev.target.value)}
                />
                {editable && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={showAll}
                      onChange={(ev) => setShowAll(ev.target.checked)}
                    />
                    All products
                  </label>
                )}
                {cat.kinds.map((k) => {
                  const group = results.filter((x) => x.kind === k);
                  return (
                    !!group.length && (
                      <div key={k}>
                        <small>{k}</small>
                        {group.map((x) => (
                          <button
                            key={x.id}
                            className={x === entry ? "active" : ""}
                            onClick={() => {
                              setLibId(x.id);
                              setNav(false);
                            }}
                          >
                            {x.title}
                          </button>
                        ))}
                      </div>
                    )
                  );
                })}
              </>
            ) : (
              shown.map((o) => {
                const x = lookup(o),
                  has = order.some((x) => x.parent === o.id);
                return (
                  <div
                    className={"outline " + (o === current ? "active" : "")}
                    style={{ paddingLeft: depth(order, o) * 13 }}
                    key={o.id}
                    onDragOver={(ev) => ev.preventDefault()}
                    onDrop={() => {
                      if (drag) void arrange(move(order, drag, o.parent, o.id));
                      setDrag("");
                    }}
                  >
                    {has && (
                      <button
                        aria-label={"Toggle " + x.title}
                        onClick={() =>
                          setFold(
                            fold.includes(o.id)
                              ? fold.filter((i) => i !== o.id)
                              : [...fold, o.id],
                          )
                        }
                      >
                        {fold.includes(o.id) ? (
                          <ChevronRight />
                        ) : (
                          <ChevronDown />
                        )}
                      </button>
                    )}
                    <button
                      draggable={editable}
                      onDragStart={() => setDrag(o.id)}
                      onDragEnd={() => setDrag("")}
                      onClick={() => {
                        choose(o);
                        setSpeaker("");
                        requestAnimationFrame(() =>
                          document
                            .getElementById(o.id)
                            ?.scrollIntoView({ block: "nearest" }),
                        );
                      }}
                    >
                      <Icon kind={x.kind} />
                      <span>{x.title}</span>
                    </button>
                  </div>
                );
              })
            )}
            {lib && editable && (
              <button onClick={() => setPopup("vocab")}>
                <Layers />
                Kinds & relationships
              </button>
            )}
          </aside>
        )}
        <main ref={main}>
          {board && (
            <Storyboard
              {...{
                data,
                shown,
                current,
                lookup,
                choose,
                jump,
                arrange,
                drag,
                setDrag,
                fold,
                setFold,
                addBtn,
                add,
                options: () => setPopup("options"),
              }}
            />
          )}
          {tab === "Manuscript" && (
            <div className="manuscript">
              <div className="row sticky">
                <select
                  aria-label="Filter dialogue"
                  value={speaker}
                  onChange={(ev) => setSpeaker(ev.target.value)}
                >
                  <option value="">Full manuscript</option>
                  <option value="*">All dialogue</option>
                  {library
                    .filter((x) => x.kind === "Character")
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title}
                      </option>
                    ))}
                </select>
                <div className="spacer" />
                {addBtn}
              </div>
              {order.map((o) => {
                const x = lookup(o);
                if (
                  speaker &&
                  !x.parts.some((b) =>
                    speaker === "*" ? b.kind === "line" : b.speaker === speaker,
                  )
                )
                  return null;
                return (
                  <div key={o.id} id={o.id}>
                    <ManuscriptCard
                      p={x}
                      library={library}
                      selected={current === o}
                      part={part}
                      select={(b) => choose(o, b)}
                      region={region}
                      speaker={speaker}
                      extra={
                        editable && (
                          <button
                            onClick={() => {
                              choose(o);
                              edit(x);
                            }}
                          >
                            <PenLine />
                            Edit
                          </button>
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}
          {lib && (
            <Library
              {...{
                e,
                order,
                lookup,
                entry,
                visibleLib,
                filter,
                setFilter,
                setLibId,
                jump,
                edit,
                addBtn,
              }}
            />
          )}
          {read &&
            (point ? (
              <div className="experience">
                <div className="row">
                  <button
                    disabled={!idx}
                    onClick={() => choose(routeOrder[idx - 1])}
                  >
                    <ArrowLeft />
                    Previous
                  </button>
                  <div className="spacer" />
                  <small>Page {idx + 1}</small>
                  <div className="spacer" />
                  <button
                    className="subtle"
                    disabled={idx === routeOrder.length - 1}
                    onClick={() => choose(routeOrder[idx + 1])}
                  >
                    Next
                    <ArrowRight />
                  </button>
                </div>
                <article className="sheet">
                  <Writing
                    p={p}
                    library={library}
                    route={route}
                    choose={(v) => {
                      const list = [
                        ...route.filter(
                          (t) => t.split("=")[0] !== v.split("=")[0],
                        ),
                        v,
                      ];
                      setRoute(list);
                      setDraftRoute(list.join(" "));
                    }}
                  />
                </article>
                <details>
                  <summary>Route settings</summary>
                  <form
                    className="row"
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      setRoute(tokens(draftRoute));
                    }}
                  >
                    <input
                      value={draftRoute}
                      placeholder="key=value"
                      onChange={(ev) => setDraftRoute(ev.target.value)}
                    />
                    <button>Apply</button>
                  </form>
                </details>
              </div>
            ) : (
              <p>
                No audience passages on this route.{" "}
                <button onClick={() => setRoute([])}>Reset route</button>
              </p>
            ))}
          {tab === "Reviews" && (
            <div className="history">
              <h1>Review inbox</h1>
              <div className="row">
                <select
                  aria-label="Round"
                  value={round}
                  onChange={(ev) => setRound(ev.target.value)}
                >
                  <option value="">All rounds</option>
                  {[...new Set(findings.map((f) => f.round))]
                    .filter(Boolean)
                    .map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                </select>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(ev) => setState(ev.target.value)}
                >
                  {["all", "open", "ready", "resolved", "rejected"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </div>
              {!reviews.length && (
                <p>
                  There are no comments here. Select writing in the manuscript
                  to start a discussion.
                </p>
              )}
              {reviews.map((f) => (
                <Thread
                  key={f.id}
                  f={f}
                  data={data}
                  save={save}
                  history={() => openHistory(f.revision)}
                  jump={() => {
                    const o =
                      order.find((o) => o.id === f.placement) ||
                      order.find((o) => o.page === f.page);
                    if (
                      o &&
                      (!f.part || lookup(o).parts.some((b) => b.id === f.part))
                    )
                      jump(o, f.part, f.region);
                    else openHistory(f.revision);
                  }}
                />
              ))}
            </div>
          )}
          {tab === "Versions" && (
            <History key={at} start={at} {...{ data, cat, save }} />
          )}
        </main>
        {p && (board || read || tab === "Manuscript") && (
          <>
            <button
              className="compact reviewToggle"
              onClick={() => setSide(!side)}
            >
              <MessagesSquare />
              Review
            </button>
            <aside className={"inspector " + (side ? "open" : "")}>
              <div className="row">
                <small>
                  {read ? (
                    "Read-through"
                  ) : (
                    <>
                      <Icon kind={p.kind} />
                      {p.kind}
                    </>
                  )}
                </small>
                <div className="spacer" />
                {!read && editable && (
                  <button className="subtle" onClick={() => edit(p)}>
                    <PenLine />
                    Edit
                  </button>
                )}
                {!read && (
                  <button
                    aria-label="Card options"
                    onClick={() => setPopup("options")}
                  >
                    <MoreHorizontal />
                  </button>
                )}
                <button className="compact" onClick={() => setSide(false)}>
                  <X />
                </button>
              </div>
              {!read && (
                <>
                  <h2>{p.title}</h2>
                  {board && (
                    <>
                      <p>{p.synopsis}</p>
                      <button className="link" onClick={() => jump(current)}>
                        Open manuscript <ArrowRight />
                      </button>
                    </>
                  )}
                </>
              )}
              {review}
            </aside>
          </>
        )}
      </div>
      <footer className="status">
        <span>
          {busy ? "Saving…" : e.frozen ? "Immutable milestone" : "Saved"} · v
          {e.head}
        </span>
        <div className="spacer" />
        {pages.reduce(
          (n, p) => n + p.parts.filter((x) => x.kind === "line").length,
          0,
        )}{" "}
        lines of dialogue · {findings.filter((f) => f.status === "open").length}{" "}
        open comments
      </footer>
      {popup === "add" && (
        <Modal
          title={lib ? "New library entry" : "Add a card"}
          close={() => setPopup("")}
        >
          <div className="kinds">
            {(lib ? cat.kinds : cat.cards).map((k) => (
              <button
                key={k}
                onClick={() => {
                  const x = page(k);
                  if (lib) {
                    x.scopes = ["product=" + e.product];
                    x.parts = [block("paragraph")];
                  }
                  edit(x);
                }}
              >
                <Icon kind={k} />
                {k}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {popup === "edit" && editor && (
        <Editor
          {...{
            data:
              lib && showAll
                ? { ...data, book: { ...data.book, library: visibleLib } }
                : data,
            cat,
            initial: editor,
            selected: current?.id,
            lib,
            parent,
            save,
            fail,
          }}
          close={() => {
            setPopup("");
            if (lib) {
              setLibId(editor.id);
              setFilter("");
            }
          }}
        />
      )}
      {popup === "vocab" && (
        <Modal title="Library vocabulary" close={() => setPopup("")}>
          <div className="pad">
            {["define_kind", "define_relationship"].map((op, i) => (
              <form
                key={op}
                onSubmit={async (ev) => {
                  if (await save(op, form(ev))) setPopup("");
                }}
              >
                <h3>{i ? "New relationship" : "New kind"}</h3>
                <input
                  required
                  name="name"
                  placeholder={i ? "Verb" : "Kind name"}
                />
                {!!i &&
                  ["source", "target"].map((t) => (
                    <select key={t} name={t}>
                      <option value="">Any {t}</option>
                      {cat.kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  ))}
                <button className="subtle">Register</button>
              </form>
            ))}
          </div>
        </Modal>
      )}
      {popup === "options" && card && (
        <Modal title={card.title} close={() => setPopup("")}>
          <div className="pad">
            <button
              onClick={() => {
                jump(current);
                setPopup("");
              }}
            >
              <BookOpen />
              Read in manuscript
            </button>
            {editable && (
              <>
                <div className="row wrap">
                  <button onClick={() => edit(card)}>
                    <PenLine />
                    Edit
                  </button>
                  <button onClick={() => add(current.id)}>
                    <Plus />
                    Add child
                  </button>
                  <button
                    onClick={async () => {
                      if (
                        await arrange(
                          insert(order, [placement(card.id)], current.parent),
                        )
                      )
                        setPopup("");
                    }}
                  >
                    <Copy />
                    Reuse at end
                  </button>
                </div>
                <div className="row">
                  {[-1, 1].map((d) => {
                    const siblings = order.filter(
                      (x) => x.parent === current.parent,
                    );
                    const i = siblings.indexOf(current);
                    return (
                      <button
                        key={d}
                        disabled={!siblings[i + d]}
                        onClick={async () => {
                          if (
                            await arrange(
                              move(
                                order,
                                current.id,
                                current.parent,
                                siblings[i + (d === 1 ? 2 : -1)]?.id,
                              ),
                            )
                          )
                            setPopup("");
                        }}
                      >
                        {d < 0 ? <ArrowUp /> : <ArrowDown />}Move{" "}
                        {d < 0 ? "up" : "down"}
                      </button>
                    );
                  })}
                </div>
                <form
                  onSubmit={async (ev) => {
                    const v = form(ev);
                    const next =
                      v.parent === current.parent
                        ? order
                        : move(order, current.id, String(v.parent));
                    if (
                      await arrange(
                        next.map((x) =>
                          x === current || x.id === current.id
                            ? { ...x, guard: String(v.guard) }
                            : x,
                        ),
                      )
                    )
                      setPopup("");
                  }}
                >
                  <label>
                    Parent
                    <select name="parent" defaultValue={current.parent}>
                      <option value="">Top level</option>
                      {order
                        .filter((x) => !children(order, current.id).includes(x))
                        .map((x) => (
                          <option value={x.id} key={x.id}>
                            {lookup(x).title}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Show when
                    <input
                      name="guard"
                      defaultValue={current.guard}
                      placeholder="channel=cut"
                    />
                  </label>
                  <button className="primary">Save placement</button>
                </form>
                <button className="danger" onClick={() => setPopup("delete")}>
                  <Trash2 />
                  Remove placement
                </button>
              </>
            )}
          </div>
        </Modal>
      )}
      {popup === "delete" && (
        <Modal title="Remove from storyboard?" close={() => setPopup("")}>
          <div className="pad">
            <p>
              This removes “{card.title}” and{" "}
              {children(order, current.id).length - 1} nested cards. Earlier
              revisions stay available.
            </p>
            <button onClick={() => setPopup("")}>Cancel</button>
            <button
              className="danger"
              onClick={async () => {
                if (
                  await arrange(
                    order.filter(
                      (x) => !children(order, current.id).includes(x),
                    ),
                  )
                )
                  setPopup("");
              }}
            >
              Remove
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
