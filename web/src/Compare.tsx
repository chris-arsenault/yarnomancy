import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { emphasis } from "./Text";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  GitBranch,
  GitBranchPlus,
  History,
  Lock,
  RotateCcw,
  X,
} from "lucide-react";
import { type Block, type Page, type Revision, type State } from "./model";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { same } from "./merge";
import { historyQuery, revisionQuery } from "./query";
import { store, useCatalog, useStudio } from "./store";
import { Art, Ask, cardName, Glyph, Icon, Item, pop } from "./ui";
import { getUi, go, toneMap, useUi } from "./studio";
import { kinds } from "./Passage";

type Bit = { t: string; op: -1 | 0 | 1 };
export function diff(a: string, b: string): Bit[] {
  const x = a.match(/\s+|[^\s]+/g) || [],
    y = b.match(/\s+|[^\s]+/g) || [];
  if (x.length * y.length > 4e6)
    return [
      { t: a, op: -1 },
      { t: b, op: 1 },
    ];
  const w = y.length + 1;
  const t = new Uint16Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      t[i * w + j] =
        x[i] === y[j]
          ? t[(i + 1) * w + j + 1] + 1
          : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out: Bit[] = [];
  const add = (s: string, op: Bit["op"]) => {
    const l = out.at(-1);
    if (l?.op === op) l.t += s;
    else out.push({ t: s, op });
  };
  let i = 0,
    j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      add(x[i++], 0);
      j++;
    } else if (
      i < x.length &&
      (j === y.length || t[(i + 1) * w + j] >= t[i * w + j + 1])
    )
      add(x[i++], -1);
    else add(y[j++], 1);
  }
  return out;
}
function Words({ was, now }: { was?: string; now?: string }) {
  return diff(was || "", now || "").map((b, i) =>
    b.op === 0 ? (
      <Fragment key={i}>{emphasis(b.t)}</Fragment>
    ) : b.op > 0 ? (
      <ins key={i}>{emphasis(b.t)}</ins>
    ) : (
      <del key={i}>{emphasis(b.t)}</del>
    ),
  );
}
const moment = (when: string) =>
  new Date(when).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
// Saves close together by one person are one sitting.
type Sitting = {
  id: number;
  author: string;
  when: string;
  about: string[];
  agent: boolean;
};
function sittings(list: Revision[]): Sitting[] {
  const out: Sitting[] = [];
  let last = 0;
  for (const r of [...list].reverse()) {
    const author = r.author.split(" · ")[0];
    const at = +new Date(r.created);
    const now = out.at(-1);
    if (now && now.author === author && at - last < 30 * 60e3) {
      now.id = r.id;
      now.when = r.created;
      if (!now.about.includes(r.summary)) now.about.push(r.summary);
    } else
      out.push({
        id: r.id,
        author,
        when: r.created,
        about: [r.summary],
        agent: /^agent|claude|codex|gpt/i.test(author),
      });
    last = at;
  }
  return out;
}
const text = (b?: Block) =>
  b
    ? [b.body, b.caption, ...b.balloons.map((l) => l.body)]
        .filter(Boolean)
        .join("\n")
    : "";
const core = (p?: Page) => p && { ...p, version: 0 };
const none: Revision[] = [];
export function Compare() {
  const { state } = useStudio();
  const u = useUi();
  const { edition, book } = state!;
  const [pick, setPick] = useState(u.since);
  const [other, setOther] = useState("");
  const cat = useCatalog()!;
  const versions = cat.editions.filter(
    (x) => x.product === edition.product && x.id !== edition.id,
  );
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void store.flush(), []);
  const past = useQuery({
    ...historyQuery(edition.id, edition.head),
    placeholderData: keepPreviousData,
  });
  const history = past.data || none;
  const groups = useMemo(() => sittings(history), [history]);
  // A comment points at an exact revision, which can sit inside a sitting.
  const stops = useMemo(() => {
    const list = groups.slice(0, -1);
    // The first save is the version as it began, before anyone changed it.
    const first = history.at(-1);
    if (first && groups[0].id !== first.id)
      list.push({
        id: first.id,
        author: first.author.split(" · ")[0],
        when: first.created,
        about: ["When this version began"],
        agent: false,
      });
    if (u.since && !groups.some((g) => g.id === u.since)) {
      const r = history.find((x) => x.id === u.since);
      if (r)
        list.push({
          id: r.id,
          author: r.author.split(" · ")[0],
          when: r.created,
          about: ["When the comment was made"],
          agent: false,
        });
    }
    return list.sort((a, b) => a.id - b.id);
  }, [groups, history, u.since]);
  const at = pick || stops.at(-1)?.id || 0;
  const shown = stops.find((s) => s.id === at);
  const then = useQuery({
    ...revisionQuery(other || edition.id, other ? 0 : at),
    enabled: !!(at || other),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  const old = then.data;
  const error = past.error || then.error;
  useEffect(() => {
    if (error) store.fail(error);
  }, [error]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) =>
      e.key === "Escape" && !document.querySelector(".pop") && go(getUi().back);
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, []);
  const library = [...book.library, ...(old?.book.library || [])];
  const tones = toneMap(book.library);
  const who = (id: string) => library.find((p) => p.id === id)?.title || "";
  const order = old
    ? [
        ...book.order,
        ...old.book.order.filter((o) => !book.order.some((x) => x.id === o.id)),
      ]
    : [];
  const rows = order.flatMap((o) => {
    const now = book.pages.find(
      (p) => p.id === o.page && book.order.some((x) => x.id === o.id),
    );
    const was = old!.book.pages.find((p) => p.id === o.page);
    if (same(core(was), core(now))) return [];
    return [{ o, was, now }];
  });
  const plans = (old ? [...book.pages, ...old.book.pages] : [])
    .filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i)
    .filter((p) => !order.some((o) => o.page === p.id))
    .concat(
      old
        ? library.filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i)
        : [],
    )
    .flatMap((p) => {
      const find = (s: State) =>
        [...s.book.pages, ...s.book.library].find((x) => x.id === p.id);
      const there = (x?: Page) => (x?.removed ? undefined : x);
      const was = there(find(old!)),
        now = there(find(state!));
      return same(core(was), core(now)) ? [] : [{ was, now }];
    });
  const moved =
    old &&
    !same(
      old.book.order
        .filter((o) => book.order.some((x) => x.id === o.id))
        .map((o) => o.id),
      book.order
        .filter((o) => old.book.order.some((x) => x.id === o.id))
        .map((o) => o.id),
    );
  const step = (d: number) => {
    const main = document.querySelector("main")!;
    const y = main.getBoundingClientRect().top;
    const all = [...box.current!.querySelectorAll<HTMLElement>(".chg")];
    const next =
      d > 0
        ? all.find((e) => e.getBoundingClientRect().top - y > 80)
        : all.reverse().find((e) => e.getBoundingClientRect().top - y < 40);
    if (next) main.scrollBy(0, next.getBoundingClientRect().top - y - 60);
  };
  const restore = (was?: Page, now?: Page) => {
    if (was && now)
      store.patch(
        now.id,
        () => ({ ...was, version: now.version }),
        "Brought back the earlier " + was.title,
      );
  };
  return (
    <div className="ms cmp">
      <div className="page" ref={box}>
        {!at && !other && history.length > 0 && (
          <p className="same">
            Nothing has been changed in this version yet.
            {versions.length > 0 && " Choose another version to compare with."}
          </p>
        )}
        {old && !rows.length && !plans.length && !moved && (
          <p className="same">
            {other
              ? "These two versions are the same."
              : "Nothing has changed since then."}
          </p>
        )}
        {moved && <p className="same">The scenes were in a different order.</p>}
        {rows.map(({ o, was, now }) => (
          <Changed
            key={o.id}
            {...{ was, now, who, tones }}
            restore={edition.frozen ? undefined : () => restore(was, now)}
          />
        ))}
        {plans.length > 0 && <div className="act">Cast, lore and threads</div>}
        {plans.map(({ was, now }) => (
          <Changed
            key={(now || was)!.id}
            {...{ was, now, who, tones }}
            restore={edition.frozen ? undefined : () => restore(was, now)}
          />
        ))}
      </div>
      <div className="vb">
        <Glyph icon={X} tip="Close comparison  Esc" run={() => go(u.back)} />
        {stops.length || versions.length ? (
          <button
            className="quiet lead"
            onClick={(ev) =>
              pop(
                ev.currentTarget,
                "Compare with",
                <>
                  <h4>Compare with</h4>
                  <div className="list">
                    {[...stops].reverse().map((s) => (
                      <Item
                        key={s.id}
                        icon={History}
                        on={!other && s.id === at}
                        run={() => {
                          setOther("");
                          setPick(s.id);
                        }}
                      >
                        {s.about[0] === "When this version began"
                          ? s.about[0]
                          : s.author + ": " + s.about.slice(0, 2).join("; ")}
                        <small>{moment(s.when)}</small>
                      </Item>
                    ))}
                    {versions.map((x) => (
                      <Item
                        key={x.id}
                        icon={x.frozen ? Lock : GitBranch}
                        on={x.id === other}
                        run={() => setOther(x.id)}
                      >
                        {x.name}
                        <small>{x.frozen ? "Frozen version" : "Version"}</small>
                      </Item>
                    ))}
                  </div>
                </>,
              )
            }
          >
            Compared with{" "}
            <b>
              {versions.find((x) => x.id === other)?.name ||
                (shown?.about[0] === "When this version began"
                  ? "when this version began"
                  : shown
                    ? moment(shown.when)
                    : "…")}
            </b>
            <ChevronDown aria-hidden />
          </button>
        ) : (
          <span className="lead" />
        )}
        <div className="tk">
          {stops.map((s) => (
            <button
              key={s.id}
              className={s.agent ? "ag" : ""}
              aria-pressed={!other && s.id === at}
              data-tip={
                s.author +
                ", " +
                moment(s.when) +
                ": " +
                s.about.slice(0, 3).join("; ")
              }
              aria-label={s.author + ", " + new Date(s.when).toLocaleString()}
              onClick={() => {
                setOther("");
                setPick(s.id);
              }}
            />
          ))}
        </div>
        <span>Now</span>
        <Glyph icon={ArrowUp} tip="Previous change" run={() => step(-1)} />
        <Glyph icon={ArrowDown} tip="Next change" run={() => step(1)} />
        <Glyph
          icon={GitBranchPlus}
          tip="Start a version from this point"
          disabled={!at || !!other}
          run={(el) =>
            pop(
              el,
              "Start a version from here",
              <Ask
                label="Version name"
                go="Start"
                done={(name) =>
                  void store
                    .call<{ edition: string }>("branch_edition", { name, at })
                    .then(
                      (x) => store.open(x.edition),
                      () => {},
                    )
                }
              />,
            )
          }
        />
      </div>
    </div>
  );
}
function Changed({
  was,
  now,
  who,
  tones,
  restore,
}: {
  was?: Page;
  now?: Page;
  who: (id: string) => string;
  tones: Record<string, string>;
  restore?: () => void;
}) {
  const p = (now || was)!;
  const ids = (now?.parts || []).map((b) => b.id);
  const parts = [...(now?.parts || [])];
  // Put deleted passages back where they used to be.
  was?.parts.forEach((b, i) => {
    if (ids.includes(b.id)) return;
    const prior = was.parts
      .slice(0, i)
      .reverse()
      .find((x) => parts.some((y) => y.id === x.id));
    parts.splice(
      prior ? parts.findIndex((y) => y.id === prior.id) + 1 : 0,
      0,
      b,
    );
  });
  const field = (label: string, a = "", b = "") =>
    a !== b && (
      <div className="p chg">
        <span className="who tag">{label}</span>
        <div className="body">
          <Words was={a} now={b} />
        </div>
      </div>
    );
  return (
    <section className="scene">
      <div className="sc">
        <Icon kind={p.kind} />
        <h2>
          <Words was={was?.title} now={now?.title} />
        </h2>
        <small>
          {!was
            ? "New " + cardName(p.kind).toLowerCase()
            : !now
              ? "Removed"
              : was.kind !== now.kind
                ? "Was " + cardName(was.kind).toLowerCase()
                : ""}
        </small>
        {was && now && restore && (
          <Glyph
            icon={RotateCcw}
            tip="Bring back the earlier version"
            run={(el) =>
              pop(
                el,
                "Bring back",
                <Item icon={RotateCcw} run={restore}>
                  Bring back all of {was.title}
                </Item>,
              )
            }
          />
        )}
      </div>
      {field("Synopsis", was?.synopsis, now?.synopsis)}
      {field("Role", was?.profile?.role, now?.profile?.role)}
      {field("Voice", was?.profile?.voice, now?.profile?.voice)}
      {field("Notes", was?.notes, now?.notes)}
      {parts.map((b) => {
        const a = was?.parts.find((x) => x.id === b.id),
          c = now?.parts.find((x) => x.id === b.id);
        const swap = a && c && a.speaker !== c.speaker;
        const art = a && c && a.art !== c.art;
        const other =
          a && c && !same(a, c) && text(a) === text(c) && !swap && !art;
        return (
          <div
            className={"p " + b.kind + (same(a, c) ? "" : " chg")}
            key={b.id}
          >
            <span className="who" style={{ color: tones[b.speaker] }}>
              {b.speaker ? (
                swap ? (
                  <>
                    <del>{who(a.speaker)}</del> <ins>{who(c.speaker)}</ins>
                  </>
                ) : (
                  who(b.speaker)
                )
              ) : ["action", "heading", "paragraph"].includes(b.kind) ? (
                ""
              ) : (
                kinds[b.kind]?.[0]
              )}
            </span>
            <div className="body">
              <Words was={text(a)} now={text(c)} />
              {(art || ((a || c)?.art && !(a && c))) && (
                <div className="pair">
                  {[a, c].map(
                    (x, i) =>
                      x?.art && (
                        <div key={i} className="shot">
                          <Art asset={x.art} crop={x.crop} fit="contain" />
                        </div>
                      ),
                  )}
                </div>
              )}
              {other && (
                <small className="by">
                  Layout, links or conditions changed
                </small>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
