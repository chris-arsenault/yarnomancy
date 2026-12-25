import { GameLink } from "./Game";
import { nameOf, layoutOf, isGameplay } from "./studio";
import { memo, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookMarked,
  Check,
  Crop,
  Crosshair,
  Ellipsis,
  GitBranch,
  Equal,
  GripVertical,
  Heading,
  ImagePlus,
  Info,
  Link2,
  ListChecks,
  ListTodo,
  MessageCircle,
  MessageSquare,
  MessageSquareQuote,
  Move,
  Pilcrow,
  Scissors,
  ScrollText,
  Signpost,
  SlidersHorizontal,
  SquareSplitVertical,
  StickyNote,
  Trash2,
  Type,
  X,
  Zap,
  FastForward,
  type LucideIcon,
  Captions,
  Scale,
} from "lucide-react";
import {
  newId,
  block,
  GUIDE,
  joinWays,
  needs,
  setters,
  source,
  termOf,
  tokens,
  ways,
  type Block,
  type Book,
  type Page,
  type Place,
} from "./model";
import { Follow } from "./Check";
import { catalogNow, line, store, useHydrate, useStudio } from "./store";
import {
  Art,
  Ask,
  choosePicture,
  Glyph,
  Icon,
  Item,
  Pick,
  pop,
  Region,
} from "./ui";
import { focusAfter, focusOn, Plain, Rich, selection } from "./Text";
import {
  addPart,
  alsoAfter,
  Conditions,
  dropPart,
  fill,
  findPerson,
  jump,
  LinkMenu,
  newEntry,
  nextSpeaker,
  openEntry,
  optionCue,
  people,
  pickPerson,
  pickScene,
  scenes,
  setUi,
  shiftPart,
  splitScene,
  useFilled,
  when,
} from "./studio";

export const kinds: Record<string, [string, LucideIcon, string?]> = {
  line: ["Dialogue", MessageSquareQuote, "d"],
  action: ["Action", Move, "a"],
  heading: ["Scene heading", Heading, "h"],
  paragraph: ["Paragraph", Pilcrow, "p"],
  transition: ["Transition", FastForward, "t"],
  image: ["Illustration", ImagePlus],
  panel: ["Comic panel", ImagePlus],
  briefing: ["Briefing", ScrollText, "b"],
  objective: ["Goal", ListChecks, "g"],
  instruction: ["Tutorial", Info, "i"],
  interface: ["Interface text", Type],
  success: ["If it succeeds", Check],
  failure: ["If it fails", X],
  aftermath: ["Aftermath", ArrowRight],
  option: ["Player choice", Signpost, "o"],
  optional: ["Optional goal", ListTodo],
  outcome: ["Result", Equal],
  slot: ["Another page", Link2],
  screen: ["New screen", SquareSplitVertical],
  note: ["Writer’s note", StickyNote, "n"],
  annotation: ["Annotation", BookMarked],
  requirement: ["Requirement", SlidersHorizontal, "r"],
  unit: ["Unit", Crosshair, "u"],
};
const plain = [
  "line",
  "action",
  "heading",
  "transition",
  "objective",
  "interface",
  "option",
  "optional",
  "outcome",
  "screen",
  "requirement",
  "unit",
];
function allowed(p: Page) {
  return isEntry(p)
    ? ["paragraph", "line", "action", "heading", "image", "annotation", "note"]
    : (catalogNow().formats.find((f) => f.kind === p.kind)?.parts ?? []);
}
const hints: Record<string, string> = {
  heading: "INT. PLACE, TIME",
  action: "What happens, or Enter for dialogue",
  line: "What they say",
  paragraph: "Write, or paste a script",
  briefing: "What the player needs to know",
  objective: "What the player has to do",
  instruction: "What to press, and when",
  success: "What happens if it works",
  failure: "What happens if it doesn’t",
  option: "What the player can choose",
  optional: "What the player can also do",
  outcome: "What this works out as, for writers only",
  interface: "Label or message on screen",
  screen: "Name this screen, for writers only",
  note: "Only writers see this",
  annotation: "Reader-visible footnote, marginalia or historian note",
  transition: "CUT TO",
  aftermath: "What it leaves behind",
  requirement: "Mechanical outcome, rule, clock or constraint",
  unit: "Placement, behaviour or notes (optional)",
};
export function fresh(kind: string, p: Page, after: string): Block {
  const i = after
    ? p.parts.findIndex((b) => b.id === after)
    : p.parts.length - 1;
  if (kind === "line") {
    const who = nextSpeaker(p.parts, i);
    return who ? line(who) : block("action");
  }
  const b = block(kind);
  if (kind === "option") {
    const key = p.parts
      .find((x) => x.kind === "option" && x.cue)
      ?.cue.split("=")[0];
    const cue = optionCue();
    b.cue = key ? key + "=" + cue.split("=")[1] : cue;
    b.body = "Another choice";
  }
  if (kind === "optional" || kind === "outcome") {
    b.cue = newId(kind === "optional" ? "goal" : "result");
    b.cue += "=yes";
    b.body = kind === "optional" ? "Another goal" : "What it comes to";
  }
  if (kind === "success" || kind === "failure") b.guard = "result=" + kind;
  if (kind === "panel") Object.assign(b, { span: 3, height: 2 });
  if (kind === "unit") b.count = 1;
  return b;
}
const isEntry = (p: Page) => store.book.library.some((x) => x.id === p.id);
export function KindList({
  p,
  current,
  choose,
}: {
  p: Page;
  current?: string;
  choose: (k: string, el?: HTMLElement) => void;
}) {
  const list = allowed(p);
  return (
    <>
      {list.map((k) => {
        const [label, icon, key] = kinds[k];
        return (
          <Item
            key={k}
            icon={icon}
            k={key}
            on={k === current || undefined}
            run={() => choose(k)}
          >
            {label}
          </Item>
        );
      })}
    </>
  );
}
export function addMenu(at: Element, p: Page, after = "") {
  pop(
    at,
    "Add to this page",
    <KindList
      p={p}
      choose={(k) => {
        if (k === "slot")
          return pickScene(
            at,
            "Use writing from",
            (o) =>
              addPart(
                p.id,
                after,
                { ...block("slot"), destination: o.id },
                "Linked a page",
              ),
            "",
            (x) =>
              layoutOf(x.kind) !== "Mission" && !isGameplay(x) && x.id !== p.id,
          );
        const page = store.page(p.id)!;
        const i = after
          ? page.parts.findIndex((b) => b.id === after)
          : page.parts.length - 1;
        if (k === "line" && !nextSpeaker(page.parts, i))
          return pickPerson(at, "", (id, made) => {
            if (made) store.edit("Added " + made.title, { library: [made] });
            addPart(p.id, after, line(id));
          });
        addPart(p.id, after, fresh(k, store.page(p.id)!, after));
      }}
    />,
  );
}
function turnInto(p: string, b: Block, kind: string, el: Element) {
  const set = (extra: Partial<Block> = {}) => {
    const next = fresh(kind, store.page(p)!, b.id);
    store.part(
      p,
      b.id,
      {
        ...next,
        kind,
        id: b.id,
        refs: b.refs,
        body: b.body || next.body,
        guard: next.guard || (b.guard.startsWith("result=") ? "" : b.guard),
        ...extra,
      },
      "Changed to " + kinds[kind][0].toLowerCase(),
    );
    focusOn(b.id);
  };
  if (kind !== "line") return set();
  const parts = store.page(p)!.parts;
  const who =
    b.speaker ||
    nextSpeaker(
      parts,
      parts.findIndex((x) => x.id === b.id),
    );
  if (who) set({ speaker: who });
  else
    setSpeaker(el, p, b, {
      ...block("line", b.body),
      id: b.id,
      guard: b.guard,
      refs: b.refs,
    });
}
export function setSpeaker(
  at: Element,
  p: string,
  b: Block,
  also: Partial<Block> = {},
) {
  pickPerson(
    at,
    b.speaker,
    (speaker, made) => {
      const page = store.page(p)!;
      const next = {
        ...page,
        parts: page.parts.map((x) =>
          x.id === b.id ? { ...x, ...also, speaker } : x,
        ),
      };
      const lib = store.book.library.includes(page);
      store.edit("Changed the speaker", {
        library: [...(made ? [made] : []), ...(lib ? [next] : [])],
        pages: lib ? [] : [next],
      });
      focusOn(b.id);
    },
    b.kind === "line" && (
      <>
        <hr />
        <Item
          icon={MessageCircle}
          run={() =>
            pop(
              at,
              "How they say it",
              <Ask
                label="How they say it, such as quietly"
                start={b.direction}
                go="Set"
                done={(direction) =>
                  store.part(p, b.id, { direction }, "Changed the delivery")
                }
              />,
            )
          }
        >
          {b.direction ? "Change delivery…" : "Add delivery…"}
        </Item>
        {b.speaker && (
          <Item icon={ArrowRight} run={() => openEntry(b.speaker)}>
            Open character
          </Item>
        )}
      </>
    ),
  );
}
export function startComment(d: {
  page: string;
  place?: string;
  part?: string;
  region?: number[];
}) {
  const quote =
    d.part && selection.owner === d.part ? selection.text.slice(0, 1200) : "";
  setUi({ draft: { ...d, quote }, comment: "" });
}
export function conditions(at: Element, p: string, b: Block) {
  pop(
    at,
    "When this appears",
    <Conditions
      subject={kinds[b.kind]?.[0].toLowerCase() || "passage"}
      guard={() => store.page(p)?.parts.find((x) => x.id === b.id)?.guard || ""}
      set={(guard) =>
        store.part(p, b.id, { guard }, "Changed when a passage appears")
      }
    />,
  );
}
export function partMenu(
  at: Element,
  p: string,
  b: Block,
  place?: Place,
  kindsToo = true,
) {
  const page = store.page(p)!;
  const i = page.parts.findIndex((x) => x.id === b.id);
  const single =
    place && store.book.order.filter((o) => o.page === p).length === 1;
  pop(
    at,
    "Line type and actions",
    <>
      {!["requirement", "unit"].includes(b.kind) && (
        <Item
          icon={GitBranch}
          run={() => pop(at, "Game binding", <GameLink page={p} b={b} />)}
        >
          Game binding
        </Item>
      )}
      {kindsToo && !["slot", "screen", "image"].includes(b.kind) && (
        <>
          <KindList
            p={page}
            current={b.kind}
            choose={(k) =>
              ["slot", "screen", "image"].includes(k)
                ? addMenuFor(at, page, b.id, k)
                : turnInto(p, b, k, at)
            }
          />
          <hr />
        </>
      )}
      <Item
        icon={MessageSquare}
        k="c"
        run={() => startComment({ page: p, place: place?.id, part: b.id })}
      >
        Comment
      </Item>
      {place && (
        <Item icon={GitBranch} run={() => conditions(at, p, b)}>
          Show only if…
        </Item>
      )}
      {(b.kind === "option" || b.kind === "optional") && !b.caption && (
        <Item
          icon={Scale}
          tip="Shown to readers under the choice"
          run={() => fill("caption-" + b.id)}
        >
          Say what is at stake
        </Item>
      )}
      <Item
        icon={BookMarked}
        run={() =>
          pop(
            at,
            "Mentions",
            <LinkMenu
              refs={() =>
                store.page(p)?.parts.find((x) => x.id === b.id)?.refs || []
              }
              set={(refs) => store.part(p, b.id, { refs }, "Changed a mention")}
            />,
          )
        }
      >
        Mentions…
      </Item>
      <hr />
      <Item icon={ArrowUp} disabled={i < 1} run={() => shiftPart(p, b.id, -1)}>
        Move up
      </Item>
      <Item
        icon={ArrowDown}
        disabled={i === page.parts.length - 1}
        run={() => shiftPart(p, b.id, 1)}
      >
        Move down
      </Item>
      {single && i > 0 && (
        <Item icon={Scissors} run={() => splitScene(place.id, b.id)}>
          Start a new page here
        </Item>
      )}
      <hr />
      <Item icon={Trash2} bad k="Delete" run={() => dropPart(p, b.id, true)}>
        Delete
      </Item>
    </>,
  );
}
function addMenuFor(at: Element, page: Page, after: string, k: string) {
  if (k === "slot")
    return pickScene(
      at,
      "Use writing from",
      (o) =>
        addPart(
          page.id,
          after,
          { ...block("slot"), destination: o.id },
          "Linked a page",
        ),
      "",
      (x) =>
        layoutOf(x.kind) !== "Mission" && !isGameplay(x) && x.id !== page.id,
    );
  addPart(page.id, after, fresh(k, page, after));
}

// Turn pasted screenplay text into passages, adding any speakers it names.
export function parseScript(text: string, prose: boolean) {
  const cast = people(store.book);
  const made: Page[] = [];
  const parts = text
    .replace(/\r/g, "")
    .trim()
    .split(/\n\s*\n/)
    .filter((x) => x.trim())
    .map((raw): Block => {
      const row = raw.trim();
      const cue = row.match(
        /^(@)?([^:(\n]{1,60}?)(?:\s*\((.*?)\))?\s*:\s*([\s\S]+)$/,
      );
      if (cue) {
        const who = cue[2].trim();
        const known = findPerson(who, [...cast, ...made]);
        if (known || cue[1]) {
          const person = known || newEntry("Character", who);
          if (!known) made.push(person);
          return { ...line(person.id, cue[4].trim()), direction: cue[3] || "" };
        }
      }
      if (/^(#\s|INT\.|EXT\.)/.test(row))
        return block("heading", row.replace(/^#\s*/, ""));
      return block(prose ? "paragraph" : "action", row);
    });
  return { parts, made };
}

// Turn a line of action into speech, adding the speaker to the cast if new.
function speakAs(p: string, b: Block, cue: string, body = "") {
  const [, name, direction = ""] = cue.match(
    /^([^(]+?)\s*(?:\((.*?)\)?)?$/,
  ) || ["", cue];
  const known = findPerson(name);
  const who = known || newEntry("Character", name.trim());
  const page = store.page(p)!;
  const next = {
    ...page,
    parts: page.parts.map((x) =>
      x.id === b.id
        ? { ...x, kind: "line", speaker: who.id, direction, body }
        : x,
    ),
  };
  const lib = isEntry(page);
  store.edit("Gave " + who.title + " a line", {
    library: [...(known ? [] : [who]), ...(lib ? [next] : [])],
    pages: lib ? [] : [next],
  });
  focusOn(b.id);
}
function onKey(e: KeyboardEvent<HTMLTextAreaElement>, p: string, b: Block) {
  const t = e.currentTarget;
  const parts = store.page(p)!.parts;
  const i = parts.findIndex((x) => x.id === b.id);
  const caret = t.selectionStart;
  const none = t.selectionStart === t.selectionEnd;
  if (e.nativeEvent.isComposing) return;
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (b.kind === "screen") return void focusAfter(t);
    // "@Mara", or MARA for someone already in the cast, starts her line.
    if (b.kind === "action" && none && caret === b.body.length) {
      const name = b.body.trim();
      if (/^@[^:\n]+$/.test(name)) return speakAs(p, b, name.slice(1));
      if (name && name === name.toUpperCase() && findPerson(name))
        return speakAs(p, b, name);
    }
    if (!b.body && ["line", "action"].includes(b.kind))
      return turnInto(p, b, b.kind === "line" ? "action" : "line", t);
    const rest = b.body.slice(t.selectionEnd);
    let next: Block;
    const below = parts[i + 1];
    if (
      b.kind === "heading" &&
      !rest &&
      below?.kind === "action" &&
      !below.body
    )
      return focusOn(below.id);
    if (b.kind === "heading" || b.kind === "transition") {
      const menu = allowed(store.page(p)!);
      next = block(
        menu.includes("action")
          ? "action"
          : menu.includes("briefing")
            ? "briefing"
            : "paragraph",
        rest,
      );
    } else if (b.kind === "line")
      next = {
        ...line(rest ? b.speaker : nextSpeaker(parts, i), rest),
        guard: b.guard,
      };
    else if (b.kind === "option") {
      next = fresh("option", store.page(p)!, b.id);
      if (rest) next.body = rest;
    } else if (setters.includes(b.kind)) {
      next = fresh(b.kind, store.page(p)!, b.id);
      if (rest) next.body = rest;
    } else next = { ...block(b.kind, rest), guard: b.guard };
    return addPart(p, b.id, next, "Added a line", {
      body: b.body.slice(0, caret),
    });
  }
  if (e.key === "Backspace" && none && caret === 0) {
    const prior = parts[i - 1];
    if (!b.body) {
      e.preventDefault();
      if (parts.length > 1) dropPart(p, b.id, true);
    } else if (prior?.kind === b.kind && prior.speaker === b.speaker) {
      e.preventDefault();
      store.patch(
        p,
        (x) => ({
          ...x,
          parts: x.parts.flatMap((y) =>
            y.id === b.id
              ? []
              : y.id === prior.id
                ? { ...y, body: y.body + b.body }
                : y,
          ),
        }),
        "Joined two lines",
      );
      focusOn(prior.id, prior.body.length);
    }
    return;
  }
  if (e.key === "Tab" && !e.shiftKey && !b.body) {
    const ring = ["line", "action", "heading"].filter((k) =>
      allowed(store.page(p)!).includes(k),
    );
    const n = ring.indexOf(b.kind);
    if (n >= 0) {
      e.preventDefault();
      turnInto(p, b, ring[(n + 1) % ring.length], t);
    }
    return;
  }
  if ((e.key === "ArrowUp" || e.key === "ArrowDown") && none && !e.shiftKey) {
    // Leave the field only when the caret has nowhere further to go.
    requestAnimationFrame(() => {
      if (document.activeElement !== t || t.selectionStart !== caret) return;
      const all = [
        ...document.querySelectorAll<HTMLElement>(
          "main textarea[data-owner], main .rich[data-owner]",
        ),
      ];
      const to = all[all.indexOf(t) + (e.key === "ArrowUp" ? -1 : 1)];
      if (to) focusOn(to.dataset.owner!, e.key === "ArrowUp" ? "end" : 0);
    });
  }
}

export function slotText(book: Book, b: Block) {
  const src = source(book, b);
  return src?.parts.filter((x) => !["note", "screen"].includes(x.kind)) || [];
}
export function choosePassages(at: Element, p: string, b: Block) {
  pop(at, "Which lines", <Passages p={p} part={b.id} />);
}
function Passages({ p, part }: { p: string; part: string }) {
  const book = useStudio().state!.book;
  const b = store.page(p)?.parts.find((x) => x.id === part);
  const src = b && source(book, { ...b, passages: [] });
  useHydrate(src ? [src.card.id] : []);
  if (!b || !src) return null;
  if (src.card.loaded === false) return <p className="none">Loading…</p>;
  const all = src.parts.filter((x) => !["note", "screen"].includes(x.kind));
  const set = (passages: string[]) =>
    store.part(p, part, { passages }, "Chose which lines to use");
  return (
    <>
      <Item stay on={!b.passages.length} run={() => set([])}>
        The whole page
      </Item>
      <hr />
      <div className="list">
        {all.map((x) => (
          <Item
            key={x.id}
            stay
            on={b.passages.includes(x.id)}
            run={() => {
              const next = b.passages.includes(x.id)
                ? b.passages.filter((y) => y !== x.id)
                : all
                    .map((y) => y.id)
                    .filter((y) => y === x.id || b.passages.includes(y));
              set(next);
            }}
          >
            {book.library.find((l) => l.id === x.speaker)?.title && (
              <b>{book.library.find((l) => l.id === x.speaker)?.title} </b>
            )}
            {x.caption || x.body || kinds[x.kind]?.[0]}
          </Item>
        ))}
      </div>
    </>
  );
}

export type RowProps = {
  p: Page;
  b: Block;
  place?: Place;
  library: Page[];
  tones: Record<string, string>;
  marks?: string[];
  on?: boolean;
  book?: Book;
  readOnly: boolean;
  conflict?: Block;
  label?: boolean;
};
// One passage. The column on the left names it, the page keeps its shape
// whether or not the passage is being edited.
export const Passage = memo(function Passage({
  p,
  b,
  place,
  library,
  tones,
  marks,
  on,
  book,
  readOnly,
  conflict,
  label = true,
}: RowProps) {
  const who = library.find((x) => x.id === b.speaker);
  const [title, I] = kinds[b.kind] || [b.kind, Type];
  const set = (body: string) =>
    store.part(p.id, b.id, { body }, "Typing in " + nameOf(p), b.id);
  const rich = !plain.includes(b.kind);
  const ending = b.guard === "result=success" || b.guard === "result=failure";
  const guard = place && b.guard && !(layoutOf(p.kind) === "Mission" && ending);
  const paste = (e: React.ClipboardEvent<HTMLElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/\n\s*\n/.test(text.trim()) && !/^@[^:\n]+:/.test(text.trim())) return;
    e.preventDefault();
    e.stopPropagation();
    // Advice often looks like a script ("Note: ..."), so keep it as written.
    if (p.kind === GUIDE)
      return set([b.body.trim(), text.trim()].filter(Boolean).join("\n\n"));
    const { parts, made } = parseScript(
      text,
      ["Prose", "Interlude", "Generic"].includes(layoutOf(p.kind)) ||
        isEntry(p),
    );
    if (parts.some((x) => !allowed(p).includes(x.kind)))
      return set([b.body.trim(), text.trim()].filter(Boolean).join("\n\n"));
    const page = store.page(p.id)!;
    const i = page.parts.findIndex((x) => x.id === b.id);
    const next = {
      ...page,
      parts: [
        ...page.parts.slice(0, b.body ? i + 1 : i),
        ...parts,
        ...page.parts.slice(i + 1),
      ],
    };
    const lib = isEntry(p);
    store.edit("Pasted a script", {
      library: [...made, ...(lib ? [next] : [])],
      pages: lib ? [] : [next],
    });
    focusOn(parts.at(-1)!.id);
  };
  const captionShown = useFilled("caption-" + b.id, b.caption);
  const altShown = useFilled("alt-" + b.id, b.alt);
  let content: ReactNode;
  if (b.kind === "image")
    content = (
      <figure>
        {b.art ? (
          <div className="shot">
            <Art asset={b.art} crop={b.crop} alt={b.alt} fit="contain" />
          </div>
        ) : (
          <Plain
            className="brief"
            value={b.body}
            label="Describe the picture"
            placeholder="Describe the picture"
            readOnly={readOnly}
            owner={b.id}
            change={set}
          />
        )}
        {altShown && (
          <Plain
            className="caption"
            owner={"alt-" + b.id}
            value={b.alt}
            label="Alternative text"
            placeholder="Alternative text for screen readers"
            readOnly={readOnly}
            change={(alt) =>
              store.part(
                p.id,
                b.id,
                { alt },
                "Described an image",
                b.id + "alt",
              )
            }
          />
        )}
        {captionShown && (
          <Plain
            className="caption"
            owner={"caption-" + b.id}
            value={b.caption}
            label="Caption"
            placeholder="Caption"
            readOnly={readOnly}
            change={(caption) =>
              store.part(
                p.id,
                b.id,
                { caption },
                "Typing a caption",
                b.id + "c",
              )
            }
          />
        )}
      </figure>
    );
  else if (b.kind === "slot") {
    const src = book && source(book, b);
    const text = book ? slotText(book, b) : [];
    content = (
      <div className="slot">
        <div className="row">
          <button
            className="link"
            onClick={() => src && jump(src.at.id, b.passages[0])}
          >
            {src ? <Icon kind={src.card.kind} /> : <Link2 />}
            {src ? nameOf(src.card) : "Missing page"}
          </button>
          {src && !readOnly && (
            <button
              className="quiet"
              onClick={(e) => choosePassages(e.currentTarget, p.id, b)}
            >
              {b.passages.length
                ? b.passages.length +
                  " of " +
                  slotText(book!, { ...b, passages: [] }).length +
                  " lines"
                : "Whole page"}
            </button>
          )}
        </div>
        {text.slice(0, 4).map((x) => (
          <p key={x.id}>
            {library.find((l) => l.id === x.speaker)?.title && (
              <b>{library.find((l) => l.id === x.speaker)?.title} </b>
            )}
            {x.caption || x.body}
          </p>
        ))}
        {text.length > 4 && <p>and {text.length - 4} more</p>}
      </div>
    );
  } else if (rich)
    content = (
      <Rich
        value={b.body}
        change={set}
        label={title}
        owner={b.id}
        placeholder={
          p.kind === GUIDE
            ? "Write the advice"
            : b.kind === "paragraph" && isEntry(p)
              ? "Write about " + p.title
              : hints[b.kind]
        }
        marked={!!marks}
        readOnly={readOnly}
        next={() => addPart(p.id, b.id, block(b.kind))}
        erase={
          p.parts.length > 1 ? () => dropPart(p.id, b.id, true) : undefined
        }
      />
    );
  else
    content = (
      <Plain
        value={b.body}
        change={(v) => {
          const cue =
            b.kind === "action" && v.match(/^@([^:\n]{1,80}):\s*(.*)$/);
          if (cue && cue[1].trim()) speakAs(p.id, b, cue[1].trim(), cue[2]);
          // The space typed after "@Mara:" is not part of what she says.
          else set(b.kind === "line" && !b.body ? v.trimStart() : v);
        }}
        label={who ? who.title + " says" : title}
        owner={b.id}
        placeholder={hints[b.kind]}
        marks={marks}
        readOnly={readOnly}
        onKeyDown={(e) => onKey(e, p.id, b)}
        onPaste={paste}
      />
    );
  const sets = setters.includes(b.kind);
  const cue = b.cue && !sets && b.kind !== "requirement";
  const targetEntry = b.target
    ? library.find((x) => x.id === b.target)
    : undefined;
  const pickTarget = (at: Element) =>
    pop(
      at,
      "Choose library entry",
      <Pick
        label="Find an enemy, unit or mechanic"
        items={library.filter((x) => !x.removed && x.kind !== GUIDE)}
        text={(x) => x.title}
        row={(x) => ({
          mark: <Icon kind={x.kind} />,
          note: x.kind,
          on: x.id === b.target,
        })}
        choose={(x) =>
          store.part(p.id, b.id, { target: x.id }, "Linked a unit")
        }
        extra={() =>
          b.target && (
            <Item
              icon={X}
              run={() =>
                store.part(p.id, b.id, { target: "" }, "Cleared unit link")
              }
            >
              No library link
            </Item>
          )
        }
      />,
    );
  return (
    <div
      className={"p " + b.kind + (on ? " on" : "") + (rich ? " r" : "")}
      data-part={b.id}
      onPaste={rich ? paste : undefined}
    >
      {!readOnly && (
        <button
          className={"gut" + (guard ? " set" : "")}
          aria-label="Line type and actions"
          data-tip={
            guard && book
              ? "Only if " + when(book, b.guard)
              : "Line type and actions"
          }
          onClick={(e) => partMenu(e.currentTarget, p.id, b, place)}
        >
          {guard ? <GitBranch /> : <GripVertical />}
        </button>
      )}
      {readOnly && guard && (
        <span
          className="gut set"
          data-tip={book && "Only if " + when(book, b.guard)}
        >
          <GitBranch />
        </span>
      )}
      {b.kind === "line" ? (
        <button
          className="who"
          style={{ color: tones[b.speaker] }}
          disabled={readOnly}
          data-tip={who?.profile?.voice || undefined}
          onClick={(e) => setSpeaker(e.currentTarget, p.id, b)}
        >
          {who?.title || "Choose"}
        </button>
      ) : (
        label &&
        !["action", "heading", "paragraph"].includes(b.kind) && (
          <span className={"who tag " + b.kind}>
            <I aria-hidden />
            {title}
          </span>
        )
      )}
      <div className="body">
        {cue && (
          <button
            className="cue"
            disabled={readOnly}
            onClick={(e) => trigger(e.currentTarget, p.id, b)}
          >
            <Zap aria-hidden />
            {b.cue}
          </button>
        )}
        {b.kind === "requirement" && (
          <input
            className="gp-cue"
            aria-label="Category"
            placeholder="Category (Combat, Shift, Deadline…)"
            value={b.cue}
            readOnly={readOnly}
            onChange={(e) =>
              store.part(
                p.id,
                b.id,
                { cue: e.target.value },
                "Edited requirement category",
                b.id + "cue",
              )
            }
          />
        )}
        {b.kind === "unit" && (
          <div className="gp-unit">
            <input
              type="number"
              min={0}
              className="gp-count"
              aria-label="Count"
              placeholder="#"
              value={b.count || ""}
              readOnly={readOnly}
              onChange={(e) =>
                store.part(
                  p.id,
                  b.id,
                  { count: Math.max(0, Number(e.target.value) || 0) },
                  "Changed unit count",
                  b.id + "count",
                )
              }
            />
            <button
              type="button"
              className="gp-target"
              disabled={readOnly && !targetEntry}
              onClick={(e) =>
                readOnly
                  ? targetEntry && openEntry(targetEntry.id)
                  : pickTarget(e.currentTarget)
              }
            >
              {targetEntry ? (
                <>
                  <Icon kind={targetEntry.kind} />
                  {targetEntry.title}
                </>
              ) : (
                "Link entry…"
              )}
            </button>
            <input
              className="gp-role"
              aria-label="Role or timing"
              placeholder="Role or timing (Initial, Boss, Reinforcement…)"
              value={b.role}
              readOnly={readOnly}
              onChange={(e) =>
                store.part(
                  p.id,
                  b.id,
                  { role: e.target.value },
                  "Edited unit role",
                  b.id + "role",
                )
              }
            />
          </div>
        )}
        {b.kind === "line" && b.direction && (
          <span className="delivery">{b.direction}</span>
        )}
        {b.kind === "annotation" && (
          <AnnotationBar p={p} b={b} readOnly={readOnly} />
        )}
        {content}
        {(b.kind === "option" || b.kind === "optional") && captionShown && (
          <Plain
            className="caption"
            owner={"caption-" + b.id}
            value={b.caption}
            label="What is at stake"
            placeholder="What is at stake, if readers should know"
            readOnly={readOnly}
            change={(caption) =>
              store.part(
                p.id,
                b.id,
                { caption },
                "Typing a caption",
                b.id + "c",
              )
            }
          />
        )}
        {sets && book && (
          <Leads book={book} cue={b.cue} p={p.id} b={b} readOnly={readOnly} />
        )}
        {conflict && (
          <div className="clash" role="group" aria-label="Two versions">
            <span>
              Someone else also changed this to:{" "}
              <q>{conflict.body || conflict.caption || "(empty)"}</q>
            </span>
            <button onClick={() => store.settleConflict(p.id, b.id, false)}>
              Keep mine
            </button>
            <button onClick={() => store.settleConflict(p.id, b.id, true)}>
              Use theirs
            </button>
          </div>
        )}
      </div>
      <div className="side">
        {!!b.refs.length && (
          <button
            className="ref"
            aria-label="Mentions"
            data-tip={b.refs
              .map((r) => library.find((x) => x.id === r)?.title)
              .filter(Boolean)
              .join(", ")}
            onClick={(e) =>
              pop(
                e.currentTarget,
                "Mentions",
                b.refs.map((r) => {
                  const x = library.find((l) => l.id === r);
                  return (
                    x && (
                      <Item
                        key={r}
                        mark={<Icon kind={x.kind} />}
                        run={() => openEntry(r)}
                      >
                        {x.title}
                      </Item>
                    )
                  );
                }),
              )
            }
          >
            <BookMarked aria-hidden />
          </button>
        )}
        {b.kind === "image" && !readOnly && (
          <Glyph
            icon={Ellipsis}
            tip="Picture actions"
            run={(el) => pictureMenu(el, p.id, b, place)}
          />
        )}
        <Glyph
          soft
          className="hov"
          icon={MessageSquare}
          tip="Comment"
          run={() => startComment({ page: p.id, place: place?.id, part: b.id })}
        />
      </div>
    </div>
  );
});
export function pictureItems(at: Element, p: string, b: Block, place?: Place) {
  const art = (id: string) =>
    store.part(p, b.id, { art: id, crop: [] }, "Changed the picture");
  return (
    <>
      <Item icon={ImagePlus} run={() => choosePicture(art)}>
        {b.art ? "Replace picture" : "Add picture"}
      </Item>
      {(b.art || b.kind === "panel") && (
        <Item
          icon={ScrollText}
          run={() => pop(at, "Art brief", <Brief p={p} part={b.id} />)}
        >
          {b.kind === "panel" ? "Art brief and shot" : "Art brief"}
        </Item>
      )}
      {b.kind === "image" && !b.caption && (
        <Item icon={Captions} run={() => fill("caption-" + b.id)}>
          Add caption
        </Item>
      )}
      {b.kind === "image" && b.art && !b.alt && (
        <Item
          icon={Captions}
          tip="Read aloud to people who cannot see the picture"
          run={() => fill("alt-" + b.id)}
        >
          Describe for screen readers
        </Item>
      )}
      {b.kind === "image" && (
        <Item
          icon={SlidersHorizontal}
          run={() =>
            pop(
              at,
              "Image treatment",
              <>
                {(
                  [
                    ["", "Default"],
                    ["inline", "Inline illustration"],
                    ["plate", "Full-page plate"],
                    ["opener", "Chapter opener"],
                  ] as const
                ).map(([value, label]) => (
                  <Item
                    key={value || "default"}
                    icon={b.treatment === value ? Check : ImagePlus}
                    run={() =>
                      store.part(
                        p,
                        b.id,
                        { treatment: value },
                        "Changed image treatment",
                      )
                    }
                  >
                    {label}
                  </Item>
                ))}
              </>,
            )
          }
        >
          Treatment{b.treatment ? `: ${b.treatment}` : "…"}
        </Item>
      )}
      {b.art && (
        <>
          <Item
            icon={Crop}
            run={() =>
              pop(
                at,
                "Reframe",
                <Region
                  asset={b.art}
                  start={b.crop}
                  go="Use this part"
                  clear="Whole picture"
                  done={(crop) =>
                    store.part(p, b.id, { crop }, "Reframed the picture")
                  }
                />,
              )
            }
          >
            Reframe…
          </Item>
          <Item
            icon={MessageSquare}
            run={() =>
              pop(
                at,
                "Comment on part of the picture",
                <Region
                  asset={b.art}
                  crop={b.crop}
                  start={[]}
                  go="Comment on this part"
                  done={(region) =>
                    startComment({
                      page: p,
                      place: place?.id,
                      part: b.id,
                      region,
                    })
                  }
                />,
              )
            }
          >
            Comment on an area…
          </Item>
          <Item bad icon={X} run={() => art("")}>
            Remove picture
          </Item>
        </>
      )}
    </>
  );
}
export function pictureMenu(at: Element, p: string, b: Block, place?: Place) {
  pop(at, "Picture actions", pictureItems(at, p, b, place));
}
const shots: ["framing" | "angle" | "focus", string, string, string[]][] = [
  [
    "framing",
    "Framing",
    "How close?",
    ["Wide", "Full figure", "Medium", "Close", "Detail"],
  ],
  [
    "angle",
    "Angle",
    "Seen from where?",
    ["Eye level", "From above", "From below", "Over the shoulder"],
  ],
  ["focus", "Notice", "The one thing to notice", []],
];
function Brief({ p, part }: { p: string; part: string }) {
  useStudio();
  const b = store.page(p)?.parts.find((x) => x.id === part);
  if (!b) return null;
  return (
    <div className="card">
      <label>
        Art brief
        <Plain
          value={b.body}
          label="Art brief"
          placeholder="What the artist should draw"
          change={(body) =>
            store.part(p, part, { body }, "Typing an art brief", part)
          }
        />
      </label>
      {b.kind === "panel" &&
        shots.map(([key, label, hint, choices]) => (
          <label key={key}>
            {label}
            <input
              value={b[key]}
              placeholder={hint}
              list={choices.length ? "shot-" + key : undefined}
              onChange={(e) =>
                store.part(
                  p,
                  part,
                  { [key]: e.target.value },
                  "Planned a shot",
                  part + key,
                )
              }
            />
            {choices.length > 0 && (
              <datalist id={"shot-" + key}>
                {choices.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            )}
          </label>
        ))}
    </div>
  );
}
// Triggers already used in this mission come first, so wording stays consistent.
export function trigger(at: Element, p: string, b: Block) {
  const used = [
    ...new Set(
      store
        .page(p)!
        .parts.filter((x) => x.kind !== "option")
        .map((x) => x.cue)
        .filter(Boolean),
    ),
  ];
  const set = (cue: string) =>
    store.part(p, b.id, { cue }, "Changed the trigger");
  pop(
    at,
    "Show when",
    <>
      <h4>Show when</h4>
      {[...new Set([...used, "Mission starts"])].map((t) => (
        <Item key={t} icon={Zap} on={t === b.cue} run={() => set(t)}>
          {t}
        </Item>
      ))}
      <hr />
      <Ask label="Something else happens" go="Set" done={set} />
      {b.cue && (
        <Item icon={X} run={() => set("")}>
          No trigger
        </Item>
      )}
    </>,
  );
}
function Leads({
  book,
  cue,
  p,
  b,
  readOnly,
}: {
  book: Book;
  cue: string;
  p: string;
  b: Block;
  readOnly: boolean;
}) {
  const to = scenes(book).filter(
    ({ place, card }) =>
      needs(place.guard).includes(cue) ||
      (card.loaded === false && card.stats
        ? (card.stats.guards ?? []).includes(cue)
        : card.parts.some((x) => needs(x.guard).includes(cue))),
  );
  const first = store
    .page(p)
    ?.parts.find(
      (x) =>
        setters.includes(x.kind) && x.cue.split("=")[0] === cue.split("=")[0],
    );
  return (
    <div className="leads">
      {to.map(({ place, card }) => (
        <button
          key={place.id}
          className="link"
          onClick={() =>
            jump(
              place.id,
              needs(place.guard).includes(cue)
                ? ""
                : card.parts.find((x) => needs(x.guard).includes(cue))?.id,
            )
          }
        >
          <ArrowRight aria-hidden />
          {nameOf(card)}
        </button>
      ))}
      {first?.id === b.id && (
        <button
          className="quiet"
          onClick={(e) =>
            pop(
              e.currentTarget,
              "What it changes",
              <Follow choice={cue.split("=")[0]} />,
            )
          }
        >
          What it changes
        </button>
      )}
      {!readOnly && (
        <button
          className="quiet"
          onClick={(e) => {
            const el = e.currentTarget;
            pop(
              el,
              "Where this leads",
              <>
                <Item
                  icon={ArrowRight}
                  run={() =>
                    pickScene(el, "Show only after this choice", (o) =>
                      store.edit("Linked a choice", {
                        order: store.book.order.map((x) =>
                          x.id === o.id
                            ? { ...x, guard: alsoAfter(x.guard, cue) }
                            : x,
                        ),
                      }),
                    )
                  }
                >
                  Lead to a page…
                </Item>
                <hr />
                <h4>Value the game receives</h4>
                <Ask
                  label="name=value"
                  start={cue}
                  go="Set"
                  done={(v) => {
                    if (!/^[\w.-]+=[\w.-]+$/.test(v))
                      return store.fail(
                        "Use a name and a value, such as channel=cut",
                      );
                    renameCue(p, b.id, cue, v);
                  }}
                />
              </>,
            );
          }}
        >
          {to.length ? "Change" : "Lead somewhere…"}
        </button>
      )}
    </div>
  );
}
// Conditions that relied on the old value follow the choice.
function renameCue(p: string, part: string, was: string, now: string) {
  const b = store.book;
  const others = b.pages.some((x) =>
    x.parts.some(
      (y) =>
        setters.includes(y.kind) &&
        y.cue === was &&
        !(x.id === p && y.id === part),
    ),
  );
  const [key, value] = now.split("=");
  const swap = (g: string) =>
    others || !tokens(g).some((t) => ways(t).some((w) => termOf(w) === was))
      ? g
      : tokens(g)
          .map((t) =>
            joinWays(
              ways(t).map((w) =>
                termOf(w) === was ? { ...w, key, value } : w,
              ),
            ),
          )
          .join(" ");
  store.edit("Changed a choice value", {
    order: b.order.map((o) => ({ ...o, guard: swap(o.guard) })),
    pages: b.pages.flatMap((x) => {
      const parts = x.parts.map((y) => ({
        ...y,
        guard: swap(y.guard),
        cue: x.id === p && y.id === part ? now : y.cue,
      }));
      return JSON.stringify(parts) === JSON.stringify(x.parts)
        ? []
        : [{ ...x, parts }];
    }),
  });
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export function anchorMatches(p: Page, b: Block): boolean {
  if (!b.anchor.trim()) return true;
  const want = norm(b.anchor);
  const candidates = b.passage
    ? p.parts.filter((x) => x.id === b.passage)
    : p.parts.filter((x) => x.kind !== "annotation");
  return candidates.some((x) =>
    [x.body, x.caption, ...x.balloons.map((l) => l.body)].some((t) =>
      norm(t).includes(want),
    ),
  );
}

export function AnnotationBar({
  p,
  b,
  readOnly,
}: {
  p: Page;
  b: Block;
  readOnly: boolean;
}) {
  const targets = p.parts.filter((x) => x.kind !== "annotation");
  const ok = anchorMatches(p, b);
  return (
    <div className="ann-bar">
      <input
        className="ann-cat"
        aria-label="Annotation category"
        placeholder="Category (commentary, skepticism…)"
        value={b.category}
        readOnly={readOnly}
        onChange={(e) =>
          store.part(
            p.id,
            b.id,
            { category: e.target.value },
            "Changed annotation category",
            b.id + "cat",
          )
        }
      />
      <select
        className="ann-disp"
        aria-label="Annotation display"
        disabled={readOnly}
        value={b.display}
        onChange={(e) =>
          store.part(
            p.id,
            b.id,
            { display: e.target.value },
            "Changed annotation display",
          )
        }
      >
        <option value="">Default display</option>
        <option value="inline">Inline</option>
        <option value="margin">Margin</option>
        <option value="popout">Popout</option>
      </select>
      <select
        className="ann-target"
        aria-label="Attached passage"
        disabled={readOnly}
        value={b.passage}
        onChange={(e) =>
          store.part(
            p.id,
            b.id,
            { passage: e.target.value },
            "Attached annotation to passage",
          )
        }
      >
        <option value="">Whole page</option>
        {targets.map((x, idx) => (
          <option key={x.id} value={x.id}>
            {idx + 1}. {(x.body || x.caption || x.kind).slice(0, 44)}
          </option>
        ))}
      </select>
      <input
        className={"ann-anchor" + (ok ? "" : " broken")}
        aria-label="Anchor phrase"
        placeholder="Anchor quote (optional)"
        title={
          ok
            ? "Quoted phrase in the target passage"
            : "Anchor phrase no longer appears in the target passage"
        }
        value={b.anchor}
        readOnly={readOnly}
        onChange={(e) =>
          store.part(
            p.id,
            b.id,
            { anchor: e.target.value },
            "Edited annotation anchor",
            b.id + "anc",
          )
        }
      />
    </div>
  );
}
