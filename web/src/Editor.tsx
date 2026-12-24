import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import {
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Scissors,
  Check,
  ClipboardPaste,
} from "lucide-react";
import { Modal, Picture, Art } from "./ui";
import { Rich } from "./Rich";
import {
  PanelEditor,
  SourcePicker,
  StoryContext,
  SequencePreview,
} from "./Composition";
import { planKinds, storyKinds, type Place } from "./model";
import { Profile } from "./Library";
import { Writing, Text, names } from "./Reading";
import {
  block,
  splitLinks,
  children,
  insert,
  page,
  placement,
  type Page,
  type Block,
  type Catalog,
  type State,
  type Command,
} from "./model";
function Properties({ children }: { children: ReactNode }) {
  const [node, to] = useState<Element | null>(null);
  useLayoutEffect(() => to(document.getElementById("selectionTools")), []);
  return node
    ? createPortal(<div className="properties">{children}</div>, node)
    : null;
}
const common: Record<string, string[]> = {
  Scene: ["heading", "action", "line"],
  Dialogue: ["line", "action"],
  Comic: ["panel", "panel", "panel", "panel"],
  Illustration: ["image"],
  Mission: ["screen", "briefing"],
  Experience: ["screen", "slot"],
  Thread: ["beat"],
  Arc: ["beat"],
  Event: ["beat"],
  Tutorial: ["instruction"],
  Choice: ["option", "option"],
  Sequence: [],
  Interface: ["interface"],
};
export function Editor({
  data,
  cat,
  initial,
  lib,
  selected,
  parent,
  save,
  close,
  fail,
  inline = false,
  focus,
  select,
  jump,
  open,
  region,
}: {
  data: State;
  cat: Catalog;
  initial: Page;
  lib: boolean;
  selected: string;
  parent: string;
  save: Command;
  close: (saved?: boolean) => void;
  inline?: boolean;
  focus?: string;
  select?: (b?: Block) => void;
  jump?: (o: Place, part?: string) => void;
  open?: (p: Page) => void;
  region?: number[];
  fail: (x: string) => void;
}) {
  const {
    edition: e,
    book: { order, library },
  } = data;
  const person = lib && initial.kind === "Character";
  const readerEntry = !lib && ["Lore", "Dossier"].includes(initial.kind);
  const [after, setAfter] = useState("");
  const editing = initial.version !== 0;
  const draftKey = [
    "draft",
    e.id,
    lib ? "library" : "card",
    editing ? initial.id : "new-" + initial.kind,
  ].join("/");
  const plan = !lib && planKinds.includes(initial.kind);
  const story = plan && storyKinds.includes(initial.kind);
  const [reset, restart] = useState(0);
  const [chosen, pick] = useState(focus || "");
  const [p, setP] = useState<Page>(() => {
    let parts = initial.parts;
    if (!editing && !initial.parts.length)
      parts = ((lib ? undefined : common[initial.kind]) || ["paragraph"]).map(
        (k) => block(k),
      );
    return { ...initial, parts };
  });
  const [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false),
    [preview, setPreview] = useState(false),
    [where, setWhere] = useState(parent),
    [bulk, setBulk] = useState(""),
    [source, setSource] = useState(false),
    [split, setSplit] = useState(-1),
    [busy, setBusy] = useState(false);
  const [scopes, setScopes] = useState(p.scopes.join("\n"));
  const [draft, setDraft] = useState(() => sessionStorage.getItem(draftKey));
  useEffect(() => {
    if (draft) {
      const recovered = JSON.parse(draft);
      if (recovered.version === initial.version) {
        setP({ ...recovered, id: initial.id });
        setScopes(recovered.scopes.join("\n"));
        setDirty(true);
        restart((x) => x + 1);
        setDraft(null);
      }
    }
  }, []);
  const [newSpeaker, setNewSpeaker] = useState("");
  const [speakerName, setSpeakerName] = useState("");
  const script = !lib && ["Scene", "Dialogue"].includes(p.kind);
  const mission = !lib && p.kind === "Mission";
  const comic =
    !lib && p.kind === "Comic" && p.parts.every((b) => b.kind === "panel");
  const composition = mission || p.kind === "Experience";
  const current = p.parts.find((b) => b.id === (focus || chosen)) || p.parts[0];
  const i = p.parts.indexOf(current);
  function activate(b: Block) {
    pick(b.id);
    select?.(b);
  }
  const kinds = story
    ? ["beat"]
    : p.kind === "Experience"
      ? ["screen", "slot"]
      : comic
        ? ["panel"]
        : cat.blocks.filter(
            (k) =>
              k !== "beat" &&
              (mission ||
                !["slot", "screen", "success", "failure"].includes(k)),
          );
  const people = library.filter((x) => x.kind === "Character");
  async function introduce(i: number) {
    const character = page("Character", speakerName.trim());
    character.scopes = ["product=" + e.product];
    setBusy(true);
    if (await save("write_reference", { page: character })) {
      patch(i, { speaker: character.id });
      setNewSpeaker("");
      setSpeakerName("");
    }
    setBusy(false);
  }
  function set(change: Partial<Page>) {
    setDirty(true);
    setP((prev) => ({ ...prev, ...change }));
  }
  useEffect(() => {
    if (!dirty) return;
    sessionStorage.setItem(draftKey, JSON.stringify(p));
  }, [p, dirty, draftKey]);
  function patch(i: number, change: Partial<Block>) {
    setDirty(true);
    setP((prev) => ({
      ...prev,
      parts: prev.parts.map((b, n) => (i === n ? { ...b, ...change } : b)),
    }));
  }
  const boundaries = p.parts.flatMap((x, n) =>
    x.kind === "screen" ? [n] : [],
  );
  const group = boundaries.indexOf(i);
  function shift(i: number, d: number) {
    const list = p.parts.slice();
    if (group >= 0) {
      const start = boundaries[Math.min(group, group + d)],
        mid = boundaries[Math.max(group, group + d)],
        end = boundaries[Math.max(group, group + d) + 1] ?? list.length;
      list.splice(
        start,
        end - start,
        ...list.slice(mid, end),
        ...list.slice(start, mid),
      );
    } else {
      const [b] = list.splice(i, 1);
      list.splice(i + d, 0, b);
    }
    set({ parts: list });
  }
  const [pendingFocus, focusNext] = useState("");
  function append(k: string, i = p.parts.length) {
    const copy = p.parts.slice(),
      next = block(k);
    if (k === "line")
      next.speaker =
        copy
          .slice(0, i)
          .reverse()
          .find((x) => x.speaker && x.speaker !== copy[i - 1]?.speaker)
          ?.speaker ||
        copy
          .slice(0, i)
          .reverse()
          .find((x) => x.speaker)?.speaker ||
        people[0]?.id ||
        "";
    if (mission && ["success", "failure"].includes(k))
      next.guard = "result=" + k;
    if (k === "screen") i = boundaries.find((n) => n >= i) ?? copy.length;
    copy.splice(i, 0, next);
    activate(next);
    set({ parts: copy });
    focusNext(next.id);
  }
  useLayoutEffect(() => {
    if (!pendingFocus) return;
    focusNext("");
    const node = document.querySelector('[data-part="' + pendingFocus + '"]');
    (
      node?.querySelector<HTMLElement>("textarea,.tiptap") ||
      (node?.querySelector("select") as HTMLElement)
    )?.focus();
    if (node) {
      const main = node.closest("main");
      if (
        main &&
        node.getBoundingClientRect().bottom >
          main.getBoundingClientRect().bottom
      )
        main.scrollBy(
          0,
          node.getBoundingClientRect().bottom -
            main.getBoundingClientRect().bottom +
            40,
        );
    }
  }, [pendingFocus]);
  function paste() {
    try {
      const parts = bulk
        .trim()
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((row) => {
          const match = row.match(
            /^@([^:(]+?)(?:\s*\((.*?)\))?\s*:\s*([\s\S]*)$/,
          );
          if (match) {
            const speakers = people.filter(
              (x) =>
                x.id === match[1].trim() ||
                x.title.toLowerCase() === match[1].trim().toLowerCase(),
            );
            if (speakers.length !== 1)
              throw Error(
                "Choose a unique character from the library for " + match[1],
              );
            return {
              ...block("line", match[3]),
              direction: match[2] || "",
              speaker: speakers[0].id,
            };
          }
          return row.startsWith("# ")
            ? block("heading", row.slice(2))
            : block(
                ["Dialogue", "Scene"].includes(p.kind) ? "action" : "paragraph",
                row,
              );
        });
      set({
        parts: [
          ...p.parts.filter((x) => x.body || x.art || x.caption),
          ...parts,
        ],
      });
      setBulk("");
      setSource(false);
    } catch (x) {
      fail(String(x));
    }
  }
  function dismiss(saved = false) {
    sessionStorage.removeItem(draftKey);
    setDirty(false);
    if (inline && !saved) {
      setP(initial);
      restart((x) => x + 1);
      setSplit(-1);
      setDiscard(false);
      setScopes(initial.scopes.join("\n"));
      setSource(false);
      setBulk("");
    }
    close(saved);
  }
  async function commit() {
    if (!p.title.trim()) {
      fail("Give the work a title.");
      return;
    }
    setBusy(true);
    const args = {
      ...p,
      scopes: lib
        ? scopes
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    };
    let done = false;
    if (lib) done = await save("write_reference", { page: args });
    else if (plan) done = await save("write_card", { page: args });
    else if (!editing && readerEntry && after) {
      const index = order.findIndex((o) => o.id === after);
      const updated = order.slice();
      updated.splice(index + 1, 0, placement(p.id, after));
      done = await save("arrange_storyboard", {
        order: updated,
        pages: [args],
      });
    } else if (split > 0) {
      const next = {
        ...page(p.kind, p.title + " · continued"),
        parts: p.parts.slice(split),
        subject: p.subject,
      };
      const place = order.find((pl) => pl.id === selected)!;
      const idx = order.indexOf(children(order, selected).at(-1)!) + 1;
      const continuation = { ...placement(next.id), guard: place.guard };
      const linked = splitLinks(
        data.book.pages,
        selected,
        continuation.id,
        next.parts,
      );
      done = await save("arrange_storyboard", {
        order: insert(order, [continuation], place.parent, order[idx]?.id),
        pages: [{ ...args, parts: p.parts.slice(0, split) }, next, ...linked],
      });
    } else
      done = await save("arrange_storyboard", {
        order: editing ? order : insert(order, [placement(p.id)], where),
        pages: [args],
      });
    setBusy(false);
    if (done) {
      if (split > 0) select?.();
      setSplit(-1);
      dismiss(true);
    }
  }
  const verbs = cat.relations.filter((x) => !x.source || x.source === p.kind);
  const personNow = people.find((x) => x.id === current?.speaker);
  function changeKind(kind: string) {
    patch(i, {
      kind,
      ...(kind === "line"
        ? { speaker: current.speaker || people[0]?.id || "" }
        : { speaker: "", direction: "" }),
      ...(kind === "slot" ? {} : { destination: "", passages: [] }),
      ...(kind === "panel" ? {} : { balloons: [] }),
    });
  }
  const update = (x: Partial<Block>) => patch(i, x);
  function remove() {
    const parts = p.parts.filter((b) => b !== current);
    set({ parts });
    if (parts.length) activate(parts[Math.min(i, parts.length - 1)]);
    else select?.();
  }
  return (
    <article
      className={"sheet selected composer " + p.kind + "Page"}
      onKeyDown={(ev) => {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === "s") {
          ev.preventDefault();
          if (!busy && !bulk) void commit();
        }
      }}
    >
      {discard && (
        <Modal title="Discard unsaved writing?" close={() => setDiscard(false)}>
          <div className="pad row">
            <button onClick={() => setDiscard(false)}>Keep writing</button>
            <button className="danger" onClick={() => dismiss()}>
              Discard
            </button>
          </div>
        </Modal>
      )}
      <div className="row composeBar">
        <small>
          {dirty ? "Draft · " : ""}
          {p.kind}
        </small>
        <div className="spacer" />
        {!plan && (
          <button
            aria-pressed={source}
            onClick={() => {
              setSource(!source);
              setPreview(false);
            }}
            title="Paste script"
            aria-label="Paste script"
          >
            <ClipboardPaste />
          </button>
        )}
        <button onClick={() => setPreview(!preview)}>
          {preview ? "Write" : composition ? "Play through" : "Preview"}
        </button>
        {(!inline || dirty) && (
          <button
            onClick={() => (dirty || bulk ? setDiscard(true) : dismiss())}
          >
            {inline ? "Discard" : "Cancel"}
          </button>
        )}
        <button
          className="primary"
          disabled={busy || !!bulk || (!dirty && editing && split < 1)}
          onClick={commit}
        >
          <Check />
          {split > 0 ? "Save & split" : "Save"}
        </button>
      </div>
      {draft && !dirty && (
        <details>
          <summary>
            Earlier local draft · copy changes into this revision
          </summary>
          <pre>
            {JSON.parse(draft)
              .parts.map((b: Block) => b.body)
              .join("\n")}
          </pre>
        </details>
      )}
      <input
        autoFocus={!editing}
        className="title"
        aria-label="Title"
        placeholder="Untitled"
        value={p.title}
        onFocus={() => select?.()}
        onChange={(ev) => set({ title: ev.target.value })}
      />
      {preview ? (
        composition ? (
          <SequencePreview book={data.book} p={p} />
        ) : lib ? (
          <Profile entry={p} library={library} />
        ) : story ? (
          p.parts.map((b) => (
            <section className="beatPreview" key={b.id}>
              <small>{b.cue}</small>
              <Text text={b.body} />
              <StoryContext {...{ book: data.book, p, b, jump, open }} />
            </section>
          ))
        ) : (
          <Writing p={p} library={library} />
        )
      ) : (
        <>
          <details className="metadata" open={!editing || lib}>
            <summary>
              {lib
                ? "Profile & relationships"
                : plan
                  ? "Summary & references"
                  : "Synopsis & notes"}
            </summary>
            {!lib && !plan && !initial.subject && (
              <label>
                Card format
                <select
                  aria-label="Card format"
                  value={p.kind}
                  onChange={(ev) => set({ kind: ev.target.value })}
                >
                  {cat.cards
                    .filter(
                      (k) =>
                        !["Lore", "Dossier"].includes(k) || k === initial.kind,
                    )
                    .map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                </select>
              </label>
            )}
            {readerEntry && (
              <>
                <label>
                  {p.kind === "Dossier" ? "Character" : "World entry"}
                  <select
                    value={p.subject || ""}
                    onChange={(ev) => set({ subject: ev.target.value })}
                  >
                    <option value="">Standalone card</option>
                    {library
                      .filter(
                        (x) =>
                          (x.kind === "Character") === (p.kind === "Dossier"),
                      )
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                  </select>
                </label>
                {!editing && (
                  <label>
                    Reveal after
                    <select
                      value={after}
                      onChange={(ev) => setAfter(ev.target.value)}
                    >
                      <option value="">At the end of a sequence</option>
                      {order.map((o) => (
                        <option key={o.id} value={o.id}>
                          {data.book.pages.find((x) => x.id === o.page)?.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {!lib && !plan && !editing && !after && (
              <label>
                Place inside
                <select
                  value={where}
                  onChange={(ev) => setWhere(ev.target.value)}
                >
                  <option value="">Top level</option>
                  {order.map((o) => (
                    <option key={o.id} value={o.id}>
                      {data.book.pages.find((q) => q.id === o.page)?.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {lib && (
              <>
                <div className="profileInputs">
                  {person ? (
                    <label>
                      Role
                      <input
                        value={p.profile?.role || ""}
                        onChange={(ev) =>
                          set({
                            profile: {
                              ...p.profile,
                              role: ev.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  ) : (
                    <label>
                      Era or date
                      <input
                        value={p.profile?.era || ""}
                        onChange={(ev) =>
                          set({
                            profile: { ...p.profile, era: ev.target.value },
                          })
                        }
                      />
                    </label>
                  )}
                  <label>
                    Also known as
                    <input
                      value={p.profile?.aliases || ""}
                      onChange={(ev) =>
                        set({
                          profile: {
                            ...p.profile,
                            aliases: ev.target.value,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                <Picture
                  asset={p.cover}
                  change={(cover) => set({ cover })}
                  label={person ? "Add portrait" : "Add illustration"}
                />
                {person && (
                  <label>
                    Voice
                    <textarea
                      placeholder="How they sound, phrasing, sample speech"
                      value={p.profile?.voice || ""}
                      onChange={(ev) =>
                        set({
                          profile: { ...p.profile, voice: ev.target.value },
                        })
                      }
                    />
                  </label>
                )}
              </>
            )}
            <textarea
              aria-label="Synopsis"
              placeholder={
                lib
                  ? "Overview"
                  : plan
                    ? "What changes here?"
                    : "Synopsis for the storyboard"
              }
              value={p.synopsis}
              onChange={(ev) => set({ synopsis: ev.target.value })}
            />
            {lib && (
              <details>
                <summary>
                  Scope ·{" "}
                  {p.scopes
                    .map((g) =>
                      g === "*"
                        ? "All products"
                        : g.replace("product=" + e.product, e.title),
                    )
                    .join(" or ")}
                </summary>
                <label>
                  Applies to · one group per line
                  <textarea
                    value={scopes}
                    onChange={(ev) => {
                      setScopes(ev.target.value);
                      set({ scopes: ev.target.value.split("\n") });
                    }}
                  />
                  <div className="row wrap">
                    {(!editing || initial.scopes.includes("*")) && (
                      <button
                        onClick={() => {
                          setScopes("*");
                          set({ scopes: ["*"] });
                        }}
                      >
                        Global
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setScopes("product=" + e.product);
                        set({ scopes: ["product=" + e.product] });
                      }}
                    >
                      Only {e.title}
                    </button>
                    {e.context.map((t) => (
                      <button
                        key={t}
                        onClick={() => {
                          setScopes(t);
                          set({ scopes: [t] });
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </label>
              </details>
            )}
            <details open={lib && p.links.length > 0}>
              <summary>
                {lib
                  ? "Relationships (" + p.links.length + ")"
                  : "Cover, references & notes"}
              </summary>
              {!lib && (
                <Picture
                  asset={p.cover}
                  change={(cover) => set({ cover })}
                  label="Add cover"
                />
              )}
              {!lib && (
                <label>
                  Editorial notes
                  <textarea
                    value={p.notes}
                    onChange={(ev) => set({ notes: ev.target.value })}
                  />
                </label>
              )}
              {p.links.map((l, i) => (
                <div className="relationship" key={i}>
                  <div className="row">
                    <select
                      aria-label="Relationship"
                      value={l.verb}
                      onChange={(ev) =>
                        set({
                          links: p.links.map((x, n) =>
                            n === i ? { verb: ev.target.value, target: "" } : x,
                          ),
                        })
                      }
                    >
                      {verbs.map((x) => (
                        <option key={x.name}>{x.name}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Relationship target"
                      value={l.target}
                      onChange={(ev) =>
                        set({
                          links: p.links.map((x, n) =>
                            n === i ? { ...x, target: ev.target.value } : x,
                          ),
                        })
                      }
                    >
                      <option value="">Choose entry</option>
                      {library
                        .filter((x) => {
                          const k = verbs.find(
                            (v) => v.name === l.verb,
                          )?.target;
                          return !k || k === x.kind;
                        })
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.title}
                          </option>
                        ))}
                    </select>
                    <button
                      onClick={() =>
                        set({ links: p.links.filter((_, n) => n !== i) })
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    aria-label="Relationship detail"
                    placeholder="Context or time period"
                    value={l.detail || ""}
                    onChange={(ev) =>
                      set({
                        links: p.links.map((x, n) =>
                          n === i ? { ...x, detail: ev.target.value } : x,
                        ),
                      })
                    }
                  />
                </div>
              ))}
              <button
                onClick={() =>
                  set({
                    links: [...p.links, { verb: verbs[0].name, target: "" }],
                  })
                }
              >
                <Plus />
                Relationship
              </button>
            </details>
            {lib && (
              <>
                <details>
                  <summary>Writer’s notes</summary>
                  <textarea
                    aria-label="Writer’s notes"
                    value={p.notes}
                    onChange={(ev) => set({ notes: ev.target.value })}
                  />
                </details>
                <h3>{person ? "Biography" : "Article"}</h3>
              </>
            )}
          </details>
          {source && (
            <section className="pasteBox">
              <small>
                Separate paragraphs with a blank line. Use # Heading or @Name
                (direction): speech.
              </small>
              <textarea
                rows={6}
                value={bulk}
                onChange={(ev) => setBulk(ev.target.value)}
              />
              <button onClick={paste}>Append to writing</button>
            </section>
          )}
          <div className="row tools">
            {current && (
              <>
                {kinds.length > 1 && (
                  <select
                    aria-label="Passage type"
                    value={current.kind}
                    onChange={(ev) => changeKind(ev.target.value)}
                  >
                    {kinds.map((k) => (
                      <option value={k} key={k}>
                        {names[k] || k}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  aria-label="Move up"
                  disabled={
                    group >= 0
                      ? group === 0
                      : i < 1 || (p.kind === "Experience" && i === 1)
                  }
                  onClick={() => shift(i, -1)}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label="Move down"
                  disabled={
                    group >= 0
                      ? group === boundaries.length - 1
                      : i === p.parts.length - 1
                  }
                  onClick={() => shift(i, 1)}
                >
                  <ArrowDown />
                </button>
                {editing &&
                  !lib &&
                  !plan &&
                  i > 0 &&
                  order.filter((o) => o.page === p.id).length === 1 && (
                    <button
                      aria-label="Split here"
                      title="Split here"
                      className={split === i ? "active" : ""}
                      onClick={() => setSplit(split === i ? -1 : i)}
                    >
                      <Scissors />
                    </button>
                  )}
                <button aria-label="Remove passage" onClick={remove}>
                  <Trash2 />
                </button>
              </>
            )}
            <div className="spacer" />
            {kinds.length === 1 ? (
              <button onClick={() => append(kinds[0])}>
                <Plus />
                {names[kinds[0]]}
              </button>
            ) : (
              <select
                aria-label="Add passage"
                value=""
                onChange={(ev) => append(ev.target.value, i + 1)}
              >
                <option value="" disabled>
                  + Insert
                </option>
                {kinds.map((k) => (
                  <option value={k} key={k}>
                    {names[k] || k}
                  </option>
                ))}
              </select>
            )}
          </div>
          {comic ? (
            <Writing
              p={p}
              library={library}
              select={activate}
              part={current?.id}
              region={region}
            />
          ) : (
            <div className={"writing draftPage " + p.kind}>
              {p.parts.map((b, i) => {
                const image = b.kind === "panel" || b.kind === "image";
                const line = b.kind === "line";
                const rich = [
                  "paragraph",
                  "briefing",
                  "aftermath",
                  "instruction",
                  "beat",
                  "success",
                  "failure",
                ].includes(b.kind);
                const next = () =>
                  append(
                    b.kind === "heading"
                      ? "action"
                      : b.kind === "screen"
                        ? "slot"
                        : b.kind,
                    i + 1,
                  );
                const label = "Passage " + (i + 1);
                const update = (c: Partial<Block>) => patch(i, c);
                return (
                  <section
                    key={b.id}
                    data-part={b.id}
                    className={
                      "passage " +
                      b.kind +
                      (current === b ? " marked" : "") +
                      (split === i ? " split" : "")
                    }
                    onFocus={(ev) => {
                      if (!(ev.target as Element).closest("button"))
                        activate(b);
                    }}
                    onClick={(ev) => {
                      if (!(ev.target as Element).closest("button"))
                        activate(b);
                    }}
                  >
                    {b.guard && <small className="condition">{b.guard}</small>}
                    {line && (
                      <div className="cue">
                        <select
                          aria-label="Speaker"
                          value={b.speaker}
                          onChange={(ev) => {
                            if (ev.target.value === "!new") {
                              setNewSpeaker(b.id);
                              setSpeakerName("");
                            } else {
                              setNewSpeaker("");
                              patch(i, { speaker: ev.target.value });
                            }
                          }}
                        >
                          <option value="">
                            {image ? "Caption" : "Select speaker"}
                          </option>
                          <option value="!new">+ New character</option>
                          {people.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.title}
                            </option>
                          ))}
                        </select>
                        {b.kind === "line" && (
                          <input
                            placeholder={current === b ? "(direction)" : ""}
                            aria-label="Delivery direction"
                            value={b.direction}
                            onChange={(ev) =>
                              patch(i, { direction: ev.target.value })
                            }
                          />
                        )}
                      </div>
                    )}
                    {newSpeaker === b.id && (
                      <div className="row">
                        <input
                          autoFocus
                          placeholder="Character name"
                          value={speakerName}
                          onChange={(ev) => setSpeakerName(ev.target.value)}
                        />
                        <button
                          className="subtle"
                          disabled={busy || !speakerName.trim()}
                          onClick={() => introduce(i)}
                        >
                          Add to library
                        </button>
                        <button onClick={() => setNewSpeaker("")}>
                          Cancel
                        </button>
                      </div>
                    )}

                    {image ? (
                      <PanelEditor {...{ b, people, update }} />
                    ) : b.kind === "slot" ? null : rich ? (
                      <Rich
                        key={reset}
                        value={b.body}
                        label={label}
                        change={(body) => update({ body })}
                        enter={next}
                      />
                    ) : (
                      <>
                        {!script && !line && (
                          <small>{names[b.kind] || b.kind}</small>
                        )}
                        <textarea
                          rows={1}
                          aria-label={label}
                          value={b.body}
                          placeholder={
                            line
                              ? "What do they say?"
                              : b.kind === "screen"
                                ? "Encounter name"
                                : b.kind === "heading"
                                  ? "INT. / EXT. — LOCATION — TIME"
                                  : names[b.kind] || b.kind
                          }
                          onChange={(ev) => update({ body: ev.target.value })}
                          onKeyDown={(ev) => {
                            if (
                              ev.key === "Enter" &&
                              !ev.shiftKey &&
                              !ev.nativeEvent.isComposing &&
                              (script || ev.ctrlKey || ev.metaKey)
                            ) {
                              ev.preventDefault();
                              next();
                            }
                            if (
                              script &&
                              ev.key === "Tab" &&
                              !ev.shiftKey &&
                              !b.body
                            ) {
                              ev.preventDefault();
                              const cycle = [
                                "heading",
                                "action",
                                "line",
                                "transition",
                              ];
                              changeKind(
                                cycle[
                                  (cycle.indexOf(b.kind) + 1) % cycle.length
                                ],
                              );
                            }
                          }}
                        />
                      </>
                    )}
                    {b.kind === "option" && (
                      <input
                        aria-label="Cue"
                        placeholder="Sets key=value"
                        value={b.cue}
                        onChange={(ev) => update({ cue: ev.target.value })}
                      />
                    )}
                    {b.cue && b.kind !== "option" && <small>{b.cue}</small>}
                    {(story || b.kind === "slot") && (
                      <>
                        {b.kind === "slot" && (
                          <button
                            className="sourceLabel"
                            onClick={() => activate(b)}
                          >
                            {b.destination ? "Linked writing" : "Choose source"}
                          </button>
                        )}
                        <StoryContext
                          {...{ book: data.book, p, b, jump, open }}
                        />
                      </>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          {script && (
            <small className="keyHint">
              Enter continues · Shift Enter breaks a line · Tab changes an empty
              line
            </small>
          )}
          <Properties>
            {current && (story || composition || comic) && (
              <small>
                {names[current.kind] || current.kind} · {i + 1}
              </small>
            )}
            {current && ["screen", "beat"].includes(current.kind) && (
              <label>
                {story ? "When in the story" : "Trigger or moment"}
                <input
                  aria-label="Cue"
                  value={current.cue}
                  onChange={(ev) => update({ cue: ev.target.value })}
                />
              </label>
            )}
            {story && current && p.kind !== "Event" && (
              <label>
                Event
                <select
                  aria-label="Story event"
                  value={current.event}
                  onChange={(ev) => update({ event: ev.target.value })}
                >
                  <option value="">Link event</option>
                  {data.book.pages
                    .filter((x) => x.kind === "Event")
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {current && (story || current.kind === "slot") && (
              <>
                <small>{story ? "Revealed in" : "Source"}</small>
                <SourcePicker
                  book={data.book}
                  b={current}
                  mission={mission}
                  update={update}
                />
              </>
            )}
            {current && composition && (
              <label>
                Show when
                <input
                  aria-label="Show when"
                  placeholder="key=value"
                  value={current.guard}
                  onChange={(ev) => update({ guard: ev.target.value })}
                />
              </label>
            )}
            {comic && current && (
              <PanelEditor b={current} people={people} update={update} />
            )}
            {personNow && (
              <details className="voice">
                <summary>{personNow.title} · voice & earlier lines</summary>
                {personNow.cover && <Art asset={personNow.cover} />}
                <p>{personNow.profile?.voice}</p>
                {order
                  .slice(
                    0,
                    editing
                      ? order.findIndex((o) => o.id === selected)
                      : order.length,
                  )
                  .map((o) => data.book.pages.find((x) => x.id === o.page)!)
                  .concat({ ...p, parts: p.parts.slice(0, i) })
                  .flatMap((x) =>
                    x.parts
                      .filter((b) => b.speaker === personNow.id)
                      .map((b) => ({ title: x.title, text: b.body })),
                  )
                  .slice(-5)
                  .map((x, j) => (
                    <p key={j}>
                      <small>{x.title}</small> {x.text}
                    </p>
                  ))}
              </details>
            )}
            {current && (
              <details className="annotations">
                <summary>
                  {names[current.kind] || current.kind} {i + 1} ·{" "}
                  {composition ? "References" : "Conditions & references"}
                </summary>
                {!composition && (
                  <input
                    placeholder="Show when · key=value"
                    value={current.guard}
                    onChange={(ev) => update({ guard: ev.target.value })}
                  />
                )}
                <select
                  multiple
                  aria-label="References"
                  value={current.refs}
                  onChange={(ev) =>
                    update({
                      refs: [...ev.target.selectedOptions].map((o) => o.value),
                    })
                  }
                >
                  {library.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
              </details>
            )}
          </Properties>
        </>
      )}
    </article>
  );
}
