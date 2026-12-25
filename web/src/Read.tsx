import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  GitBranch,
  MessageSquare,
  NotebookText,
  X,
} from "lucide-react";
import {
  api,
  type Discovery,
  type Page,
  type Passage,
  type TocEntry,
} from "./model";
import { client, readingQuery } from "./query";
import { store, useHydrate, useStudio } from "./store";
import { Art, Recording, Glyph, Item, pop, popped, shut } from "./ui";
import { Formatted } from "./Text";
import { go, getUi, outcomes, setUi, toneMap, useUi } from "./studio";
import { rows, tall, wide } from "./Comic";
import { round } from "./Comments";
import { runs } from "./Manuscript";

export function Material({
  parts,
  library,
}: {
  parts: Passage[];
  library: Page[];
}) {
  const tones = toneMap(library);
  const tone = (name: string) =>
    tones[library.find((p) => p.title === name)?.id || ""];
  return (
    <>
      {runs(parts, (b) => b.kind === "panel").map((g, n) =>
        g[0].kind === "panel" ? (
          <div className="cx" key={n}>
            {rows(g).map((row, r) => (
              <div className="row" style={{ height: tall(row) }} key={r}>
                {row.map((b, c) => (
                  <div className="cell" style={{ flex: wide(b) }} key={c}>
                    <div className="pn">
                      {b.art && <Art asset={b.art} crop={b.crop} />}
                      {b.text && <div className="cap">{b.text}</div>}
                      {b.balloons.map((l, i) => (
                        <div
                          key={i}
                          className="bl"
                          style={{
                            left: l.x + "%",
                            top: l.y + "%",
                            transform: `translate(-${l.x}%,-${l.y}%)`,
                            borderColor: tone(l.speaker),
                          }}
                        >
                          {l.text}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
          g.map((b, k) =>
            b.kind === "audio" ? (
              <Recording key={k} asset={b.audio!} />
            ) : b.kind === "field" ? (
              <div className="say-field" key={k}>
                <b>{b.label}</b> {b.text}
              </div>
            ) : b.kind === "option" || b.kind === "optional" ? null : b.kind ===
              "image" ? (
              <figure
                key={k}
                className={b.treatment ? "img-" + b.treatment : undefined}
              >
                {b.art && (
                  <div className="shot">
                    <Art
                      asset={b.art}
                      crop={b.crop}
                      alt={b.alt}
                      fit="contain"
                    />
                  </div>
                )}
                {b.text && <figcaption>{b.text}</figcaption>}
              </figure>
            ) : b.kind === "annotation" ? (
              b.display === "popout" ? (
                <details className="say-annotation popout" key={k}>
                  <summary>
                    {b.category && <b>{b.category}</b>}
                    {b.anchor ? `“${b.anchor}”` : "Note"}
                  </summary>
                  <Formatted text={b.text} />
                </details>
              ) : (
                <aside
                  className={
                    "say-annotation" + (b.display ? " " + b.display : "")
                  }
                  key={k}
                >
                  {(b.category || b.anchor) && (
                    <div className="ann-head">
                      {b.category && <b>{b.category}</b>}
                      {b.anchor && <em>“{b.anchor}”</em>}
                    </div>
                  )}
                  <Formatted text={b.text} />
                </aside>
              )
            ) : (
              <div className={"say-" + b.kind} key={k}>
                {b.speaker && <b>{b.speaker}</b>}
                {b.direction && <i>({b.direction})</i>}
                <Formatted text={b.text} />
              </div>
            ),
          )
        ),
      )}
    </>
  );
}
export function Read() {
  const { state } = useStudio();
  const u = useUi();
  const { book } = state!;
  const plans = book.pages.filter((p) => p.kind === "Experience");
  const plan = plans.find((p) => p.id === u.read);
  useHydrate(plan ? [plan.id] : []);
  const [route, setRoute] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const edition = state!.key;
  const head = "head" in state!.selection ? state!.selection.head : 0;
  const reading = useQuery(
    readingQuery(edition, head, plan?.id || "", route, at, store.flush),
  );
  const toc = reading.data?.toc || [];
  const total = reading.data?.total ?? toc.length;
  const i = Math.min(at, Math.max(0, total - 1));
  const now = reading.data?.screens[0];
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    if (reading.data?.next !== undefined) {
      void client.prefetchQuery(
        readingQuery(
          edition,
          head,
          plan?.id || "",
          route,
          reading.data.next,
          async () => {},
        ),
      );
    }
  }, [edition, head, plan?.id, route, reading.data?.next]);
  const current = plan?.parts.find((b) => b.id === now?.screen)?.game?.level;
  const completed = [
    ...new Set(
      toc.slice(0, i).flatMap((s) => {
        const key = plan?.parts.find((b) => b.id === s.screen)?.game?.level;
        return key && key !== current ? [key] : [];
      }),
    ),
  ];
  const finds = useQuery({
    queryKey: ["discoveries", edition, head, route, completed],
    enabled: book.order.some((o) => o.mode === "unordered"),
    queryFn: async () => {
      await store.flush();
      return api<Discovery[]>("read_discoveries", {
        edition,
        route,
        completed,
        banter: true,
      });
    },
    staleTime: 0,
  });
  const levels = (
    screens: Pick<TocEntry, "placement" | "sources" | "screen">[],
  ) => {
    const parents = new Set(
      screens.flatMap((s) => (s.placement ? [s.placement] : (s.sources ?? []))),
    );
    for (const screen of screens) {
      const level = plan?.parts.find((p) => p.id === screen.screen)?.game
        ?.level;
      const place =
        level &&
        book.order.find((o) => o.game?.key === level || o.id === level);
      if (place) parents.add(place.id);
    }
    for (const id of parents) {
      const at = book.order.find((o) => o.id === id);
      if (at?.parent) parents.add(at.parent);
    }
    parents.add("");
    return parents;
  };
  const here = levels(now ? [now] : []);
  const reached = levels(toc.slice(0, i + 1));
  const available = reading.isPlaceholderData ? [] : (finds.data ?? []);
  const recovered = available.filter(
    (d) =>
      !d.game?.banter &&
      found.includes(d.placement) &&
      reached.has(d.parent || ""),
  );
  const goals = now?.passages.filter((b) => b.kind === "optional") || [];
  const options = now?.passages.filter((b) => b.kind === "option") || [];
  const keyOf = (t: string) => t.split("=")[0];
  const open =
    reading.isPlaceholderData ||
    (options.length > 0 && !options.some((b) => route.includes(b.sets!))) ||
    (now?.ends && !route.some((t) => keyOf(t) === "result"));
  const pick = (cue: string) =>
    setRoute([...route.filter((t) => keyOf(t) !== keyOf(cue)), cue]);
  const step = (d: number) => {
    if (d > 0 && (open || i >= total - 1)) return;
    setAt(Math.max(0, i + d));
  };
  useEffect(() => {
    document.querySelector("main")?.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
  }, [i, u.read]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (popped() || (e.target as HTMLElement).matches("textarea,input"))
        return;
      if (e.key === "Escape") go(getUi().back);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });
  const stopPlacement =
    now?.placement ||
    toc
      .slice(0, i + 1)
      .flatMap((s) => (s.placement ? [s.placement] : (s.sources ?? [])))
      .at(-1) ||
    "";
  const journal = (el: Element) =>
    pop(
      el,
      "Journal",
      <JournalView
        edition={edition}
        placement={stopPlacement}
        route={route}
        recovered={recovered}
        library={book.library}
      />,
    );
  const known = [...outcomes(book)];
  return (
    <div className="rd">
      <div className="rs" ref={top} tabIndex={-1} aria-live="polite">
        {now ? (
          <Material parts={now.passages} library={book.library} />
        ) : (
          !reading.isPending && (
            <p>
              {reading.error?.message ||
                "There is nothing to read yet. Write a page first."}
            </p>
          )
        )}
        {finds.error && <p role="alert">{finds.error.message}</p>}
        {available
          .filter((d) => here.has(d.parent || ""))
          .map((d) => (
            <details
              className="find"
              key={d.placement}
              onToggle={(e) => {
                if (e.currentTarget.open)
                  setFound((ids) =>
                    ids.includes(d.placement) ? ids : [...ids, d.placement],
                  );
              }}
            >
              <summary>
                {d.game?.banter
                  ? "Banter"
                  : found.includes(d.placement)
                    ? "Revisit"
                    : "Discover"}{" "}
                {d.game?.title || d.kind}
              </summary>
              {found.includes(d.placement) && (
                <Material parts={d.passages} library={book.library} />
              )}
            </details>
          ))}
        {goals.length > 0 && (
          <div className="ch" role="group" aria-label="Optional goals">
            {goals.map((b) => (
              <button
                key={b.sets}
                aria-pressed={route.includes(b.sets!)}
                onClick={() =>
                  route.includes(b.sets!)
                    ? setRoute(route.filter((t) => t !== b.sets))
                    : pick(b.sets!)
                }
              >
                Also: {b.text}
                {b.caption && <small>{b.caption}</small>}
              </button>
            ))}
          </div>
        )}
        {options.length > 0 && (
          <div className="ch">
            {options.map((b, n) => (
              <button
                key={n}
                aria-pressed={route.includes(b.sets!)}
                onClick={() => pick(b.sets!)}
              >
                {b.text}
                {b.caption && <small>{b.caption}</small>}
              </button>
            ))}
          </div>
        )}
        {now?.ends && (
          <div className="ch two">
            {[
              ["result=success", "Play as if it succeeds"],
              ["result=failure", "Play as if it fails"],
            ].map(([cue, text]) => (
              <button
                key={cue}
                aria-pressed={route.includes(cue)}
                onClick={() => pick(cue)}
              >
                {text}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="rb">
        <Glyph icon={X} tip="Stop reading  Esc" run={() => go(u.back)} />
        {plans.length > 0 && (
          <button
            className="which"
            onClick={(e) =>
              pop(
                e.currentTarget,
                "What to read",
                <>
                  <Item
                    on={!plan}
                    run={() => (setUi({ read: "" }), setAt(0), setRoute([]))}
                  >
                    Story order
                  </Item>
                  {plans.map((p) => (
                    <Item
                      key={p.id}
                      on={p === plan}
                      run={() => (
                        setUi({ read: p.id }),
                        setAt(0),
                        setRoute([])
                      )}
                    >
                      {p.title}
                    </Item>
                  ))}
                </>,
              )
            }
          >
            {plan?.title || "Story order"}
            <ChevronDown aria-hidden />
          </button>
        )}
        <Glyph icon={ArrowLeft} tip="Back" disabled={!i} run={() => step(-1)} />
        <div className="tr">
          {toc.map((s, n) => (
            <button
              key={n}
              className={n < i ? "seen" : ""}
              aria-current={n === i}
              aria-label={"Screen " + (n + 1)}
              data-tip={
                n <= i ? s.title || "Screen " + (n + 1) : "Not reached yet"
              }
              onClick={() => n <= i && setAt(n)}
            />
          ))}
        </div>
        <Glyph
          icon={ArrowRight}
          tip={open && !reading.isPlaceholderData ? "Choose first" : "Next"}
          disabled={open || i >= total - 1}
          run={() => step(1)}
        />
        {known.length > 0 && (
          <Glyph
            icon={GitBranch}
            tip="Which way the story has gone"
            className={route.length ? "has" : ""}
            run={(el) =>
              pop(el, "Route", <Route route={route} set={setRoute} />)
            }
          />
        )}
        <Glyph
          icon={NotebookText}
          tip="Journal: what the audience knows so far"
          run={journal}
        />
        <Glyph
          icon={MessageSquare}
          tip="Comment here"
          disabled={!now}
          run={(el) =>
            now &&
            pop(
              el,
              "Comment",
              <Remark
                page={now.page_id || plan!.id}
                place={now.placement}
                part={now.placement ? undefined : now.screen}
              />,
            )
          }
        />
      </div>
    </div>
  );
}
function JournalView({
  edition,
  placement,
  route,
  recovered,
  library,
}: {
  edition: string;
  placement: string;
  route: string[];
  recovered: Discovery[];
  library: Page[];
}) {
  const { data, isPending } = useQuery({
    queryKey: ["journal", edition, placement, route],
    enabled: !!placement,
    queryFn: () =>
      api<
        { subject?: string; name?: string; kind: string; passages: Passage[] }[]
      >("read_journal", { edition, placement, route }),
    staleTime: 0,
  });
  const learned = new Map<
    string,
    { title: string; passages: Map<string, Passage> }
  >();
  for (const item of data ?? []) {
    if (!item.subject) continue;
    if (!learned.has(item.subject)) {
      learned.set(item.subject, {
        title:
          item.name ||
          library.find((p) => p.id === item.subject)?.title ||
          item.subject,
        passages: new Map(),
      });
    }
    const bucket = learned.get(item.subject)!.passages;
    for (const b of item.passages) bucket.set(JSON.stringify(b), b);
  }
  return (
    <div className="card journal">
      {isPending && placement && <p>Loading…</p>}
      {!isPending && !learned.size && !recovered.length && (
        <p>Nothing learned yet.</p>
      )}
      {recovered.map((d) => (
        <section key={d.placement}>
          <h4>{d.kind}</h4>
          <Material parts={d.passages} library={library} />
        </section>
      ))}
      {[...learned].map(([id, entry]) => (
        <section key={id}>
          <h4>{entry.title}</h4>
          <Material parts={[...entry.passages.values()]} library={library} />
        </section>
      ))}
    </div>
  );
}

export function Route({
  route,
  set,
}: {
  route: string[];
  set: (r: string[]) => void;
}) {
  const [now, setNow] = useState(route);
  const book = useStudio().state!.book;
  return (
    <div className="list">
      {[...outcomes(book)].map(([key, g]) => (
        <section key={key}>
          <h5>{g.title}</h5>
          {[...g.items].map(([t, label]) => (
            <Item
              key={t}
              stay
              icon={GitBranch}
              on={now.includes(t)}
              run={() => {
                const next = [
                  ...now.filter((x) => x.split("=")[0] !== key),
                  ...(now.includes(t) ? [] : [t]),
                ];
                setNow(next);
                set(next);
              }}
            >
              {label}
            </Item>
          ))}
        </section>
      ))}
    </div>
  );
}
function Remark({
  page,
  place,
  part,
}: {
  page: string;
  place?: string;
  part?: string;
}) {
  const [text, setText] = useState("");
  const post = async () => {
    if (!text.trim()) return;
    try {
      await store.discuss("comment_on_story", {
        page_id: page,
        placement: place,
        part_id: part,
        round: round(),
        body: text.trim(),
      });
      store.say("Comment added");
    } catch {
      // The reason is shown in the status bar.
    }
  };
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        void post();
        shut(true);
      }}
    >
      <input
        data-first
        aria-label="Comment"
        placeholder="Comment on this moment"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button className="go" disabled={!text.trim()}>
        Post
      </button>
    </form>
  );
}
