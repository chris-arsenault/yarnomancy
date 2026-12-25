import { Fragment, useEffect, useRef, useState } from "react";
import { emphasis } from "./Text";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  GitBranch,
  Lock,
  RotateCcw,
  X,
} from "lucide-react";
import { type Block, type Page, type State } from "./model";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { same } from "./merge";
import { editionQuery, fetchPages } from "./query";
import { store, useCatalog, useHydrate, useStudio } from "./store";
import { Art, Recording, cardName, Glyph, Icon, Item, pop } from "./ui";
import { getUi, go, tierOf, toneMap, useUi } from "./studio";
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
const text = (b?: Block) =>
  b
    ? [b.body, b.caption, b.alt, ...b.balloons.map((l) => l.body)]
        .filter(Boolean)
        .join("\n")
    : "";
const core = (p?: Page) => {
  if (!p) return undefined;
  const {
    version: _v,
    loaded: _l,
    stats: _s,
    beats_at: _b,
    display: _d,
    author_only: _a,
    ...rest
  } = p;
  void _v;
  void _l;
  void _s;
  void _b;
  void _d;
  void _a;
  return rest;
};

function headerChanged(was?: Page, now?: Page) {
  if (!was || !now) return was !== now;
  if (
    was.version === now.version &&
    was.loaded === false &&
    now.loaded === false
  ) {
    return false;
  }
  if (was.loaded !== false && now.loaded !== false) {
    return !same(core(was), core(now));
  }
  return (
    was.version !== now.version ||
    was.kind !== now.kind ||
    was.title !== now.title ||
    was.synopsis !== now.synopsis ||
    was.cover !== now.cover ||
    was.audio !== now.audio ||
    was.subject !== now.subject ||
    !!was.removed !== !!now.removed ||
    !same(was.purpose, now.purpose) ||
    !same(was.time, now.time) ||
    !same(was.fields, now.fields) ||
    !same(was.links, now.links) ||
    !same(was.profile, now.profile) ||
    !same(was.stats, now.stats)
  );
}

export function Compare() {
  const { state } = useStudio();
  const u = useUi();
  const { selection: edition, book } = state!;
  const cat = useCatalog()!;
  const versions = cat.editions.filter(
    (x) => x.product === edition.product && x.id !== state!.key,
  );
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void store.flush(), []);
  const [other, setOther] = useState(versions[0]?.id || "");
  const { data: old, error } = useQuery({
    ...editionQuery(other),
    enabled: !!other,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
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
  const candidateRows = order.flatMap((o) => {
    const now = book.pages.find(
      (p) => p.id === o.page && book.order.some((x) => x.id === o.id),
    );
    const was = old!.book.pages.find((p) => p.id === o.page);
    return headerChanged(was, now) ? [{ o, was, now }] : [];
  });
  const candidatePlans = (old ? [...book.pages, ...old.book.pages] : [])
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
      return headerChanged(was, now) ? [{ was, now }] : [];
    });
  const [limit, setLimit] = useState(25);
  useEffect(() => setLimit(25), [other]);
  const visibleRows = candidateRows.slice(0, limit);
  const visiblePlans = candidatePlans.slice(
    0,
    Math.max(0, limit - visibleRows.length),
  );
  const needNow = [
    ...visibleRows.flatMap((r) => (r.now ? [r.now.id] : [])),
    ...visiblePlans.flatMap((r) => (r.now ? [r.now.id] : [])),
  ];
  const needWas = [
    ...visibleRows.flatMap((r) =>
      r.was && r.was.loaded === false ? [r.was.id] : [],
    ),
    ...visiblePlans.flatMap((r) =>
      r.was && r.was.loaded === false ? [r.was.id] : [],
    ),
  ];
  const nowReady = useHydrate(needNow);
  const oldHydrated = useQuery({
    queryKey: ["compare-pages", other, needWas.join(",")],
    enabled: !!old && needWas.length > 0,
    queryFn: () => fetchPages(other, !!old!.selection.frozen, needWas),
    staleTime: 0,
  });
  const oldMap = new Map<string, Page>([
    ...(oldHydrated.data?.pages ?? []).map((p): [string, Page] => [p.id, p]),
    ...(oldHydrated.data?.library ?? []).map((p): [string, Page] => [p.id, p]),
  ]);
  const resolveOld = (p?: Page) => (p ? oldMap.get(p.id) || p : undefined);
  const rows = visibleRows.flatMap(({ o, was, now }) => {
    const w = resolveOld(was);
    if (
      w?.loaded !== false &&
      now?.loaded !== false &&
      same(core(w), core(now))
    )
      return [];
    return [{ o, was: w, now }];
  });
  const plans = visiblePlans.flatMap(({ was, now }) => {
    const w = resolveOld(was);
    if (
      w?.loaded !== false &&
      now?.loaded !== false &&
      same(core(w), core(now))
    )
      return [];
    return [{ was: w, now }];
  });
  const loadingDiff =
    !nowReady || (needWas.length > 0 && oldHydrated.isPending);
  const totalCandidates = candidateRows.length + candidatePlans.length;
  const moved =
    old &&
    !same(
      old.book.order
        .filter((o) => book.order.some((x) => x.id === o.id))
        .map((o) => [o.id, o.parent, o.mode ?? "ordered", o.guard]),
      book.order
        .filter((o) => old.book.order.some((x) => x.id === o.id))
        .map((o) => [o.id, o.parent, o.mode ?? "ordered", o.guard]),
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
        {!versions.length && (
          <p className="same">
            Freeze a copy or start a second version to compare your writing.
          </p>
        )}
        {old && !loadingDiff && !rows.length && !plans.length && !moved && (
          <p className="same">These two versions are the same.</p>
        )}
        {loadingDiff && <p className="same">Loading differences…</p>}
        {moved && (
          <p className="same">Page placement, order or conditions changed.</p>
        )}
        {!loadingDiff &&
          rows.map(({ o, was, now }) => (
            <Changed
              key={o.id}
              {...{ was, now, who, tones }}
              restore={edition.frozen ? undefined : () => restore(was, now)}
            />
          ))}
        {!loadingDiff && plans.length > 0 && (
          <div className="act">Cast, lore and threads</div>
        )}
        {!loadingDiff &&
          plans.map(({ was, now }) => (
            <Changed
              key={(now || was)!.id}
              {...{ was, now, who, tones }}
              restore={edition.frozen ? undefined : () => restore(was, now)}
            />
          ))}
        {!loadingDiff && totalCandidates > limit && (
          <p className="same">
            Showing {limit} of {totalCandidates} changed items.{" "}
            <button className="quiet" onClick={() => setLimit((n) => n + 25)}>
              Load more changes
            </button>
          </p>
        )}
      </div>
      <div className="vb">
        <Glyph icon={X} tip="Close comparison  Esc" run={() => go(u.back)} />
        {versions.length ? (
          <button
            className="quiet lead"
            onClick={(ev) =>
              pop(
                ev.currentTarget,
                "Compare with",
                <>
                  <h4>Compare with</h4>
                  <div className="list">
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
            Compared with <b>{versions.find((x) => x.id === other)?.name}</b>
            <ChevronDown aria-hidden />
          </button>
        ) : (
          <span className="lead" />
        )}
        <span>{edition.name}</span>
        <Glyph icon={ArrowUp} tip="Previous change" run={() => step(-1)} />
        <Glyph icon={ArrowDown} tip="Next change" run={() => step(1)} />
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
      {field("Importance", was && tierOf(was)?.name, now && tierOf(now)?.name)}
      {field("Voice", was?.profile?.voice, now?.profile?.voice)}
      {field("Notes", was?.notes, now?.notes)}
      {[
        ...new Set([
          ...Object.keys(was?.fields ?? {}),
          ...Object.keys(now?.fields ?? {}),
        ]),
      ].map((k) => (
        <Fragment key={k}>
          {field(k, was?.fields?.[k], now?.fields?.[k])}
        </Fragment>
      ))}
      {(was?.audio || now?.audio) && was?.audio !== now?.audio && (
        <div className="p chg">
          <span className="who">Recording</span>
          <div>
            {was?.audio && (
              <>
                Earlier
                <Recording asset={was.audio} />
              </>
            )}
            {now?.audio && (
              <>
                Current
                <Recording asset={now.audio} />
              </>
            )}
          </div>
        </div>
      )}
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
