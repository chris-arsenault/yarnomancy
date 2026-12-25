import { useLayoutEffect, useRef, useState } from "react";
import { beatsOf, type Book, type Page } from "./model";

type Spot = { x: number; y: number; left: number; right: number };
type Layout = {
  width: number;
  rows: Record<string, number>;
  dots: Record<string, Spot>;
};
type Point = [number, number];
// From the top of a row to the middle of its dots, as in the styles.
const DROP = 13;
const DOT = 7;

// The dots are laid out by the page, so the lines are drawn to where they landed.
function measure(grid: HTMLElement): Layout {
  const box = grid.getBoundingClientRect();
  const map: Layout = { width: Math.round(box.width), rows: {}, dots: {} };
  for (const el of grid.querySelectorAll<HTMLElement>("[data-row]"))
    map.rows[el.dataset.row!] =
      Math.round(el.getBoundingClientRect().top - box.top) + DROP;
  for (const el of grid.querySelectorAll<HTMLElement>("[data-dot]")) {
    const at = el.getBoundingClientRect();
    const left = Math.round(at.left - box.left);
    const right = Math.round(at.right - box.left);
    const spot: Spot = {
      left,
      right,
      x: Math.round((left + right) / 2),
      y:
        Math.round(el.parentElement!.getBoundingClientRect().top - box.top) +
        DROP,
    };
    for (const id of el.dataset.dot!.split(/\s+/).filter(Boolean)) {
      map.dots[id] = spot;
    }
  }
  return map;
}
// A line through points with its corners rounded off.
function bend(points: Point[]) {
  const [first, ...rest] = points.filter(
    (p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1],
  );
  let d = `M${first[0]} ${first[1]}`;
  rest.forEach((p, i) => {
    const a = i ? rest[i - 1] : first;
    const next = rest[i + 1];
    if (!next) {
      d += `L${p[0]} ${p[1]}`;
      return;
    }
    const far = (q: Point) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    const r = Math.min(8, far(a) / 2, far(next) / 2);
    const toward = (q: Point) =>
      `${p[0] + ((q[0] - p[0]) * r) / far(q)} ${p[1] + ((q[1] - p[1]) * r) / far(q)}`;
    d += `L${toward(a)}Q${p[0]} ${p[1]} ${toward(next)}`;
  });
  return d;
}
// A thread runs along its own row and leaves it to meet others at a shared beat.
function route(b: Book, p: Page, map: Layout) {
  const row = map.rows[p.id];
  const stops = beatsOf(b, p)
    .filter(({ b: x }) => x.destination && map.dots[x.id])
    .map(({ p: home, b: x }) => {
      const dot = map.dots[x.id];
      const lane = home.id === p.id ? 0 : x.threads.indexOf(p.id) + 1;
      const side = row > dot.y ? 1 : -1;
      return {
        ...dot,
        lane,
        y: dot.y + (lane ? side * Math.min(lane * 3, 6) : 0),
      };
    })
    .sort((a, c) => a.x - c.x);
  if (!stops.length) return "";
  // Neighbouring shared beats are one meeting. Otherwise go home in between.
  const together = (a?: Spot, z?: Spot) =>
    !!a && !!z && a.y === z.y && z.left - a.right < 30;
  const points: Point[] = [];
  stops.forEach((s, i) => {
    const before = stops[i - 1],
      after = stops[i + 1];
    const inn = s.left + s.lane * 3,
      out = s.right - s.lane * 3;
    if (s.lane && !together(before, s))
      points.push([before ? inn : inn - 12, row], [inn, row], [inn, s.y]);
    points.push([s.x, s.y]);
    if (s.lane && !together(s, after))
      points.push([out, s.y], [out, row], [after ? out : out + 12, row]);
  });
  return bend(points);
}
function arc(a: Spot, z: Spot) {
  // One card holds both, so go round its side.
  if (Math.abs(a.x - z.x) < 4) {
    const down = Math.sign(z.y - a.y) || 1;
    return `M${a.x - DOT} ${a.y}C${a.x - 34} ${a.y} ${z.x - 34} ${z.y - down * 10} ${z.x - DOT} ${z.y - down * 3}`;
  }
  const way = Math.sign(z.x - a.x);
  if (a.y === z.y) {
    const rise = Math.min(11, 6 + Math.abs(z.x - a.x) / 60);
    return `M${a.x + way * 4} ${a.y - 6}C${a.x + way * 20} ${a.y - rise - 3} ${z.x - way * 24} ${z.y - rise - 3} ${z.x - way * 6} ${z.y - 6}`;
  }
  const down = Math.sign(z.y - a.y);
  const reach = Math.max(24, Math.min(90, Math.abs(z.x - a.x) / 2));
  return `M${a.x + way * 5} ${a.y + down * 5}C${a.x + way * reach} ${a.y + down * 14} ${z.x - way * reach} ${z.y - down * 14} ${z.x - way * 6} ${z.y - down * 6}`;
}
export function ThreadLines({
  book,
  plans,
  tone,
  beat,
}: {
  book: Book;
  plans: Page[];
  tone: (p: Page) => string;
  beat?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [map, set] = useState<Layout>();
  useLayoutEffect(() => {
    const grid = ref.current!.parentElement!;
    const look = () =>
      set((old) => {
        const now = measure(grid);
        return JSON.stringify(old) === JSON.stringify(now) ? old : now;
      });
    look();
    const watch = new ResizeObserver(look);
    watch.observe(grid);
    return () => watch.disconnect();
  });
  const hidden = new Set<string>();
  const next = new Set<string>();
  for (const p of plans) {
    const shown = beatsOf(book, p).filter(({ b }) => {
      if (!b.destination) hidden.add(b.id);
      return b.destination;
    });
    shown.forEach(({ b }, i) => i && next.add(shown[i - 1].b.id + " " + b.id));
  }
  const causes = map
    ? plans.flatMap((p) =>
        p.parts.flatMap((b) =>
          b.because
            .filter((id) => {
              const a = map.dots[id];
              const z = map.dots[b.id];
              return (
                a && z && (Math.abs(a.x - z.x) > 2 || Math.abs(a.y - z.y) > 2)
              );
            })
            .map((id) => ({
              id: id + " " + b.id,
              on: id === beat || b.id === beat,
              far: hidden.has(id) || hidden.has(b.id),
              d: arc(map.dots[id], map.dots[b.id]),
            })),
        ),
      )
    : [];
  return (
    <svg ref={ref} className="lines" aria-hidden>
      <defs>
        {["", "on"].map((c) => (
          <marker
            key={c}
            id={"tip" + c}
            className={"arrow " + c}
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M0 0L8 4L0 8Z" />
          </marker>
        ))}
      </defs>
      {map &&
        plans.map((p) => (
          <path
            key={p.id}
            className="line"
            stroke={tone(p)}
            d={route(book, p, map)}
          />
        ))}
      {causes
        .filter((x) => x.on || !x.far)
        .sort((a, b) => +a.on - +b.on)
        .map((x) => (
          <path
            key={x.id}
            data-cause={x.id}
            className={
              "cause" + (x.on ? " on" : "") + (next.has(x.id) ? " next" : "")
            }
            markerEnd={`url(#tip${x.on ? "on" : ""})`}
            d={x.d}
          />
        ))}
    </svg>
  );
}
