import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Ellipsis,
  EyeOff,
  FolderPlus,
  Layers,
  GitBranch,
  ImagePlus,
  Info,
  LayoutGrid,
  MessageSquare,
  MoveLeft,
  MapPin,
  MoveRight,
  Pencil,
  Plus,
  Repeat2,
  StickyNote,
  Target,
  Trash2,
} from "lucide-react";
import {
  children,
  afterTree,
  depth,
  newId,
  insert,
  needs,
  ordered,
  placement,
  setters,
  type Block,
  type Book,
  type Finding,
  type Page,
  type Place,
} from "./model";
import { filled, isFolder, locked, roomy, typeOf } from "./folders";
import { addTo, GapButton, stageMenu, typeMenu } from "./FolderMenus";
import { store, useHydrate, useStudio } from "./store";
import { Art, cardName, choosePicture, Glyph, Icon, Item, pop } from "./ui";
import { focusAfter, Plain } from "./Text";
import {
  nameOf,
  addCard,
  addPart as add,
  Conditions,
  Face,
  fill,
  go,
  jump,
  KindMenu,
  fieldsOf,
  layoutOf,
  LinkMenu,
  live,
  openEntry,
  opened,
  remove,
  rename,
  scenes,
  sectionWord,
  setGuard,
  setUi,
  shift,
  shortName,
  showReveal,
  speakers,
  useTones,
  useUi,
  when,
} from "./studio";
import { addMenu, fresh, Passage, startComment } from "./Passage";
import { ProseEditor } from "./ProseEditor";
import { Comic } from "./Comic";
import {
  lacksPurpose,
  PageDetails,
  pageExtras,
  placementMenu,
} from "./Placement";
import { Margin } from "./Comments";

type Shared = {
  library: Page[];
  tones: Record<string, string>;
  readOnly: boolean;
};
const stageOf = (b: Block) =>
  b.kind === "screen"
    ? "Screen"
    : b.kind === "briefing"
      ? "Briefing"
      : b.kind === "objective" || b.kind === "optional"
        ? "Goals"
        : ["success", "failure", "aftermath"].includes(b.kind) ||
            /(^|\s)result=(success|failure)(\s|$)/.test(b.guard)
          ? "Ending"
          : "In play";
function SceneBody({
  place,
  p,
  book,
  findings,
  comment,
  part,
  conflicts,
  library,
  tones,
  readOnly,
  called,
  short,
  fixed,
  longForm,
}: Shared & {
  // What the page is known by, in full and inside its folder, and whether its stage
  // decides that.
  called: string;
  short: string;
  fixed: boolean;
  longForm: boolean;
  place: Place;
  p: Page;
  book: Book;
  findings: Finding[];
  comment?: Finding;
  part: string;
  conflicts: Record<string, Block>;
}) {
  const marks = new Map<string, string[]>();
  for (const f of findings) {
    const a = p.parts.findIndex((b) => b.id === f.part);
    if (a < 0) continue;
    const z = p.parts.findIndex((b) => b.id === f.through);
    for (let i = a; i <= Math.max(a, z); i++)
      marks.set(p.parts[i].id, [
        ...(marks.get(p.parts[i].id) || []),
        f.through ? "" : f.quote,
      ]);
  }
  const lit = comment?.part || part;
  const row = (b: Block, label = true) => (
    <Passage
      key={b.id}
      {...{ p, b, place, library, tones, readOnly, label }}
      marks={marks.get(b.id)}
      on={lit === b.id}
      book={
        b.kind === "slot" || setters.includes(b.kind) || b.guard
          ? book
          : undefined
      }
      conflict={conflicts[b.id]}
    />
  );
  const comic = (parts: Block[]) => (
    <Comic
      key={parts[0].id}
      {...{ p, parts, place, library, tones, readOnly, book }}
      selected={lit}
      marked={[...marks.keys()]}
    />
  );
  const cast = speakers(p);
  return (
    <section
      data-format={layoutOf(p.kind)}
      className={"scene" + (depth(book.order, place) > 1 ? " deep" : "")}
      id={"scene-" + place.id}
      data-page={p.id}
      data-place={place.id}
      aria-label={called}
    >
      <div className="sc">
        <h2>
          <Plain
            single
            value={fixed ? short : p.title}
            label="Page title"
            owner={"title-" + place.id}
            placeholder={short}
            readOnly={readOnly || fixed}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || readOnly) return;
              e.preventDefault();
              if (!focusAfter(e.currentTarget, ".scene", 0) && !p.parts.length)
                addMenu(e.currentTarget, p);
            }}
            change={(title) =>
              store.patch(
                p.id,
                (x) => ({ ...x, title }),
                "Renamed a page",
                p.id + "t",
              )
            }
          />
        </h2>
        {place.guard && (
          <button
            className="g branch"
            aria-label="Shown only on some routes"
            data-tip={"Only if " + when(book, place.guard)}
            disabled={readOnly}
            onClick={(e) => guardMenu(e.currentTarget, place.id)}
          >
            <GitBranch aria-hidden />
          </button>
        )}
        <span className="avs">
          {cast.map((c) => (
            <button
              key={c}
              onClick={() => openEntry(c)}
              aria-label={library.find((x) => x.id === c)?.title}
            >
              <Face p={library.find((x) => x.id === c)} tone={tones[c]} />
            </button>
          ))}
        </span>
        {layoutOf(p.kind) === "Prose" && (
          <button
            className={"quiet mode-btn" + (longForm ? " on" : "")}
            aria-pressed={longForm}
            data-tip={
              longForm
                ? "Switch to block editor"
                : "Edit paragraphs continuously in long-form prose view"
            }
            onClick={() => setUi({ longForm: !longForm })}
          >
            <BookOpen aria-hidden />
            {longForm ? "Blocks" : "Long-form"}
          </button>
        )}
        <Glyph
          icon={Ellipsis}
          tip="Page actions"
          run={(el) => cardMenu(el, place.id, readOnly, "Manuscript")}
        />
      </div>
      <PageDetails p={p} place={place} readOnly={readOnly} />
      {p.loaded === false ? (
        <p className="none">Loading page…</p>
      ) : layoutOf(p.kind) === "Prose" && longForm ? (
        <ProseEditor
          {...{
            p,
            place,
            book,
            library,
            tones,
            readOnly,
            marks,
            lit,
            conflicts,
          }}
        />
      ) : layoutOf(p.kind) === "Mission briefing" ? (
        <div className="mi">
          {runs(p.parts, (b) => b.kind).map((group) => (
            <div className="stg" key={group[0].id}>
              <b>
                {
                  {
                    heading: "Location",
                    briefing: "Situation",
                    objective: "Objectives",
                    instruction: "Instructions",
                    optional: "Optional goals",
                    image: "Map",
                    note: "Notes",
                  }[group[0].kind]
                }
              </b>
              <div>{group.map((b) => row(b, false))}</div>
            </div>
          ))}
        </div>
      ) : layoutOf(p.kind) === "Mission" ? (
        <Mission {...{ p, row, readOnly }} />
      ) : layoutOf(p.kind) === "Gameplay" ? (
        <div className="gp">
          <div className="author-only">
            <EyeOff aria-hidden />
            Author-only mechanical plan — hidden from readers and exports
          </div>
          {p.parts.map((b) => row(b))}
        </div>
      ) : (
        runs(p.parts, (b) => b.kind === "panel").map((g) =>
          g[0].kind === "panel" ? comic(g) : g.map((b) => row(b)),
        )
      )}
      {!readOnly &&
        p.loaded !== false &&
        layoutOf(p.kind) !== "Mission" &&
        !(layoutOf(p.kind) === "Prose" && longForm) && (
          <div className="more">
            {layoutOf(p.kind) === "Gameplay" && (
              <>
                <button
                  className="quiet plus"
                  onClick={() =>
                    add(
                      p.id,
                      "",
                      fresh("requirement", p, ""),
                      "Added requirement",
                    )
                  }
                >
                  <Plus aria-hidden />
                  Requirement
                </button>
                <button
                  className="quiet plus"
                  onClick={() =>
                    add(p.id, "", fresh("unit", p, ""), "Added unit")
                  }
                >
                  <Plus aria-hidden />
                  Unit
                </button>
              </>
            )}
            <Glyph
              icon={Plus}
              tip={
                layoutOf(p.kind) === "Comic"
                  ? "Add a panel"
                  : "Add to this page"
              }
              run={(el) =>
                layoutOf(p.kind) === "Comic"
                  ? add(p.id, "", fresh("panel", p, ""), "Added a panel")
                  : addMenu(el, p)
              }
            />
          </div>
        )}
    </section>
  );
}
const Scene = memo(SceneBody, sameScene);
// Typing in one scene should not redraw the others. A scene depends on the rest
// of the book only through links and conditions.
function sameScene(
  a: Parameters<typeof SceneBody>[0],
  b: Parameters<typeof SceneBody>[0],
) {
  const linked =
    !!b.place.guard ||
    layoutOf(b.p.kind) === "Choice" ||
    b.p.parts.some(
      (x) => x.kind === "slot" || setters.includes(x.kind) || x.guard,
    );
  return (Object.keys(b) as (keyof typeof b)[]).every((k) => {
    if (k === "book" && !linked) return true;
    if (k === "findings")
      return (
        a.findings.length === b.findings.length &&
        a.findings.every((f, i) => f === b.findings[i])
      );
    return a[k] === b[k];
  });
}
export function runs<T>(list: T[], key: (x: T) => unknown) {
  const out: T[][] = [];
  for (const x of list) {
    if (out.length && key(out.at(-1)![0]) === key(x)) out.at(-1)!.push(x);
    else out.push([x]);
  }
  return out;
}
// A mission reads from briefing to ending. Both endings sit side by side.
function Mission({
  p,
  row,
  readOnly,
}: {
  p: Page;
  row: (b: Block, label?: boolean) => ReactNode;
  readOnly: boolean;
}) {
  const next: Record<string, string> = {
    Briefing: "briefing",
    Goals: "objective",
  };
  return (
    <div className="mi">
      {runs(p.parts, stageOf).map((g) => {
        const stage = stageOf(g[0]);
        const last = g.at(-1)!.id;
        const plus = !readOnly &&
          stage !== "Screen" &&
          stage !== "Briefing" && (
            <button
              className="quiet plus"
              onClick={(e) =>
                next[stage]
                  ? add(p.id, last, fresh(next[stage], p, last), "Added a goal")
                  : addMenu(e.currentTarget, p, last)
              }
            >
              <Plus aria-hidden />
              {stage === "Goals" ? "Goal" : "Add"}
            </button>
          );
        if (stage === "Screen") return row(g[0]);
        const fork =
          stage === "Ending" &&
          g.some((b) => /result=/.test(b.guard) || b.kind !== "aftermath");
        const good = (b: Block) =>
          b.kind === "success" || needs(b.guard).includes("result=success");
        const empty = (kind: string) =>
          !readOnly && (
            <button
              className="quiet"
              onClick={() =>
                add(p.id, last, fresh(kind, p, last), "Added an ending")
              }
            >
              <Plus aria-hidden />
              Write this
            </button>
          );
        const bad = (b: Block) =>
          b.kind === "failure" || needs(b.guard).includes("result=failure");
        return (
          <div className="stg" key={g[0].id}>
            <b>{stage}</b>
            <div>
              {fork ? (
                <>
                  <div className="fork">
                    <div className="good">
                      <h5>If it succeeds</h5>
                      {g.some(good)
                        ? g.filter(good).map((b) => row(b, false))
                        : empty("success")}
                    </div>
                    <div className="bad">
                      <h5>If it fails</h5>
                      {g.some(bad)
                        ? g.filter(bad).map((b) => row(b, false))
                        : empty("failure")}
                    </div>
                  </div>
                  {g.filter((b) => !good(b) && !bad(b)).map((b) => row(b))}
                </>
              ) : (
                g.map((b) =>
                  row(
                    b,
                    b.kind === "optional" ||
                      !["Briefing", "Goals"].includes(stage),
                  ),
                )
              )}
              {plus}
            </div>
          </div>
        );
      })}
      {!readOnly && !p.parts.length && (
        <Glyph
          icon={Plus}
          tip="Add to this mission"
          run={(el) => addMenu(el, p)}
        />
      )}
    </div>
  );
}
export function guardMenu(
  at: Element | { x: number; y: number },
  place: string,
) {
  pop(
    at,
    "When this page appears",
    <Conditions
      subject="page"
      guard={() => store.book.order.find((o) => o.id === place)?.guard || ""}
      set={(g) => setGuard(place, g)}
    />,
  );
}
function Details({ id }: { id: string }) {
  useStudio();
  useHydrate([id]);
  const p = store.page(id);
  if (!p) return null;
  const set = (k: "synopsis" | "notes") => (v: string) =>
    store.patch(id, (x) => ({ ...x, [k]: v }), "Typing " + k, id + k);
  return (
    <div className="card">
      {p.cover && (
        <div className="cover">
          <Art asset={p.cover} />
        </div>
      )}
      <label>
        Synopsis
        <Plain
          value={p.synopsis}
          label="Synopsis"
          placeholder="One line for the storyboard"
          change={set("synopsis")}
        />
      </label>
      <label>
        Notes
        <Plain
          value={p.notes}
          label="Notes"
          placeholder="Only writers see these"
          change={set("notes")}
        />
      </label>
    </div>
  );
}
export function cardMenu(
  at: Element | { x: number; y: number },
  place: string,
  readOnly: boolean,
  from: "Manuscript" | "Storyboard",
) {
  const o = store.book.order.find((x) => x.id === place);
  const p = o && store.page(o.page);
  if (!o || !p) return;
  const { book } = store;
  const act = isFolder(book, p);
  const single = locked(book, p);
  const has = children(store.book.order, place).length > 1;
  const again = store.book.order.filter((x) => x.page === p.id).length > 1;
  const link = useStudio.getState().state!.book.library;
  const talk = (
    <Item
      icon={MessageSquare}
      k="c"
      run={() => {
        if (from === "Storyboard") jump(place);
        startComment({ page: p.id, place });
      }}
    >
      Comment
    </Item>
  );
  const open = from === "Storyboard" && (
    <Item icon={BookOpen} run={() => jump(place)}>
      Open
    </Item>
  );
  if (readOnly)
    return pop(
      at,
      act ? "Section actions" : "Page actions",
      <>
        {open}
        {!act && talk}
      </>,
    );
  pop(
    at,
    act ? "Section actions" : "Page actions",
    <>
      {open || (
        <Item
          icon={LayoutGrid}
          run={() => {
            showReveal(place);
            go("Storyboard", { place, plan: ordered(o) ? "" : "/" + o.mode });
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                document
                  .querySelector('.k[aria-current="true"]')
                  ?.scrollIntoView({ block: "center" }),
              ),
            );
          }}
        >
          Show on storyboard
        </Item>
      )}
      {(act ? o.parent : !single) && (
        <Item icon={Pencil} run={() => rename(place)}>
          Rename
        </Item>
      )}
      {act && (
        <Item icon={Layers} run={() => typeMenu(at, place)}>
          Folder type…
        </Item>
      )}
      {!act && talk}
      <Item
        icon={StickyNote}
        run={() => pop(at, "Synopsis and notes", <Details id={p.id} />)}
      >
        Synopsis and notes…
      </Item>
      {lacksPurpose(p) && (
        <Item
          icon={Target}
          tip="Private notes on who wants what, what is in the way and what changes"
          run={() => {
            if (from === "Storyboard") jump(place);
            fill("purpose-wants-" + p.id);
          }}
        >
          Add purpose
        </Item>
      )}
      {!act && (
        <Item
          icon={ImagePlus}
          run={() =>
            choosePicture((cover) =>
              store.patch(p.id, (x) => ({ ...x, cover }), "Changed the cover"),
            )
          }
        >
          {p.cover ? "Replace cover…" : "Add cover…"}
        </Item>
      )}
      {p.cover && (
        <Item
          run={() =>
            store.patch(p.id, (x) => ({ ...x, cover: "" }), "Removed the cover")
          }
        >
          Remove cover
        </Item>
      )}
      {!act && !["Dossier", "Lore"].includes(p.kind) && (
        <Item
          mark={<Icon kind={p.kind} />}
          run={() =>
            pop(
              at,
              "Change what this is",
              <KindMenu
                current={p}
                choose={(kind) =>
                  store.patch(
                    p.id,
                    (x) => ({ ...x, kind }),
                    "Changed to " + cardName(kind).toLowerCase(),
                  )
                }
              />,
            )
          }
        >
          Change {cardName(p.kind).toLowerCase()} to…
        </Item>
      )}
      {link.some((x) => x.kind === "Place") && !act && (
        <Item
          icon={Info}
          run={() =>
            pop(
              at,
              "Set in",
              <LinkMenu
                refs={() =>
                  store
                    .page(p.id)!
                    .links.filter((l) => l.verb === "set in")
                    .map((l) => l.target)
                }
                set={(targets) =>
                  store.patch(
                    p.id,
                    (x) => ({
                      ...x,
                      links: [
                        ...x.links.filter((l) => l.verb !== "set in"),
                        ...targets
                          .filter((t) => store.page(t)?.kind === "Place")
                          .map((target) => ({ verb: "set in", target })),
                      ],
                    }),
                    "Changed where a page is set",
                  )
                }
              />,
            )
          }
        >
          Set in…
        </Item>
      )}
      <Item icon={GitBranch} run={() => guardMenu(at, place)}>
        Show only if…
      </Item>
      {!act && (
        <Item
          icon={MapPin}
          tip="In story order, as an optional discovery, or unplaced"
          run={() => placementMenu(at, o)}
        >
          Placement…
        </Item>
      )}
      {!act && pageExtras(at, p, o)}
      <hr />
      {ordered(o) && (
        <>
          {o.stage && (
            <Item icon={Layers} stay run={() => stageMenu(at, place)}>
              Stage…
            </Item>
          )}
          {!single && (
            <>
              <Item icon={MoveLeft} run={() => shift(place, -1)}>
                Move earlier
              </Item>
              <Item icon={MoveRight} run={() => shift(place, 1)}>
                Move later
              </Item>
            </>
          )}
          <Item
            icon={act ? FolderPlus : Plus}
            run={() =>
              act
                ? addCard(p.kind, { after: place, stage: o.stage })
                : addTo(at, { after: place }, (n) => {
                    if (from === "Manuscript") jump(n, "", "", true);
                  })
            }
          >
            {act
              ? "Add " +
                (p.kind === "Sequence"
                  ? sectionWord(o)
                  : p.kind.toLowerCase()) +
                " after"
              : "Add after this…"}
          </Item>
        </>
      )}
      {!act && !single && (
        <>
          <Item
            icon={Copy}
            run={() => {
              void store.hydrate([p.id]).then(() => {
                const full = store.page(p.id) || p;
                addCard(
                  full.kind,
                  { after: place, stage: o.stage },
                  {
                    ...full,
                    id: newId(nameOf(full)),
                    version: 0,
                    title: nameOf(full) + " (copy)",
                    parts: full.parts.map((b) => ({
                      ...b,
                      id: newId(b.kind),
                    })),
                  },
                );
              });
            }}
          >
            Duplicate
          </Item>
          {ordered(o) && (
            <Item
              icon={Repeat2}
              run={() => repeat(place)}
              tip="The same writing, shown twice. Editing one edits both."
            >
              Show again later
            </Item>
          )}
        </>
      )}
      <hr />
      {act && has ? (
        <>
          <Item icon={Trash2} run={() => remove(place, true)}>
            Remove {sectionWord(o)}, keep its pages
          </Item>
          <Item icon={Trash2} bad run={() => remove(place)}>
            Remove {sectionWord(o)} and its pages
          </Item>
        </>
      ) : (
        <Item icon={Trash2} bad k="Delete" run={() => remove(place)}>
          {again ? "Remove from here" : "Remove from story"}
        </Item>
      )}
    </>,
  );
}
function repeat(place: string) {
  const { order } = store.book;
  const o = order.find((x) => x.id === place)!;
  const next = {
    ...placement(o.page, o.parent, newId(o.page)),
    stage: o.stage,
  };
  const before = afterTree(order, place);
  store.edit("Placed a page again", {
    order: insert(order, [next], o.parent, before),
  });
  setUi({ place: next.id });
}
export function Manuscript() {
  const { state, conflicts } = useStudio();
  const { comment, draft, filter, longForm, open, place } = useUi();
  const { book, findings, selection: edition } = state!;
  const { library, order, pages } = book;
  const tones = useTones(library);
  const sheet = useRef<HTMLDivElement>(null);
  const { at, section, inside } = useMemo(
    () => opened(book, open, place),
    [book, open, place],
  );
  const shown = useMemo(
    () =>
      findings.filter(
        (f) =>
          inside.some((o) =>
            f.placement ? o.id === f.placement : o.page === f.page,
          ) &&
          (live(f) || f.id === comment || (filter === "done" && !live(f))),
      ),
    [findings, inside, comment, filter],
  );
  const chosen = findings.find((f) => f.id === comment);
  const titled = (o: Place) => pages.find((x) => x.id === o.page);
  const called = (o: Place) => {
    const p = titled(o);
    return p && nameOf(p, book);
  };
  const acts = order.filter((o) => isFolder(book, titled(o)));
  const peers = section
    ? acts
    : at && !ordered(at)
      ? order.filter((o) => o.mode === at.mode && o.parent === at.parent)
      : scenes(book).map((x) => x.place);
  const n = peers.findIndex((o) => o.id === at?.id);
  const [before, after] = [peers[n - 1], peers[n + 1]];
  const above: Place[] = [];
  for (let o = at; o?.parent;) {
    o = order.find((x) => x.id === o!.parent)!;
    above.unshift(o);
  }
  const act = section ? titled(at!) : undefined;
  const activeIds = [
    ...(act ? [act.id] : []),
    ...inside.filter((o) => !isFolder(book, titled(o))).map((o) => o.page),
  ];
  useHydrate(activeIds);
  useEffect(() => {
    const near = [before?.page, after?.page].filter(Boolean) as string[];
    if (near.length) store.prefetch(near);
  }, [before?.page, after?.page]);
  const show = (o: Place) => {
    const p = titled(o);
    if (!p) return null;
    if (isFolder(book, p)) {
      const all = children(order, o.id).filter(
        (x) => !isFolder(book, titled(x)),
      ).length;
      return (
        <button className="sub" key={o.id} onClick={() => jump(o.id)}>
          <Icon kind={p.kind} />
          <span>{p.title}</span>
          <small>{all + (all === 1 ? " page" : " pages")}</small>
          <ChevronRight aria-hidden />
        </button>
      );
    }
    const mine = shown.filter(
      (f) => f.page === p.id && (!f.placement || f.placement === o.id),
    );
    return (
      <Scene
        key={o.id}
        called={nameOf(p, book)}
        short={shortName(p, book)}
        fixed={locked(book, p)}
        longForm={longForm}
        place={o}
        {...{ p, book, library, tones, conflicts }}
        findings={mine}
        comment={chosen?.page === p.id ? chosen : undefined}
        part={draft?.place === o.id ? draft.part || "" : ""}
        readOnly={!!edition.frozen}
      />
    );
  };
  return (
    <div
      className="ms"
      onClick={(e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>(
          "[data-place]",
        );
        if (el) {
          const part = (e.target as HTMLElement).closest<HTMLElement>(
            "[data-part]",
          )?.dataset.part;
          const hit =
            part &&
            shown.find(
              (f) => f.part === part && f.placement === el.dataset.place,
            );
          setUi({
            place: el.dataset.place!,
            ...(hit ? { comment: hit.id } : comment ? { comment: "" } : {}),
          });
        }
      }}
    >
      <div className="page" ref={sheet}>
        {at && (
          <nav className="crumbs" aria-label="Where this is">
            {above.map((o) => (
              <Fragment key={o.id}>
                <button onClick={() => jump(o.id)}>{called(o)}</button>
                <ChevronRight aria-hidden />
              </Fragment>
            ))}
            <span>{titled(at) && shortName(titled(at)!, book)}</span>
            <Glyph
              icon={ChevronLeft}
              tip={before ? "Previous: " + called(before) : "Previous"}
              disabled={!before}
              run={() => jump(before.id)}
            />
            <Glyph
              icon={ChevronRight}
              tip={after ? "Next: " + called(after) : "Next"}
              disabled={!after}
              run={() => jump(after.id)}
            />
          </nav>
        )}
        {act && (
          <div className="sc act" id={"scene-" + at.id} data-page={act.id}>
            <h1>
              <Plain
                single
                value={act.title}
                label={at.parent ? "Section title" : "Act title"}
                owner={"title-" + at.id}
                readOnly={!!edition.frozen}
                change={(title) =>
                  store.patch(
                    act.id,
                    (x) => ({ ...x, title }),
                    "Renamed " + act.title,
                    act.id + "t",
                  )
                }
              />
            </h1>
            {!edition.frozen && (
              <Glyph
                icon={Ellipsis}
                tip={at.parent ? "Section actions" : "Act actions"}
                run={(el) => cardMenu(el, at.id, false, "Manuscript")}
              />
            )}
          </div>
        )}
        {act && fieldsOf(act.kind).length > 0 && (
          <PageDetails p={act} place={at} readOnly={!!edition.frozen} />
        )}
        {act && typeOf(book, at.id)
          ? typeOf(book, at.id)!.stages.map((stage) =>
              filled(book, at.id, stage.id).length ? (
                inside.filter((o) => o.stage === stage.id).map(show)
              ) : edition.frozen ? null : (
                <GapButton
                  key={stage.id}
                  gap={{ folder: at, stage }}
                  className="sub gap"
                  then={(n) => jump(n, "", "", true)}
                />
              ),
            )
          : inside.map(show)}
        {!edition.frozen && (!section || roomy(book, at!.id)) && (
          <div className="end">
            <button
              className="quiet"
              onClick={(e) =>
                addTo(
                  e.currentTarget,
                  section ? { parent: at!.id } : { after: at?.id },
                  (n) => jump(n, "", "", true),
                )
              }
            >
              <Plus aria-hidden />
              {!at
                ? "First page"
                : section
                  ? "Add page here"
                  : at.mode === "unordered"
                    ? "Add another discovery"
                    : at.mode === "unplaced"
                      ? "Add another unplaced page"
                      : "Add page after this"}
            </button>
          </div>
        )}
        {(before || after) && (
          <nav className="turn" aria-label="Previous and next">
            {before && (
              <button onClick={() => jump(before.id)}>
                <ChevronLeft aria-hidden />
                <span>{called(before)}</span>
              </button>
            )}
            {after && (
              <button className="on" onClick={() => jump(after.id)}>
                <span>{called(after)}</span>
                <ChevronRight aria-hidden />
              </button>
            )}
          </nav>
        )}
      </div>
      <Margin findings={shown} sheet={sheet} />
    </div>
  );
}
