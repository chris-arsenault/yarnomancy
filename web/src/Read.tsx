import { useEffect, useRef, useState } from "react";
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
  active,
  path,
  projected,
  screens,
  type Block,
  type Book,
  type Page,
} from "./model";
import { store, useStudio } from "./store";
import { Art, Glyph, Item, pop, popped, shut } from "./ui";
import { Formatted } from "./Text";
import { go, getUi, outcomes, setUi, toneMap, useUi } from "./studio";
import { rows, tall, wide } from "./Comic";
import { round } from "./Comments";
import { runs } from "./Manuscript";

type Screen = {
  id: string;
  parts: Block[];
  page: string;
  place?: string;
  part?: string;
  // A mission stops here until someone says how it went.
  ends: boolean;
};
const written = (b: Block) =>
  b.body.trim() || b.caption.trim() || b.art || b.balloons.length;
const seen = (b: Block) =>
  b.kind === "panel" || b.kind === "image"
    ? b.art || b.caption.trim() || b.balloons.length
    : b.body.trim();
function follow(book: Book, plan: Page | undefined, route: string[]): Screen[] {
  const ends = (p: Page) =>
    p.parts.some((b) => /(^|\s)result=/.test(b.guard) && written(b));
  if (plan)
    return screens(plan)
      .filter((g) => !g.screen || active(g.screen.guard, route))
      .map((g) => ({
        id: g.screen?.id || plan.id,
        page: plan.id,
        part: g.screen?.id,
        parts: projected(book, { ...plan, parts: g.parts }, route).filter(seen),
        ends: g.parts.some((b) => {
          const o = book.order.find((x) => x.id === b.destination);
          const p = book.pages.find((x) => x.id === o?.page);
          return !!p && ends(p);
        }),
      }))
      .filter((s) => s.parts.length || s.ends);
  return path(book.order, route).flatMap((o) => {
    const p = book.pages.find((x) => x.id === o.page);
    if (!p || p.kind === "Sequence") return [];
    return screens(p)
      .filter((g) => !g.screen || active(g.screen.guard, route))
      .map((g, i) => ({
        id: o.id + i,
        page: p.id,
        place: o.id,
        parts: projected(book, { ...p, parts: g.parts }, route).filter(seen),
        ends: ends({ ...p, parts: g.parts }),
      }))
      .filter((s) => s.parts.length || s.ends);
  });
}
export function Material({
  parts,
  library,
}: {
  parts: Block[];
  library: Page[];
}) {
  const tones = toneMap(library);
  const who = (id: string) => library.find((p) => p.id === id)?.title;
  return (
    <>
      {runs(parts, (b) => b.kind === "panel").map((g) =>
        g[0].kind === "panel" ? (
          <div className="cx" key={g[0].id}>
            {rows(g).map((row) => (
              <div
                className="row"
                style={{ height: tall(row) }}
                key={row[0].id}
              >
                {row.map((b) => (
                  <div className="cell" style={{ flex: wide(b) }} key={b.id}>
                    <div className="pn">
                      {b.art && <Art asset={b.art} crop={b.crop} />}
                      {b.caption && <div className="cap">{b.caption}</div>}
                      {b.balloons.map((l, i) => (
                        <div
                          key={i}
                          className="bl"
                          style={{
                            left: l.x + "%",
                            top: l.y + "%",
                            transform: `translate(-${l.x}%,-${l.y}%)`,
                            borderColor: tones[l.speaker],
                          }}
                        >
                          {l.body}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
          g.map((b) =>
            b.kind === "option" ? null : b.kind === "image" ? (
              <figure key={b.id}>
                {b.art && (
                  <div className="shot">
                    <Art asset={b.art} crop={b.crop} fit="contain" />
                  </div>
                )}
                {b.caption && <figcaption>{b.caption}</figcaption>}
              </figure>
            ) : (
              <div className={"say-" + b.kind} key={b.id}>
                {b.speaker && <b>{who(b.speaker)}</b>}
                {b.direction && b.kind === "line" && <i>({b.direction})</i>}
                <Formatted text={b.body} />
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
  const [route, setRoute] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const list = follow(book, plan, route);
  const i = Math.min(at, Math.max(0, list.length - 1));
  const now = list[i];
  const options = now?.parts.filter((b) => b.kind === "option") || [];
  const keyOf = (t: string) => t.split("=")[0];
  const open =
    (options.length > 0 && !options.some((b) => route.includes(b.cue))) ||
    (now?.ends && !route.some((t) => keyOf(t) === "result"));
  const pick = (cue: string) =>
    setRoute([...route.filter((t) => keyOf(t) !== keyOf(cue)), cue]);
  const step = (d: number) => {
    if (d > 0 && (open || i >= list.length - 1)) return;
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
  const cards = list
    .slice(0, i + 1)
    .flatMap((s) =>
      s.place
        ? [book.order.find((o) => o.id === s.place)?.page]
        : book.pages
            .find((p) => p.id === s.page)!
            .parts.slice(
              book.pages
                .find((p) => p.id === s.page)!
                .parts.findIndex((b) => b.id === s.part) + 1,
            )
            .slice(0, s.parts.length)
            .map((b) => book.order.find((o) => o.id === b.destination)?.page),
    )
    .map((id) => book.pages.find((p) => p.id === id))
    .filter((p): p is Page => !!p?.subject);
  const journal = (el: Element) =>
    pop(
      el,
      "Journal",
      <div className="card journal">
        {!cards.length && <p>Nothing learned yet.</p>}
        {[...new Set(cards.map((c) => c.subject!))].map((id) => (
          <section key={id}>
            <h4>{book.library.find((p) => p.id === id)?.title}</h4>
            {[...new Set(cards.filter((c) => c.subject === id))].map((c) => (
              <Material
                key={c.id}
                parts={projected(book, c, route)}
                library={book.library}
              />
            ))}
          </section>
        ))}
      </div>,
    );
  const known = [...outcomes(book)];
  return (
    <div className="rd">
      <div className="rs" ref={top} tabIndex={-1} aria-live="polite">
        {now ? (
          <Material parts={now.parts} library={book.library} />
        ) : (
          <p>There is nothing to read yet. Write a scene first.</p>
        )}
        {options.length > 0 && (
          <div className="ch">
            {options.map((b) => (
              <button
                key={b.id}
                aria-pressed={route.includes(b.cue)}
                onClick={() => pick(b.cue)}
              >
                {b.body}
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
          {list.map((s, n) => (
            <button
              key={s.id}
              className={n < i ? "seen" : ""}
              aria-current={n === i}
              aria-label={"Screen " + (n + 1)}
              data-tip={n <= i ? "Screen " + (n + 1) : "Not reached yet"}
              onClick={() => n <= i && setAt(n)}
            />
          ))}
        </div>
        <Glyph
          icon={ArrowRight}
          tip={open ? "Choose first" : "Next"}
          disabled={open || i >= list.length - 1}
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
            pop(
              el,
              "Comment",
              <Remark page={now.page} place={now.place} part={now.part} />,
            )
          }
        />
      </div>
    </div>
  );
}
function Route({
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
