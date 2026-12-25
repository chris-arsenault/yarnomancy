import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { create } from "zustand";
import {
  BookMarked,
  BookOpen,
  Calendar,
  Check,
  Clapperboard,
  Cpu,
  Drama,
  Flame,
  Globe,
  Image,
  PawPrint,
  ScrollText,
  Tag,
  Users,
  Flag,
  FolderOpen,
  Gamepad2,
  GraduationCap,
  ImagePlus,
  ListChecks,
  MapPin,
  MessagesSquare,
  Network,
  PanelsTopLeft,
  PictureInPicture,
  BookUser,
  Signpost,
  Type,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { artwork, upload } from "./model";
import { store, useStudio } from "./store";

const glyphs: Record<string, LucideIcon> = {
  Scene: Clapperboard,
  Dialogue: MessagesSquare,
  Sequence: FolderOpen,
  Comic: PanelsTopLeft,
  Interlude: BookOpen,
  "Mission briefing": ListChecks,
  Mission: ListChecks,
  Gameplay: Gamepad2,
  Choice: Signpost,
  Prose: BookOpen,
  Dossier: BookUser,
  Character: UserRound,
  Illustration: PictureInPicture,
  Tutorial: GraduationCap,
  Lore: BookMarked,
  Outline: Network,
  Place: MapPin,
  Group: Users,
  Faction: Flag,
  Object: Wrench,
  Event: Calendar,
  Interface: Type,
  World: Globe,
  Culture: Drama,
  Species: PawPrint,
  Technology: Cpu,
  Tradition: Flame,
  "Visual reference": Image,
  "Writing guide": ScrollText,
};
export function Icon({ kind }: { kind: string }) {
  const typed = useStudio((s) =>
    s.state?.book.types.some((t) => t.name === kind),
  );
  const I = glyphs[kind] || (typed ? FolderOpen : Tag);
  return <I aria-hidden />;
}
// What people call each card on screen.
export const cardName = (kind: string) =>
  ({
    Sequence: "Act",
    Comic: "Comic page",
    Choice: "Player choice",
    Dossier: "Character reveal",
    Lore: "Lore reveal",
    Interface: "Interface text",
  })[kind] || kind;

/* Popovers. One is open at a time, anchored to what it changes. */
type Spot = Element | { x: number; y: number };
type Open = {
  at: Spot;
  body: ReactNode;
  label: string;
  from: HTMLElement | null;
};
const usePop = create<{ open?: Open }>()(() => ({}));
export function pop(at: Spot, label: string, body: ReactNode) {
  const active = document.activeElement as HTMLElement | null;
  const inside = active?.closest(".pop");
  const from = inside ? usePop.getState().open?.from || null : active;
  usePop.setState({ open: { at, body, label, from } });
}
export function shut(refocus = false) {
  const from = usePop.getState().open?.from;
  usePop.setState({ open: undefined });
  if (refocus && from?.isConnected) from.focus({ preventScroll: true });
}
export const popped = () => !!usePop.getState().open;
function place(el: HTMLElement, at: Spot) {
  const r =
    at instanceof Element
      ? at.getBoundingClientRect()
      : { left: at.x, bottom: at.y, top: at.y };
  const { width, height } = el.getBoundingClientRect();
  const below = r.bottom + 4 + height <= innerHeight - 8;
  const top =
    below || r.top - height - 4 < 8 ? r.bottom + 4 : r.top - height - 4;
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - width - 8)) + "px";
  el.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + "px";
}
export function PopHost() {
  const now = usePop((s) => s.open);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !now) return;
    place(el, now.at);
    const watch = new ResizeObserver(() => place(el, now.at));
    watch.observe(el);
    if (!el.contains(document.activeElement))
      (
        el.querySelector<HTMLElement>("[data-first]") ||
        el.querySelector<HTMLElement>("button,textarea,input")
      )?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) shut();
    };
    document.addEventListener("pointerdown", away, true);
    return () => {
      watch.disconnect();
      document.removeEventListener("pointerdown", away, true);
    };
  }, [now]);
  if (!now) return null;
  return (
    <div
      ref={ref}
      className="pop"
      role="dialog"
      aria-label={now.label}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).matches("select")) return;
        const typing = (e.target as HTMLElement).matches("textarea,input");
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          return shut(true);
        }
        const items = [
          ...ref.current!.querySelectorAll<HTMLElement>(".i:not(:disabled)"),
        ];
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          if (typing && (e.target as HTMLElement).matches("textarea")) return;
          e.preventDefault();
          const i = items.indexOf(document.activeElement as HTMLElement);
          const n = i < 0 && e.key === "ArrowUp" ? 0 : i;
          items[
            (n + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
          ]?.focus();
        } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const hit = items.find(
            (x) => x.dataset.k?.toLowerCase() === e.key.toLowerCase(),
          );
          if (hit) {
            e.preventDefault();
            hit.click();
          }
        }
      }}
    >
      {now.body}
    </div>
  );
}
export function Item({
  icon: I,
  mark,
  children,
  k,
  bad,
  on,
  run,
  stay,
  disabled,
  tip,
  top,
}: {
  icon?: LucideIcon;
  mark?: ReactNode;
  children: ReactNode;
  k?: string;
  bad?: boolean;
  on?: boolean;
  run: () => void;
  stay?: boolean;
  disabled?: boolean;
  tip?: string;
  top?: boolean;
}) {
  return (
    <button
      className={"i" + (bad ? " bad" : "") + (top ? " top" : "")}
      data-k={k}
      data-tip={tip}
      disabled={disabled}
      aria-pressed={on}
      onClick={() => {
        if (!stay) shut(true);
        run();
      }}
    >
      {mark || (I ? <I aria-hidden /> : <span className="blank" />)}
      <span>{children}</span>
      {on && <Check aria-hidden className="tick" />}
      {k && !on && <kbd>{k === "Delete" ? "Del" : k.toUpperCase()}</kbd>}
    </button>
  );
}
// A name typed straight into a menu.
export function Ask({
  label,
  start = "",
  go,
  done,
}: {
  label: string;
  start?: string;
  go: string;
  done: (v: string) => void;
}) {
  const [v, set] = useState(start);
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (!v.trim()) return;
        shut(true);
        done(v.trim());
      }}
    >
      <input
        data-first
        aria-label={label}
        placeholder={label}
        value={v}
        onChange={(e) => set(e.target.value)}
      />
      <button className="go" disabled={!v.trim()}>
        {go}
      </button>
    </form>
  );
}
// A searchable list for picking a scene, character or entry.
export function Pick<T>({
  label,
  items,
  text,
  row,
  choose,
  extra,
  stay,
}: {
  label: string;
  items: T[];
  text: (x: T) => string;
  row: (x: T) => { mark?: ReactNode; on?: boolean; note?: string };
  choose: (x: T) => void;
  extra?: (query: string) => ReactNode;
  stay?: boolean;
}) {
  const [q, set] = useState("");
  const want = q.trim().toLowerCase();
  // Names that start with what was typed come first, and Enter takes the top one.
  const rank = (x: T) => {
    const t = text(x).toLowerCase();
    return t.startsWith(want)
      ? 0
      : t.split(/\s+/).some((w) => w.startsWith(want))
        ? 1
        : 2;
  };
  const found = items.filter((x) => text(x).toLowerCase().includes(want));
  if (want) found.sort((a, b) => rank(a) - rank(b));
  const hit = !!want && !!found.length && (!extra || rank(found[0]) < 2);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} data-new={want && !hit ? "" : undefined}>
      {(items.length > 8 || extra) && (
        <input
          className="find"
          data-first
          aria-label={label}
          placeholder={label}
          value={q}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (want)
              box
                .current!.querySelector<HTMLElement>(hit ? ".i.top" : ".new .i")
                ?.click();
          }}
        />
      )}
      <div className="list">
        {found.map((x, i) => {
          const r = row(x);
          return (
            <Item
              key={i}
              mark={r.mark}
              on={r.on}
              stay={stay}
              top={hit && i === 0}
              run={() => choose(x)}
            >
              {text(x)}
              {r.note && <small>{r.note}</small>}
            </Item>
          );
        })}
        {!found.length && !extra && <p className="none">Nothing matches.</p>}
      </div>
      {extra && <div className="new">{extra(q.trim())}</div>}
    </div>
  );
}
export function Glyph({
  icon: I,
  tip,
  run,
  className = "",
  disabled,
  pressed,
  soft,
}: {
  icon: LucideIcon;
  tip: string;
  run: (el: HTMLElement) => void;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
  soft?: boolean;
}) {
  return (
    <button
      type="button"
      className={"g " + className}
      aria-label={tip.split("  ")[0]}
      data-tip={tip}
      disabled={disabled}
      aria-pressed={pressed}
      // Keep the caret in the writing while a tool is pressed.
      onMouseDown={soft ? (e) => e.preventDefault() : undefined}
      onClick={(e) => {
        e.stopPropagation();
        run(e.currentTarget);
      }}
    >
      <I aria-hidden />
    </button>
  );
}
export function Tips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    let timer = 0;
    const off = () => {
      clearTimeout(timer);
      el.hidden = true;
    };
    const on = (e: Event) => {
      const t = (e.target as Element | null)?.closest?.("[data-tip]");
      off();
      if (!t || (popped() && !t.closest(".pop"))) return;
      if (e.type === "focusin" && !t.matches(":focus-visible")) return;
      timer = window.setTimeout(() => {
        if (!t.isConnected) return;
        el.textContent = t.getAttribute("data-tip");
        el.hidden = false;
        const box = t.getBoundingClientRect(),
          b = el.getBoundingClientRect();
        // Something tall has its edges out of sight, so stay by the pointer.
        const tall = box.height > 200;
        const y = e instanceof MouseEvent ? e.clientY : Math.max(box.top, 0);
        const top = tall ? y - 8 : box.top,
          bottom = tall ? y + 16 : box.bottom;
        el.style.left =
          Math.max(
            4,
            Math.min(
              box.left + box.width / 2 - b.width / 2,
              innerWidth - b.width - 4,
            ),
          ) + "px";
        el.style.top =
          (bottom + b.height + 6 > innerHeight
            ? top - b.height - 4
            : bottom + 4) + "px";
      }, 250);
    };
    document.addEventListener("mouseover", on);
    document.addEventListener("focusin", on);
    document.addEventListener("pointerdown", off, true);
    document.addEventListener("keydown", off, true);
    document.addEventListener("scroll", off, true);
    return () => {
      off();
      document.removeEventListener("mouseover", on);
      document.removeEventListener("focusin", on);
      document.removeEventListener("pointerdown", off, true);
      document.removeEventListener("keydown", off, true);
      document.removeEventListener("scroll", off, true);
    };
  }, []);
  return <div ref={ref} className="tip" role="tooltip" hidden />;
}

const cache = new Map<string, Promise<string>>();
export function useArt(asset: string) {
  const [src, set] = useState("");
  useEffect(() => {
    let live = true;
    set("");
    if (!asset) return;
    if (!cache.has(asset))
      cache.set(
        asset,
        artwork(asset).then((b) => URL.createObjectURL(b)),
      );
    cache
      .get(asset)!
      .then((url) => live && set(url))
      .catch(() => {
        cache.delete(asset);
        if (live) set("error");
      });
    return () => {
      live = false;
    };
  }, [asset]);
  return src;
}
export function Recording({ asset }: { asset: string }) {
  const src = useArt(asset);
  return src === "error" ? (
    <em>Recording unavailable</em>
  ) : src ? (
    <audio controls preload="none" src={src} />
  ) : null;
}
// Fill a frame with the chosen part of a picture.
export function Art({
  asset,
  alt = "",
  crop = [],
  fit = "cover",
}: {
  asset: string;
  alt?: string;
  crop?: number[];
  fit?: CSSProperties["objectFit"];
}) {
  const src = useArt(asset);
  if (src === "error") return <em className="lost">Picture unavailable</em>;
  if (!src) return null;
  const [x, y, w, h] = crop.length ? crop : [0, 0, 100, 100];
  return (
    <div className="art">
      <img
        src={src}
        alt={alt}
        draggable={false}
        style={{
          position: "absolute",
          width: 10000 / w + "%",
          height: 10000 / h + "%",
          left: (-100 * x) / w + "%",
          top: (-100 * y) / h + "%",
          objectFit: fit,
        }}
      />
    </div>
  );
}
export function choosePicture(done: (id: string) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp";
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    store.say("Adding picture…");
    try {
      done(await upload(f));
    } catch (x) {
      store.say("");
      store.fail(x);
    }
  };
  input.click();
}
export function Portrait({
  asset,
  letter,
  change,
}: {
  asset: string;
  letter: string;
  change?: (id: string) => void;
}) {
  const inner = asset ? <Art asset={asset} /> : <b aria-hidden>{letter}</b>;
  if (!change) return <div className="por">{inner}</div>;
  return (
    <button
      className="por"
      aria-label={asset ? "Change picture" : "Add picture"}
      data-tip={asset ? "Change picture" : "Add picture"}
      onClick={(e) =>
        asset
          ? pop(
              e.currentTarget,
              "Picture",
              <>
                <Item icon={ImagePlus} run={() => choosePicture(change)}>
                  Replace picture
                </Item>
                <Item bad run={() => change("")}>
                  Remove picture
                </Item>
              </>,
            )
          : choosePicture(change)
      }
    >
      {inner}
      <ImagePlus aria-hidden />
    </button>
  );
}
// Drag a rectangle over a picture, in percent. Arrow keys move it.
export function Region({
  asset,
  crop,
  start,
  go,
  clear,
  done,
}: {
  asset: string;
  crop?: number[];
  start: number[];
  go: string;
  clear?: string;
  done: (r: number[]) => void;
}) {
  const [r, set] = useState(start);
  const from = useRef<[number, number]>(undefined);
  const spot = (e: React.PointerEvent): [number, number] => {
    const b = e.currentTarget.getBoundingClientRect();
    const f = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
    return [
      f(((e.clientX - b.left) / b.width) * 100),
      f(((e.clientY - b.top) / b.height) * 100),
    ];
  };
  return (
    <div className="region">
      <div
        className="field"
        role="application"
        aria-label="Drag over the part you mean. Arrow keys move it, Shift and arrows resize it."
        tabIndex={0}
        data-first
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = spot(e);
        }}
        onPointerMove={(e) => {
          if (!from.current) return;
          const [a, b] = from.current,
            [c, d] = spot(e);
          const w = Math.abs(c - a),
            h = Math.abs(d - b);
          if (w > 1 && h > 1) set([Math.min(a, c), Math.min(b, d), w, h]);
        }}
        onPointerUp={() => (from.current = undefined)}
        onKeyDown={(e) => {
          const dx = { ArrowLeft: -2, ArrowRight: 2 }[e.key] || 0,
            dy = { ArrowUp: -2, ArrowDown: 2 }[e.key] || 0;
          if (!dx && !dy) return;
          e.preventDefault();
          e.stopPropagation();
          const [x, y, w, h] = r.length ? r : [25, 25, 50, 50];
          const lim = (v: number, a: number, b: number) =>
            Math.max(a, Math.min(b, v));
          set(
            e.shiftKey
              ? [x, y, lim(w + dx, 2, 100 - x), lim(h + dy, 2, 100 - y)]
              : [lim(x + dx, 0, 100 - w), lim(y + dy, 0, 100 - h), w, h],
          );
        }}
      >
        <Art asset={asset} crop={crop} fit="fill" />
        {!!r.length && (
          <span
            style={{
              left: r[0] + "%",
              top: r[1] + "%",
              width: r[2] + "%",
              height: r[3] + "%",
            }}
          />
        )}
      </div>
      <div className="acts">
        {clear && (
          <button
            onClick={() => {
              shut(true);
              done([]);
            }}
          >
            {clear}
          </button>
        )}
        <button
          className="go"
          disabled={!r.length}
          onClick={() => {
            shut(true);
            done(r);
          }}
        >
          {go}
        </button>
      </div>
    </div>
  );
}
