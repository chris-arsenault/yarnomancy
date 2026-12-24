import { useEffect, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Scissors,
  Check,
  ClipboardPaste,
} from "lucide-react";
import { Modal, Picture, Rect, Art } from "./ui";
import { Profile } from "./Library";
import { Writing, names } from "./Reading";
import {
  block,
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
const common: Record<string, string[]> = {
  Scene: ["heading", "action", "line"],
  Dialogue: ["line", "action"],
  Comic: ["panel", "panel", "panel", "panel"],
  Illustration: ["image"],
  Mission: ["briefing", "objective", "instruction", "aftermath"],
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
}: {
  data: State;
  cat: Catalog;
  initial: Page;
  lib: boolean;
  selected: string;
  parent: string;
  save: Command;
  close: (saved?: boolean) => void;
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
  const [newSpeaker, setNewSpeaker] = useState("");
  const [speakerName, setSpeakerName] = useState("");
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
  function shift(i: number, d: number) {
    const list = p.parts.slice();
    const [b] = list.splice(i, 1);
    list.splice(i + d, 0, b);
    set({ parts: list });
  }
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
        people.find((x) => x.id !== copy[i - 1]?.speaker)?.id ||
        people[0]?.id ||
        "";
    copy.splice(i, 0, next);
    set({ parts: copy });
    requestAnimationFrame(() => document.getElementById(next.id)?.focus());
  }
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
      done = await save("arrange_storyboard", {
        order: insert(
          order,
          [{ ...placement(next.id), guard: place.guard }],
          place.parent,
          order[idx]?.id,
        ),
        pages: [{ ...args, parts: p.parts.slice(0, split) }, next],
      });
    } else
      done = await save("arrange_storyboard", {
        order: editing ? order : insert(order, [placement(p.id)], where),
        pages: [args],
      });
    setBusy(false);
    if (done) dismiss(true);
  }
  const verbs = cat.relations.filter((x) => !x.source || x.source === p.kind);
  return (
    <Modal
      wide
      title={(editing ? "Edit " : "New ") + p.kind.toLowerCase()}
      close={() => (dirty || bulk ? setDiscard(true) : dismiss())}
    >
      {discard ? (
        <div className="pad">
          <h2>Discard unsaved writing?</h2>
          <div className="row">
            <button onClick={() => setDiscard(false)}>Keep writing</button>
            <button className="danger" onClick={() => dismiss()}>
              Discard
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="editBody">
            <div className="row">
              <input
                autoFocus
                className="title"
                aria-label="Title"
                placeholder="Untitled"
                value={p.title}
                onChange={(ev) => set({ title: ev.target.value })}
              />
              <button className="subtle" onClick={() => setPreview(!preview)}>
                {preview ? "Write" : "Preview"}
              </button>
            </div>
            {draft && !dirty && (
              <button
                onClick={() => {
                  const recovered = JSON.parse(draft);
                  setP({ ...recovered, id: p.id, version: p.version });
                  setScopes(recovered.scopes.join("\n"));
                  setDraft(null);
                  setDirty(true);
                }}
              >
                Recover local draft
              </button>
            )}
            {preview ? (
              lib ? (
                <Profile entry={p} library={library} />
              ) : (
                <Writing p={p} library={library} />
              )
            ) : (
              <>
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
                              (x.kind === "Character") ===
                              (p.kind === "Dossier"),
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
                              {
                                data.book.pages.find((x) => x.id === o.page)
                                  ?.title
                              }
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
                {!lib && !editing && !after && (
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
                  placeholder={lib ? "Overview" : "Synopsis for the storyboard"}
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
                        <button
                          onClick={() => {
                            setScopes("*");
                            set({ scopes: ["*"] });
                          }}
                        >
                          Global
                        </button>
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
                                n === i
                                  ? { verb: ev.target.value, target: "" }
                                  : x,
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
                        links: [
                          ...p.links,
                          { verb: verbs[0].name, target: "" },
                        ],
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
                {p.parts.map((b, i) => {
                  const image = ["panel", "image"].includes(b.kind);
                  return (
                    <section
                      className={"editPart " + (split === i ? "split" : "")}
                      key={b.id}
                    >
                      <div className="row">
                        <small>{i + 1}</small>
                        <select
                          aria-label="Passage type"
                          value={b.kind}
                          onChange={(ev) => {
                            const kind = ev.target.value;
                            patch(i, {
                              kind,
                              ...(["panel", "image"].includes(kind)
                                ? {}
                                : { art: "", crop: [], caption: "" }),
                              ...(["panel", "image", "line"].includes(kind)
                                ? {}
                                : { speaker: "", direction: "" }),
                            });
                          }}
                        >
                          {cat.blocks.map((x) => (
                            <option key={x} value={x}>
                              {names[x] || x}
                            </option>
                          ))}
                        </select>
                        <div className="spacer" />
                        <button
                          aria-label="Move up"
                          disabled={!i}
                          onClick={() => shift(i, -1)}
                        >
                          <ArrowUp />
                        </button>
                        <button
                          aria-label="Move down"
                          disabled={i === p.parts.length - 1}
                          onClick={() => shift(i, 1)}
                        >
                          <ArrowDown />
                        </button>
                        {editing &&
                          !lib &&
                          i > 0 &&
                          order.filter((o) => o.page === p.id).length === 1 && (
                            <button
                              aria-label="Split here"
                              className={split === i ? "primary" : ""}
                              onClick={() => setSplit(split === i ? -1 : i)}
                            >
                              <Scissors />
                              {split === i ? "Split here" : ""}
                            </button>
                          )}
                        <button
                          aria-label="Remove passage"
                          onClick={() =>
                            set({ parts: p.parts.filter((x) => x !== b) })
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                      {image && (
                        <>
                          <Picture
                            asset={b.art}
                            change={(art) => patch(i, { art, crop: [] })}
                          />
                          <details>
                            <summary>Panel crop</summary>
                            {b.art && <Art asset={b.art} crop={b.crop} />}
                            <Rect
                              value={b.crop}
                              onChange={(crop) => patch(i, { crop })}
                            />
                          </details>
                        </>
                      )}
                      {(b.kind === "line" || image) && (
                        <div className="row">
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
                              placeholder="Delivery direction"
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
                      <textarea
                        id={b.id}
                        aria-label={"Passage " + (i + 1)}
                        rows={Math.min(
                          16,
                          Math.max(2, Math.ceil(b.body.length / 70)),
                        )}
                        placeholder={
                          image
                            ? "Visual action and illustration brief"
                            : b.kind === "line"
                              ? "What do they say?"
                              : "Write here…"
                        }
                        value={b.body}
                        onChange={(ev) => patch(i, { body: ev.target.value })}
                        onKeyDown={(ev) => {
                          if (
                            ev.key === "Enter" &&
                            (ev.ctrlKey || ev.metaKey)
                          ) {
                            ev.preventDefault();
                            append(b.kind, i + 1);
                          }
                        }}
                      />
                      {image && (
                        <textarea
                          placeholder="Lettering or caption"
                          value={b.caption}
                          onChange={(ev) =>
                            patch(i, { caption: ev.target.value })
                          }
                        />
                      )}
                      {b.kind === "option" && (
                        <input
                          placeholder="Sets key=value"
                          value={b.cue}
                          onChange={(ev) => patch(i, { cue: ev.target.value })}
                        />
                      )}
                      {b.kind === "line" && b.speaker && (
                        <details className="voice">
                          <summary>Voice & other lines</summary>
                          <p>
                            {
                              people.find((x) => x.id === b.speaker)?.profile
                                ?.voice
                            }
                          </p>
                          {data.book.pages
                            .filter((x) => x.id !== p.id)
                            .concat(p)
                            .filter((x) =>
                              x.parts.some(
                                (y) => y.speaker === b.speaker && y.id !== b.id,
                              ),
                            )
                            .map((x) => (
                              <div key={x.id}>
                                <small>{x.title}</small>
                                {x.parts
                                  .filter(
                                    (y) =>
                                      y.speaker === b.speaker && y.id !== b.id,
                                  )
                                  .map((y) => (
                                    <p key={y.id}>{y.caption || y.body}</p>
                                  ))}
                              </div>
                            ))}
                        </details>
                      )}
                      <details>
                        <summary>
                          Conditions & library references {b.guard}
                        </summary>
                        <input
                          placeholder="Show when · key=value"
                          value={b.guard}
                          onChange={(ev) =>
                            patch(i, { guard: ev.target.value })
                          }
                        />
                        <select
                          multiple
                          aria-label="References"
                          value={b.refs}
                          onChange={(ev) =>
                            patch(i, {
                              refs: [...ev.target.selectedOptions].map(
                                (o) => o.value,
                              ),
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
                    </section>
                  );
                })}
                {source && (
                  <section>
                    <small>
                      Separate paragraphs with a blank line. Use # Heading or
                      @Name (direction): speech.
                    </small>
                    <textarea
                      rows={7}
                      value={bulk}
                      onChange={(ev) => setBulk(ev.target.value)}
                    />
                    <button onClick={paste}>Append to writing</button>
                  </section>
                )}
              </>
            )}
          </div>
          <footer>
            {!preview && (
              <>
                <select
                  aria-label="Add passage"
                  value=""
                  onChange={(ev) => append(ev.target.value)}
                >
                  <option value="" disabled>
                    + Add passage
                  </option>
                  {cat.blocks.map((k) => (
                    <option key={k} value={k}>
                      {names[k] || k}
                    </option>
                  ))}
                </select>
                <button onClick={() => append("line")}>+ Line</button>
                <button onClick={() => setSource(!source)}>
                  <ClipboardPaste />
                  Paste
                </button>
              </>
            )}
            <div className="spacer" />
            <button
              className="primary"
              disabled={busy || !!bulk}
              onClick={commit}
            >
              <Check />
              {split > 0 ? "Save & split" : "Save"}
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}
