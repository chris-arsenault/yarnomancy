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
  Trash2,
} from "lucide-react";
import { api, block, page, type Page, GUIDE } from "./model";
import { useQuery } from "@tanstack/react-query";
import { client, libraryQuery } from "./query";
import { catalogNow, store, useStudio } from "./store";
import { Ask, Glyph, Icon, Item, Pick, pop, Portrait, shut } from "./ui";
import { Plain } from "./Text";
import {
  addCard,
  getUi,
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
  const story = scenes(store.book);
  const lines = story.reduce((n, s) => n + spoken(s.card, p.id), 0);
  const used = story.filter((s) => uses(s.card, p.id)).length;
  const cat = catalogNow();
  const { state } = useStudio.getState();
  const e = state!.edition;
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
            {used === 1 ? "1 scene mentions" : used + " scenes mention"} it. The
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
          await api("write_reference", {
            page: { ...p, scopes: [...p.scopes, scopeAt(level)] },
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
type Report = {
  entry: Page;
  products: { id: string; title: string }[];
  dependencies: Page[];
  similar: Page[];
  versions: number[];
};
// Making an entry general also shares whatever the entry links to, so say so.
function Share({ p }: { p: Page }) {
  const { data: report, error } = useQuery({
    queryKey: ["canon", p.id],
    queryFn: async () => {
      await store.flush();
      return api<Report>("review_canon", { id: p.id });
    },
    staleTime: 0,
    gcTime: 0,
  });
  useEffect(() => {
    if (error) store.fail(error);
  }, [error]);
  const n = (report?.dependencies.length || 0) + 1;
  return (
    <div className="card">
      <p>
        {report?.products.length
          ? p.title +
            " will also apply to " +
            report.products
              .slice(0, 6)
              .map((x) => x.title)
              .join(", ") +
            (report.products.length > 6
              ? " and " + (report.products.length - 6) + " more"
              : "") +
            ", and to every future manuscript in any world."
          : p.title +
            " will apply to every future manuscript in any world."}{" "}
        Frozen versions stay as they are.
      </p>
      {!!report?.dependencies.length && (
        <p>
          Also shared, because it links to them:{" "}
          {report.dependencies.map((x) => x.title).join(", ")}.
        </p>
      )}
      {!!report?.similar.length && (
        <p className="warn">
          Another {p.kind.toLowerCase()} is already called{" "}
          {report.similar[0].title}.
        </p>
      )}
      <button
        className="go"
        disabled={!report}
        onClick={async (e) => {
          e.currentTarget.disabled = true;
          try {
            await store.call("promote_reference", {
              id: p.id,
              reference_version: report!.entry.version,
              versions: report!.versions,
            });
            await store.refresh();
            store.say("Now applies everywhere");
            shut();
          } catch {
            // The reason is shown in the status bar.
          }
        }}
      >
        Use {n === 1 ? "it" : "all " + n} everywhere
      </button>
    </div>
  );
}
function scopeWord(p: Page) {
  const cat = catalogNow();
  const { state } = useStudio.getState();
  const name = (t: string) => {
    const [k, v] = t.split("=");
    if (k === "product") {
      const e = cat.editions.find((x) => x.product === v);
      return "Only " + (e?.title || "another manuscript");
    }
    if (k === "world")
      return (
        "All of " +
        (cat.worlds.find((x) => x.id === v)?.title ||
          (v === state!.edition.world && state!.edition.world_title) ||
          "another world")
      );
    return "Where " + k + " is " + v;
  };
  if (p.scopes.includes("*")) return "Everywhere";
  return p.scopes.map((g) => g.split(/\s+/).map(name).join(", ")).join(" and ");
}
const setScope = (p: Page, scope: string) =>
  store.patch(
    p.id,
    (x) => ({ ...x, scopes: [scope] }),
    "Changed where " + p.title + " applies",
  );
// From a wider place, choose the one world or manuscript an entry belongs to.
function narrow(at: Element, p: Page) {
  const cat = catalogNow();
  const { state } = useStudio.getState();
  const e = state!.edition;
  const general = e.world === "general";
  pop(
    at,
    "Where this applies",
    <>
      <h4>{p.title} applies only to</h4>
      <div className="list">
        {(general
          ? cat.worlds
              .filter((w) => !w.removed)
              .map((w) => ["world=" + w.id, w.title])
          : manuscripts(cat, e.world).map((x) => [
              "product=" + x.product,
              x.title,
            ])
        ).map(([scope, title]) => (
          <Item
            key={scope}
            icon={general ? Globe : BookOpen}
            run={() => setScope(p, scope)}
          >
            {title}
          </Item>
        ))}
      </div>
    </>,
  );
}
// Where an entry applies, as one visible choice.
export function Scope({ p, readOnly }: { p: Page; readOnly: boolean }) {
  const e = useStudio().state!.edition;
  const now = levelOf(p);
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
    <div className="seg" role="group" aria-label="Where this applies">
      {now === "linked" &&
        step("linked", true, scopeWord(p), "It belongs elsewhere", () => {})}
      {!e.product &&
        step(
          "one",
          false,
          general ? "One world…" : "One manuscript…",
          "Choose where it belongs",
          (el) => narrow(el, p),
        )}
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
        (el) => pop(el, "Use everywhere", <Share p={p} />),
      )}
    </div>
  );
}
export function entryMenu(at: Element, p: Page, readOnly: boolean) {
  const e = useStudio.getState().state!.edition;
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
  const { edition } = useStudio.getState().state!;
  const copy = {
    ...p,
    id: page(p.kind).id,
    version: 0,
    title: p.title + " (" + edition.title + ")",
    scopes: ["product=" + edition.product],
    links: [
      ...p.links.filter((l) => l.verb !== "inspired by"),
      { verb: "inspired by", target: p.id },
    ],
  };
  store.edit("Copied " + p.title, { library: [copy] });
  openEntry(copy.id);
}
export function Deleted({ p, lines = 0 }: { p: Page; lines?: number }) {
  const frozen = useStudio().state!.edition.frozen;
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
  const { book, edition, findings } = state!;
  const { library } = book;
  const tones = useTones(library);
  const [query, setQuery] = useState("");
  const shelf = person ? "Cast" : "World";
  const all = onShelf(book, shelf);
  const id = person ? u.cast : u.world;
  // A deleted entry can still be opened from a line that names it.
  const p = library.find((x) => x.id === id && shelfOf(x) === shelf) || all[0];
  const readOnly = edition.frozen || !!p?.removed;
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
  const story = scenes(book);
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
    (l.text + l.card.title).toLowerCase().includes(q),
  );
  const reveals = story.filter((s) => s.card.subject === p.id);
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
          <Plain
            single
            className="soft aka"
            value={p.profile?.aliases || ""}
            label="Also known as"
            placeholder="Other names"
            readOnly={readOnly}
            change={(v) => profile("aliases", v)}
          />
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
          aria-label={person ? "Lines by scene" : "Scenes that use this"}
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
                aria-label={card.title}
                data-tip={
                  card.title +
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
      </div>
      {(reveals.length > 0 || (!readOnly && edition.product)) && (
        <section className="part">
          <h3>
            What the audience learns
            {!readOnly && (
              <Glyph
                icon={Plus}
                tip="Reveal something after a scene"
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
                    {card.title}
                  </button>
                )}
              </span>
              <Plain
                value={text}
                label={"Line in " + card.title}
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
                    "Typing in " + card.title,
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
                  tip="See it in the scene"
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
  return i > 0 ? "After " + all[i - 1].card.title : "At the start";
};
