import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Copy,
  Ellipsis,
  EyeOff,
  Globe,
  MessageCircle,
  MessageSquare,
  Pencil,
  Plus,
  StickyNote,
  Tags,
  Trash2,
} from "lucide-react";
import { api, toWire, block, page, type Page, GUIDE } from "./model";

import { client, fetchPages, libraryQuery } from "./query";
import { catalogNow, store, useHydrate, useStudio } from "./store";
import { Ask, Glyph, Icon, Item, Pick, pop, Portrait, shut } from "./ui";
import { Plain } from "./Text";
import {
  nameOf,
  addCard,
  fill,
  getUi,
  isReveal,
  jump,
  live,
  newEntry,
  openEntry,
  openFinding,
  pickScene,
  scenes,
  setUi,
  spoken,
  uses,
  useTones,
  useUi,
  levelFor,
  levelName,
  type Level,
  scopeAt,
  levelOf,
  onShelf,
  shelfOf,
  type Shelf,
} from "./studio";
import { manuscripts } from "./Where";
import { Passage, startComment } from "./Passage";
import { Compose, StateIcon, Thread } from "./Comments";
import { Importance } from "./Importance";

export function addEntry(
  at: Element,
  person: boolean,
  level = levelFor(person ? "Character" : ""),
) {
  if (person)
    return pop(
      at,
      "New character",
      <>
        <h4>Add to: {levelName(level)}</h4>
        <Ask
          label="Character’s name"
          go="Add"
          done={(title) => create("Character", title, level)}
        />
        <hr />
        <Item icon={Globe} run={() => void borrow(at, "Cast", level)}>
          From another world or manuscript…
        </Item>
      </>,
    );
  const kinds = catalogNow().kinds.filter(
    (k) => !["Character", "World", GUIDE].includes(k),
  );
  pop(
    at,
    "Add lore",
    <>
      <h4>Add to: {levelName(level)}</h4>
      <div className="list">
        {kinds.map((k) => (
          <Item
            key={k}
            mark={<Icon kind={k} />}
            run={() =>
              pop(
                at,
                "New " + k.toLowerCase(),
                <Ask
                  label={k + " name"}
                  go="Add"
                  done={(t) => create(k, t, level)}
                />,
              )
            }
          >
            {k}
          </Item>
        ))}
      </div>
      <hr />
      <Item
        icon={Pencil}
        run={() =>
          pop(
            at,
            "New kind of entry",
            <Ask
              label="New kind, such as Vessel"
              go="Next"
              done={async (kind) => {
                await store.call("define_kind", { name: kind }).then(
                  async () => {
                    await store.catalog();
                    pop(
                      at,
                      "New " + kind,
                      <Ask
                        label={kind + " name"}
                        go="Add"
                        done={(t) => create(kind, t, level)}
                      />,
                    );
                  },
                  () => {},
                );
              }}
            />,
          )
        }
      >
        Another kind…
      </Item>
      <Item icon={Globe} run={() => void borrow(at, "World", level)}>
        From another world or manuscript…
      </Item>
    </>,
  );
}
function create(kind: string, title: string, level: Level) {
  const p = newEntry(kind, title, level);
  store.edit("Added " + title, { library: [p] });
  openEntry(p.id);
}
const restoreEntry = (p: Page) =>
  store.patch(p.id, (x) => ({ ...x, removed: false }), "Restored " + p.title);
// Say what else a delete touches. When nothing else is involved, just do it.
export function removeEntry(at: Element, p: Page) {
  const story = scenes(store.book, true);
  const lines = story.reduce((n, s) => n + spoken(s.card, p.id), 0);
  const used = story.filter((s) => uses(s.card, p.id)).length;
  const cat = catalogNow();
  const { state } = useStudio.getState();
  const e = state!.selection;
  const level = levelOf(p);
  const others = manuscripts(cat, e.world).some((x) => x.product !== e.product);
  const shared =
    level === "general"
      ? "It also disappears from every other world."
      : level === "world" && others
        ? "It also disappears from the other manuscripts in " +
          e.world_title +
          "."
        : level === "linked"
          ? "It also disappears from where it belongs: " + scopeWord(p) + "."
          : "";
  const drop = () => {
    store.patch(p.id, (x) => ({ ...x, removed: true }), "Deleted " + p.title);
    setUi({ cast: "", world: "", guide: "" });
  };
  if (!used && !lines && !shared) return drop();
  pop(
    at,
    "Delete " + p.title,
    <div className="card">
      {lines > 0 ? (
        <p>
          {lines === 1 ? "1 line stays" : lines + " lines stay"} in the
          manuscript, still under this name.
        </p>
      ) : (
        used > 0 && (
          <p>
            {used === 1 ? "1 page mentions" : used + " pages mention"} it. The
            writing stays as it is.
          </p>
        )
      )}
      {shared && <p>{shared}</p>}
      <button
        className="go bad"
        data-first
        onClick={() => {
          shut();
          drop();
        }}
      >
        Delete {p.title}
      </button>
    </div>,
  );
}
export async function borrow(at: Element, shelf: Shelf, level: Level) {
  const all = await client.fetchQuery(libraryQuery).catch((x) => {
    store.fail(x);
    return [];
  });
  const mine = store.book.library;
  pop(
    at,
    "From another world or manuscript",
    <Pick
      label="Find an entry"
      items={all.filter(
        (p) => shelfOf(p) === shelf && !mine.some((x) => x.id === p.id),
      )}
      text={(p) => p.title}
      row={(p) => ({
        mark: <Icon kind={p.kind} />,
        note: scopeWord(p),
      })}
      choose={async (p) => {
        try {
          const fetched = await fetchPages(undefined, false, [p.id]);
          const full = fetched.library[0] || p;
          await api("write_reference", {
            page: toWire({
              ...full,
              scopes:
                level === "general" ? ["*"] : [...full.scopes, scopeAt(level)],
            }),
          });
          await store.refresh();
          openEntry(p.id);
        } catch (x) {
          store.fail(x);
        }
      }}
    />,
  );
}
function shareEverywhere(at: Element, p: Page) {
  pop(
    at,
    "Use everywhere",
    <div className="card">
      <p>
        {p.title} will apply to every manuscript. Linked entries keep their own
        scope.
      </p>
      <button
        className="go"
        onClick={() => {
          setScope(p, "*");
          shut();
        }}
      >
        Use everywhere
      </button>
    </div>,
  );
}
function scopeWord(p: Page) {
  const cat = catalogNow();
  const { state } = useStudio.getState();
  const name = (t: string) => {
    const [k, v] = t.split("=");
    if (k === "product") {
      const e = cat.editions.find((x) => x.product === v);
      return e?.title || "another manuscript";
    }
    if (k === "world")
      return (
        "All of " +
        (cat.worlds.find((x) => x.id === v)?.title ||
          (v === state!.selection.world && state!.selection.world_title) ||
          "another world")
      );
    return t;
  };
  if (p.scopes.includes("*")) return "Everywhere";
  return p.scopes.map(name).join(" and ") || "Unassigned";
}
const setScope = (p: Page, ...scopes: string[]) =>
  store.patch(
    p.id,
    (x) => ({ ...x, scopes }),
    "Changed where " + p.title + " applies",
  );
function Destinations({ p }: { p: Page }) {
  const cat = catalogNow();
  const [chosen, setChosen] = useState(p.scopes.filter((s) => s !== "*"));
  const options = new Map(
    cat.worlds
      .filter((w) => !w.removed)
      .map((w) => ["world=" + w.id, "All of " + w.title]),
  );
  for (const m of manuscripts(cat))
    options.set("product=" + m.product, m.title + " · " + m.world_title);
  for (const scope of chosen)
    if (!options.has(scope))
      options.set(scope, scopeWord({ ...p, scopes: [scope] }));
  return (
    <div className="card">
      <p>
        Choose the worlds and manuscripts that share {p.title}. Linked entries
        keep their own scopes.
      </p>
      <div className="list destinations">
        {[...options].map(([scope, label]) => (
          <label key={scope}>
            <input
              type="checkbox"
              checked={chosen.includes(scope)}
              onChange={(e) =>
                setChosen(
                  e.target.checked
                    ? [...chosen, scope]
                    : chosen.filter((x) => x !== scope),
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      <button
        className="go"
        disabled={!chosen.length}
        onClick={() => {
          setScope(p, ...chosen);
          shut();
        }}
      >
        Apply
      </button>
    </div>
  );
}
export function Scope({ p, readOnly }: { p: Page; readOnly: boolean }) {
  const e = useStudio().state!.selection;
  const now = p.scopes.length > 1 ? "several" : levelOf(p);
  const step = (
    key: string,
    on: boolean,
    text: string,
    tip: string,
    run: (el: Element) => void,
  ) => (
    <button
      key={key}
      aria-pressed={on}
      data-tip={tip}
      disabled={readOnly}
      onClick={(ev) => !on && run(ev.currentTarget)}
    >
      {text}
    </button>
  );
  const general = e.world === "general";
  return (
    <div className="used">
      <span>Used in</span>
      <div className="seg" role="group" aria-label="Where this applies">
        {e.product &&
          step(
            "manuscript",
            now === "manuscript",
            "This manuscript",
            "Only " + e.title,
            () => setScope(p, "product=" + e.product),
          )}
        {!general &&
          step(
            "world",
            now === "world",
            "This world",
            "Every manuscript in " + e.world_title,
            () => setScope(p, "world=" + e.world),
          )}
        {step(
          "general",
          now === "general",
          "Everywhere",
          "Every manuscript in every world",
          (el) => shareEverywhere(el, p),
        )}
        <button
          disabled={readOnly}
          data-tip={scopeWord(p)}
          aria-pressed={now === "several" || now === "linked"}
          onClick={(e) =>
            pop(e.currentTarget, "Where this applies", <Destinations p={p} />)
          }
        >
          {now === "several"
            ? p.scopes.length + " scopes…"
            : now === "linked"
              ? scopeWord(p) + "…"
              : "Choose…"}
        </button>
      </div>
    </div>
  );
}
export function entryMenu(at: Element, p: Page, readOnly: boolean) {
  const e = useStudio.getState().state!.selection;
  pop(
    at,
    "Entry actions",
    <>
      <Item
        icon={StickyNote}
        run={() => pop(at, "Notes", <Notes id={p.id} readOnly={readOnly} />)}
      >
        {p.notes ? "Notes…" : "Add notes…"}
      </Item>
      {!readOnly && p.kind !== GUIDE && !p.profile?.aliases && (
        <Item
          icon={Tags}
          tip="So lines and searches that use another name find this entry"
          run={() => fill("aka-" + p.id)}
        >
          Add other names
        </Item>
      )}
      {e.product && (
        <Item icon={MessageSquare} run={() => startComment({ page: p.id })}>
          Comment
        </Item>
      )}
      {!readOnly && e.product && (
        <Item icon={Copy} run={() => separate(p)}>
          Make a separate version for {e.title}
        </Item>
      )}
      {!readOnly && (
        <>
          <hr />
          <Item icon={Trash2} bad run={() => removeEntry(at, p)}>
            Delete {p.title}
          </Item>
        </>
      )}
    </>,
  );
}
function separate(p: Page) {
  void store.hydrate([p.id]).then(() => {
    const full = store.page(p.id) || p;
    const { selection: edition } = useStudio.getState().state!;
    const copy = {
      ...full,
      id: page(full.kind).id,
      version: 0,
      title: full.title + " (" + edition.title + ")",
      scopes: ["product=" + edition.product],
      links: [
        ...full.links.filter((l) => l.verb !== "inspired by"),
        { verb: "inspired by", target: full.id },
      ],
    };
    store.edit("Copied " + full.title, { library: [copy] });
    openEntry(copy.id);
  });
}
export function Deleted({ p, lines = 0 }: { p: Page; lines?: number }) {
  const frozen = useStudio().state!.selection.frozen;
  if (!p.removed) return null;
  return (
    <div className="clash" role="status">
      <span>
        {p.title} was deleted.
        {lines > 0 && " The lines below keep this name."}
      </span>
      {!frozen && <button onClick={() => restoreEntry(p)}>Restore</button>}
    </div>
  );
}
function relate(at: Element, p: Page, old?: { verb: string; target: string }) {
  const verbs = catalogNow().relations.filter(
    (r) => !r.source || r.source === p.kind,
  );
  const write = (verb: string, target: string) =>
    store.patch(
      p.id,
      (x) => {
        const was =
          old &&
          x.links.find((l) => l.verb === old.verb && l.target === old.target);
        const links = x.links.filter(
          (l) => l !== was && !(l.verb === verb && l.target === target),
        );
        return {
          ...x,
          links: [...links, { verb, target, detail: was?.detail || "" }],
        };
      },
      old ? "Changed a relationship" : "Added a relationship",
    );
  const target = (r: (typeof verbs)[number]) =>
    pop(
      at,
      r.name,
      <>
        <h4>
          {p.title} {r.name}…
        </h4>
        <Pick
          label="Find an entry"
          items={store.book.library.filter(
            (x) =>
              x.id !== p.id && !x.removed && (!r.target || r.target === x.kind),
          )}
          text={(x) => x.title}
          row={(x) => ({
            mark: <Icon kind={x.kind} />,
            on: x.id === old?.target,
          })}
          choose={(x) => write(r.name, x.id)}
        />
      </>,
    );
  pop(
    at,
    "Relationship",
    <>
      <h4>{p.title}…</h4>
      <div className="list">
        {verbs.map((r) => (
          <Item key={r.name} on={r.name === old?.verb} run={() => target(r)}>
            {r.name}
          </Item>
        ))}
      </div>
      <hr />
      <Ask
        label="Another relationship"
        go="Next"
        done={(name) =>
          void store.call("define_relationship", { name }).then(
            async () => {
              await store.catalog();
              target({ name, source: null, target: null });
            },
            () => {},
          )
        }
      />
    </>,
  );
}
function Bond({
  p,
  other,
  verb,
  detail,
  outgoing,
  readOnly,
}: {
  p: Page;
  other: Page;
  verb: string;
  detail?: string;
  outgoing: boolean;
  readOnly: boolean;
}) {
  const link = { verb, target: other.id };
  const menu = (el: Element) =>
    readOnly || !outgoing
      ? openEntry(other.id)
      : pop(
          el,
          "Relationship",
          <>
            <Item icon={ArrowRight} run={() => openEntry(other.id)}>
              Open {other.title}
            </Item>
            <Item icon={Pencil} run={() => relate(el, p, link)}>
              Change relationship…
            </Item>
            <Item
              icon={MessageCircle}
              run={() =>
                pop(
                  el,
                  "What to know about it",
                  <Ask
                    label="What to know about it"
                    start={detail}
                    go="Set"
                    done={(d) =>
                      store.patch(
                        p.id,
                        (x) => ({
                          ...x,
                          links: x.links.map((l) =>
                            l.verb === verb && l.target === other.id
                              ? { ...l, detail: d }
                              : l,
                          ),
                        }),
                        "Changed a relationship",
                      )
                    }
                  />,
                )
              }
            >
              {detail ? "Change detail…" : "Add detail…"}
            </Item>
            <hr />
            <Item
              icon={Trash2}
              bad
              run={() =>
                store.patch(
                  p.id,
                  (x) => ({
                    ...x,
                    links: x.links.filter(
                      (l) => !(l.verb === verb && l.target === other.id),
                    ),
                  }),
                  "Removed a relationship",
                )
              }
            >
              Remove
            </Item>
          </>,
        );
  return (
    <button
      onClick={(e) => menu(e.currentTarget)}
      data-tip={detail || undefined}
    >
      <em>{outgoing ? verb : ""}</em>
      <span>
        {other.title}
        {!outgoing && (
          <em>
            {" "}
            {verb} {p.title}
          </em>
        )}
        {detail && <small>{detail}</small>}
      </span>
    </button>
  );
}
function Notes({ id, readOnly }: { id: string; readOnly: boolean }) {
  useStudio();
  useHydrate([id]);
  const p = store.page(id);
  return (
    <div className="card">
      <label>
        Notes
        <Plain
          value={p?.notes || ""}
          label="Notes"
          placeholder="Only writers see these"
          readOnly={readOnly}
          change={(notes) =>
            store.patch(id, (x) => ({ ...x, notes }), "Typing notes", id + "n")
          }
        />
      </label>
    </div>
  );
}
export function Entry({ person }: { person: boolean }) {
  const { state, conflicts } = useStudio();
  const u = useUi();
  const { book, selection: edition, findings } = state!;
  const { library } = book;
  const tones = useTones(library);
  const [query, setQuery] = useState("");
  const shelf = person ? "Cast" : "World";
  const all = onShelf(book, shelf);
  const id = person ? u.cast : u.world;
  // A deleted entry can still be opened from a line that names it.
  const p = library.find((x) => x.id === id && shelfOf(x) === shelf) || all[0];
  const readOnly = edition.frozen || !!p?.removed;
  const story = scenes(book, true).filter(
    ({ place }) => place.mode !== "unplaced",
  );
  const reveals = p ? story.filter((s) => s.card.subject === p.id) : [];
  const speakingIds =
    p && person
      ? story.filter((s) => spoken(s.card, p.id) > 0).map((s) => s.card.id)
      : [];
  useHydrate(p ? [p.id, ...reveals.map((r) => r.card.id), ...speakingIds] : []);
  useEffect(() => setQuery(""), [p?.id]);
  if (!p)
    return (
      <div className="blank">
        <h2>{person ? "Who’s in this?" : "What’s out there?"}</h2>
        <p>
          {person
            ? "Add someone here, or name a new speaker while you write."
            : "Places, factions, objects and lore live here."}
        </p>
        {!readOnly && (
          <button
            className="go"
            onClick={(e) => addEntry(e.currentTarget, person)}
          >
            {person ? "Add a character" : "Add lore"}
          </button>
        )}
      </div>
    );
  const patch = (change: Partial<Page>, label: string, key: string) =>
    store.patch(p.id, (x) => ({ ...x, ...change }), label, p.id + key);
  const profile = (k: "role" | "voice" | "aliases" | "era", v: string) =>
    store.patch(
      p.id,
      (x) => ({
        ...x,
        profile: {
          aliases: "",
          role: "",
          voice: "",
          era: "",
          ...x.profile,
          [k]: v,
        },
      }),
      "Typing in " + p.title,
      p.id + k,
    );
  const heard = Math.max(1, ...story.map((s) => spoken(s.card, p.id)));
  const lines = story.flatMap(({ place, card }) =>
    card.parts.flatMap((b) => [
      ...(b.speaker === p.id ? [{ place, card, b, n: -1, text: b.body }] : []),
      ...b.balloons.flatMap((l, n) =>
        l.speaker === p.id ? [{ place, card, b, n, text: l.body }] : [],
      ),
    ]),
  );
  const q = query.toLowerCase();
  const found = lines.filter((l) =>
    (l.text + nameOf(l.card)).toLowerCase().includes(q),
  );
  const bonds = [
    ...p.links.flatMap((l) => {
      const other = library.find((x) => x.id === l.target);
      return other && !other.removed ? [{ ...l, other, outgoing: true }] : [];
    }),
    ...library.flatMap((x) =>
      x.links
        .filter((l) => l.target === p.id && x.id !== p.id && !x.removed)
        .map((l) => ({ ...l, other: x, outgoing: false })),
    ),
  ];
  const notes = findings.filter(
    (f) => f.page === p.id && (live(f) || f.id === u.comment),
  );
  const talk = new Set(
    findings.filter((f) => live(f) && f.part).map((f) => f.part),
  );
  const reveal = (at: Element) =>
    pickScene(at, "Tell the audience after", (o) => {
      addCard(
        person ? "Dossier" : "Lore",
        { after: o.id },
        {
          title: "About " + p.title,
          subject: p.id,
          parts: [block("paragraph")],
        },
      );
      jump(getUi().place);
    });
  return (
    <div className="ct">
      <Deleted p={p} lines={lines.length} />
      <div className="id">
        <Portrait
          asset={p.cover}
          letter={p.title.slice(0, 1)}
          change={
            readOnly
              ? undefined
              : (cover) =>
                  store.patch(
                    p.id,
                    (x) => ({ ...x, cover }),
                    "Changed the picture",
                  )
          }
        />
        <div>
          <div className="hd">
            <h1>
              <Plain
                single
                value={p.title}
                label="Name"
                onward
                owner={"name-" + p.id}
                readOnly={readOnly}
                change={(title) => patch({ title }, "Renamed an entry", "t")}
              />
            </h1>
            {p.notes && (
              <Glyph
                icon={StickyNote}
                tip="Notes"
                className="has"
                run={(el) =>
                  pop(el, "Notes", <Notes id={p.id} readOnly={readOnly} />)
                }
              />
            )}
            <Glyph
              icon={Ellipsis}
              tip="Entry actions"
              run={(el) => entryMenu(el, p, readOnly)}
            />
          </div>
          <Scope p={p} readOnly={readOnly} />
          {person && <Importance p={p} readOnly={readOnly} />}
          <Plain
            single
            value={(person ? p.profile?.role : p.profile?.era) || ""}
            label={person ? "Role" : "When"}
            className="soft"
            placeholder={person ? "Role in the story" : "When it is, or was"}
            readOnly={readOnly}
            change={(v) => profile(person ? "role" : "era", v)}
          />
          <Plain
            value={p.synopsis}
            label="In a line"
            placeholder={
              person ? "Who they are, in a line" : "What it is, in a line"
            }
            readOnly={readOnly}
            change={(synopsis) =>
              patch({ synopsis }, "Typing in " + p.title, "s")
            }
          />
          {person && (
            <Plain
              className="voice"
              value={p.profile?.voice || ""}
              label="Voice"
              placeholder="How they talk"
              readOnly={readOnly}
              change={(v) => profile("voice", v)}
            />
          )}
          {(p.profile?.aliases || u.filling === "aka-" + p.id) && (
            <Plain
              single
              owner={"aka-" + p.id}
              className="soft aka"
              value={p.profile?.aliases || ""}
              label="Also known as"
              placeholder="Other names"
              readOnly={readOnly}
              change={(v) => profile("aliases", v)}
            />
          )}
          {(catalogNow().kind_fields?.[p.kind]?.length ?? 0) > 0 && (
            <div className="page-fields">
              {catalogNow().kind_fields![p.kind].map((label) => (
                <label key={label}>
                  {label}
                  <input
                    readOnly={readOnly}
                    value={p.fields?.[label] ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      const fields = { ...p.fields, [label]: value };
                      if (!value) delete fields[label];
                      patch({ fields }, "Edited " + label, "f" + label);
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          {(p.kind === "Era" || p.time) && (
            <div className="page-fields">
              <label>
                Era order
                <input
                  type="number"
                  readOnly={readOnly}
                  value={p.time?.order ?? ""}
                  placeholder="0"
                  onChange={(e) => {
                    const order =
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value);
                    patch(
                      { time: { ...p.time, order } },
                      "Changed chronology order",
                      "to",
                    );
                  }}
                />
              </label>
              <label>
                End
                <input
                  type="number"
                  readOnly={readOnly}
                  value={p.time?.end ?? ""}
                  placeholder="Optional"
                  onChange={(e) => {
                    const end =
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value);
                    patch(
                      { time: { ...p.time, end } },
                      "Changed chronology end",
                      "te",
                    );
                  }}
                />
              </label>
            </div>
          )}
        </div>
        <div className="rel">
          {bonds.map((l, i) => (
            <Bond
              key={i}
              p={p}
              other={l.other}
              verb={l.verb}
              detail={l.detail}
              outgoing={l.outgoing}
              readOnly={readOnly}
            />
          ))}
          <div className="row">
            {!readOnly && (
              <button
                className="quiet"
                onClick={(e) => relate(e.currentTarget, p)}
              >
                <Plus aria-hidden />
                Relationship
              </button>
            )}
          </div>
        </div>
      </div>
      {(notes.length > 0 || u.draft?.page === p.id) && (
        <div className="inline">
          {notes.map((f) => (
            <Thread key={f.id} f={f} on={f.id === u.comment} />
          ))}
          {u.draft?.page === p.id && <Compose p={p} />}
        </div>
      )}
      {story.length > 2 && story.some((s) => uses(s.card, p.id)) && (
        <div
          className="strip"
          role="group"
          aria-label={person ? "Lines by page" : "Pages that use this"}
          style={{ color: tones[p.id] || "#2b7a6b" }}
        >
          <b>Appears in</b>
          {story.map(({ place, card }) => {
            const n = person ? spoken(card, p.id) : 0;
            const here = uses(card, p.id);
            const h = n ? 4 + (n / heard) * 12 : here ? (person ? 3 : 12) : 0;
            return (
              <button
                key={place.id}
                aria-label={nameOf(card)}
                data-tip={
                  nameOf(card) +
                  (n
                    ? ", " + n + (n === 1 ? " line" : " lines")
                    : here
                      ? ""
                      : " (not in it)")
                }
                onClick={() => jump(place.id)}
              >
                <i style={{ height: h }} />
              </button>
            );
          })}
        </div>
      )}
      <div className="article">
        {p.loaded === false ? (
          <p className="none">Loading…</p>
        ) : (
          <>
            {p.parts.map((b) => (
              <Passage
                key={b.id}
                {...{ p, b, library, tones, readOnly }}
                conflict={conflicts[b.id]}
              />
            ))}
            {!p.parts.length && !readOnly && (
              <button
                className="quiet"
                onClick={() =>
                  store.patch(
                    p.id,
                    (x) => ({ ...x, parts: [block("paragraph")] }),
                    "Started an article",
                  )
                }
              >
                <Plus aria-hidden />
                {person ? "Write their background" : "Write about it"}
              </button>
            )}
          </>
        )}
      </div>
      {(reveals.length > 0 || (!readOnly && edition.product)) && (
        <section className="part">
          <h3>
            What the audience learns
            {!readOnly && (
              <Glyph
                icon={Plus}
                tip="Reveal something after a page"
                run={reveal}
              />
            )}
          </h3>
          {reveals.map(({ place, card }) => (
            <button
              key={place.id}
              className="ln"
              onClick={() => jump(place.id)}
            >
              <span>{after(place.id)}</span>
              <div>
                {card.parts.map((b) => b.body).join(" ") ||
                  "Nothing written yet"}
              </div>
            </button>
          ))}
        </section>
      )}
      {person && edition.product && (
        <section className="part">
          <h3>
            {lines.length} {lines.length === 1 ? "line" : "lines"}
            {lines.length > 8 && (
              <input
                type="search"
                aria-label={"Search " + p.title + "’s lines"}
                placeholder="Search lines"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </h3>
          {found.map(({ place, card, b, n, text }, i) => (
            <div className="ln" key={place.id + b.id + n}>
              <span>
                {(i === 0 || found[i - 1].place !== place) && (
                  <button className="link" onClick={() => jump(place.id, b.id)}>
                    {place.game?.banter
                      ? "Banter · "
                      : place.mode === "unordered"
                        ? "Find · "
                        : ""}
                    {nameOf(card)}
                  </button>
                )}
              </span>
              <Plain
                value={text}
                label={"Line in " + nameOf(card)}
                readOnly={readOnly}
                owner={b.id}
                change={(v) =>
                  store.part(
                    card.id,
                    b.id,
                    n < 0
                      ? { body: v }
                      : {
                          balloons: b.balloons.map((l, j) =>
                            j === n ? { ...l, body: v } : l,
                          ),
                        },
                    "Typing in " + nameOf(card),
                    b.id,
                  )
                }
              />
              <span className="do">
                {talk.has(b.id) && (
                  <button
                    className="g"
                    aria-label="Open comment"
                    data-tip="Open comment"
                    onClick={() =>
                      openFinding(
                        findings.find((f) => live(f) && f.part === b.id)!,
                      )
                    }
                  >
                    <StateIcon status="open" />
                  </button>
                )}
                <Glyph
                  className="hov"
                  icon={BookOpen}
                  tip="See it on the page"
                  run={() => jump(place.id, b.id)}
                />
                <Glyph
                  className="hov"
                  icon={MessageSquare}
                  tip="Comment"
                  run={() => {
                    jump(place.id, b.id);
                    setUi({
                      draft: { page: card.id, place: place.id, part: b.id },
                      comment: "",
                    });
                  }}
                />
              </span>
            </div>
          ))}
          {!found.length && !!lines.length && (
            <p className="none">
              <EyeOff aria-hidden /> No lines match.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
const after = (place: string) => {
  const all = scenes(store.book);
  const i = all.findIndex((s) => s.place.id === place);
  if (i < 0) return "Found as a discovery";
  // Another reveal says nothing about where the story has got to.
  const before = all.slice(0, i).findLast((s) => !isReveal(s.card));
  return before ? "After “" + nameOf(before.card) + "”" : "At the start";
};
