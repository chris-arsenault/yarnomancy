import { useState } from "react";
import { AudioLines, NotebookText } from "lucide-react";
import { ordered, upload, insert, type Place, type Page } from "./model";
import { store, catalogNow } from "./store";
import { Plain } from "./Text";
import { Icon, Item, Pick, pop, shut, Recording } from "./ui";
import { fieldsOf, isReveal, jump, layoutOf, name, useUi } from "./studio";

export function Placement({ place }: { place: Place }) {
  const { order, pages } = store.book;
  const [mode, setMode] = useState(place.mode || "ordered");
  const [parent, setParent] = useState(place.parent);
  const targets = order.filter((o) => ordered(o) && o.id !== place.id);
  const blocked =
    order.some((o) => o.parent === place.id) ||
    pages.some((p) =>
      p.parts.some((b) => b.kind === "slot" && b.destination === place.id),
    );
  return (
    <form
      className="kind-form"
      onSubmit={(e) => {
        e.preventDefault();
        const val = (k: string) =>
          String(new FormData(e.currentTarget).get(k) ?? "").trim();
        const next = {
          ...place,
          game: {
            ...place.game,
            anywhere: mode === "unordered" && !parent,
            banter: mode === "unordered" && val("banter") === "on",
            after: val("after"),
            site: val("site"),
            key: val("key"),
            title: val("title"),
            location: val("location"),
          },
          mode,
          parent: mode === "unplaced" ? "" : parent,
        };
        const rest = order.filter((o) => o.id !== place.id);
        const moved =
          ordered(next) !== ordered(place) || next.parent !== place.parent;
        store.edit("Changed placement", {
          order: !moved
            ? order.map((o) => (o.id === place.id ? next : o))
            : ordered(next)
              ? insert(rest, [next], next.parent)
              : [...rest, next],
        });
        shut();
        jump(place.id);
      }}
    >
      <label>
        Placement
        <select
          disabled={blocked}
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="ordered">In story order</option>
          <option value="unordered">Discovery, found by exploring</option>
          <option value="unplaced">Unplaced, not in the story yet</option>
        </select>
      </label>
      {blocked ? (
        <small>
          Other pages sit inside or link to this one. Move them first.
        </small>
      ) : (
        mode !== "unplaced" && (
          <label>
            Inside
            <select value={parent} onChange={(e) => setParent(e.target.value)}>
              <option value="">
                {mode === "ordered" ? "Top level" : "Anywhere"}
              </option>
              {targets.map((o) => (
                <option key={o.id} value={o.id}>
                  {name(o)}
                </option>
              ))}
            </select>
          </label>
        )
      )}
      {mode === "unordered" && (
        <>
          {store.page(place.page)?.kind === "Dialogue" && (
            <label>
              <input
                name="banter"
                type="checkbox"
                defaultChecked={place.game?.banter}
              />
              Play as banter
            </label>
          )}
          <label>
            Spot on the game map
            <input name="site" defaultValue={place.game?.site} />
            <small>The game’s name for the one place it can be found.</small>
          </label>
        </>
      )}
      <details>
        <summary>Game settings</summary>
        <small>Only needed when a game plays this story.</small>
        <label>
          Available after level
          <input name="after" defaultValue={place.game?.after} />
          <small>The game’s name for a level to finish first.</small>
        </label>

        <label>
          Name in the game’s code
          <input name="key" defaultValue={place.game?.key} />
          <small>How the game refers to this page.</small>
        </label>
        <label>
          Title players see
          <input
            name="title"
            defaultValue={place.game?.title}
            placeholder={name(place)}
          />
        </label>
        <label>
          Location players see
          <input name="location" defaultValue={place.game?.location} />
        </label>
      </details>
      <button>Apply placement</button>
    </form>
  );
}

const purposes = [
  ["wants", "Who wants what", "Who wants what from whom?"],
  ["obstacle", "In the way", "What makes it hard?"],
  ["change", "What changes", "What is different at the end?"],
] as const;
const purposeful = [
  "Scene",
  "Dialogue",
  "Comic",
  "Mission",
  "Mission briefing",
  "Choice",
];
const written = (p: Page) => Object.values(p.purpose || {}).some(Boolean);
export const lacksPurpose = (p: Page) =>
  purposeful.includes(layoutOf(p.kind)) && !written(p);
export const placementMenu = (at: Spot, place: Place) =>
  pop(at, "Page placement", <Placement place={place} />);
// Where a page sits, when that is not simply its turn in the story.
function whereabouts(place: Place) {
  if (ordered(place)) return "";
  if (place.mode === "unplaced") return "Unplaced";
  const parent = store.book.order.find((o) => o.id === place.parent);
  return (
    (place.game?.banter ? "Banter" : "Discovery") +
    (parent ? " in " + name(parent) : ", anywhere")
  );
}
function ScenePurpose({ p, readOnly }: { p: Page; readOnly: boolean }) {
  const now = p.purpose || { wants: "", obstacle: "", change: "" };
  return (
    <div className="page-fields purpose">
      {purposes.map(([key, label, hint]) => (
        <label key={key}>
          {label}
          <Plain
            value={now[key]}
            label={label}
            owner={"purpose-" + key + "-" + p.id}
            placeholder={hint}
            readOnly={readOnly}
            change={(v) =>
              store.patch(
                p.id,
                (x) => ({
                  ...x,
                  purpose: {
                    wants: "",
                    obstacle: "",
                    change: "",
                    ...x.purpose,
                    [key]: v,
                  },
                }),
                "Typing a purpose",
                p.id + "purpose" + key,
              )
            }
          />
        </label>
      ))}
    </div>
  );
}
const setAudio = (p: Page, audio: string) =>
  store.patch(p.id, (x) => ({ ...x, audio }), "Changed recording");
function chooseRecording(p: Page) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "audio/mpeg,audio/wav,audio/ogg";
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    store.say("Adding recording…");
    try {
      setAudio(p, await upload(f, "upload_audio"));
    } catch (x) {
      store.say("");
      store.fail(x);
    }
  };
  input.click();
}
type Spot = Element | { x: number; y: number };
function journalMenu(at: Spot, p: Page) {
  const layout = layoutOf(p.kind);
  const set = (subject: string) =>
    store.patch(
      p.id,
      (x) => ({ ...x, subject }),
      "Changed what a page reveals",
    );
  pop(
    at,
    "Journal entry",
    <Pick
      label="Whose journal entry this adds to"
      items={store.book.library.filter(
        (x) =>
          !x.removed &&
          (layout === "Dossier"
            ? x.kind === "Character"
            : layout !== "Lore" || x.kind !== "Character"),
      )}
      text={(x) => x.title}
      row={(x) => ({ mark: <Icon kind={x.kind} />, on: x.id === p.subject })}
      choose={(x) => set(x.id)}
      extra={() =>
        p.subject && <Item run={() => set("")}>Not in the journal</Item>
      }
    />,
  );
}
// Uncommon additions wait in the page menu until they are wanted.
export function pageExtras(at: Spot, p: Page, place: Place) {
  const custom = !!catalogNow().formats.find((f) => f.kind === p.kind)?.fields
    .length;
  const eras = store.book.library.filter((x) => !x.removed && x.kind === "Era");
  const showExtras =
    custom ||
    !ordered(place) ||
    ["Generic", "Dossier", "Lore"].includes(layoutOf(p.kind));
  if (!showExtras && !eras.length && !p.time) return null;
  return (
    <>
      {showExtras && !p.subject && !isReveal(p) && (
        <Item
          icon={NotebookText}
          tip="Reading this page adds it to a character or lore entry in the journal"
          run={() => journalMenu(at, p)}
        >
          Add to the journal…
        </Item>
      )}
      {showExtras && (
        <Item icon={AudioLines} run={() => chooseRecording(p)}>
          {p.audio ? "Replace recording…" : "Attach recording…"}
        </Item>
      )}
      {(eras.length > 0 || p.time) && (
        <Item
          icon={NotebookText}
          run={() =>
            store.patch(
              p.id,
              (x) => ({
                ...x,
                time: x.time ? null : { era: eras[0]?.id || "" },
              }),
              p.time ? "Cleared chronology" : "Added chronology",
            )
          }
        >
          {p.time ? "Remove chronology" : "Set chronology"}
        </Item>
      )}
    </>
  );
}
export function PageDetails({
  p,
  place,
  readOnly,
}: {
  p: Page;
  place: Place;
  readOnly: boolean;
}) {
  const opening = useUi((u) => u.filling === "purpose-wants-" + p.id);
  const fields = fieldsOf(p.kind);
  const where = whereabouts(place);
  const purpose = written(p) || (!readOnly && opening);
  const about = store.book.library.find((x) => x.id === p.subject)?.title;
  const reveal = isReveal(p);
  const eras = store.book.library
    .filter((x) => !x.removed && x.kind === "Era")
    .sort((a, b) => (a.time?.order ?? 0) - (b.time?.order ?? 0));
  const extra = fields.length > 0 || p.audio || p.subject || reveal || !!p.time;
  if (!where && !purpose && !extra) return null;
  return (
    <div className="page-details">
      {where && (
        <button
          disabled={readOnly}
          onClick={(e) => placementMenu(e.currentTarget, place)}
        >
          {where}
          {!readOnly && " ▾"}
        </button>
      )}
      {purpose && <ScenePurpose p={p} readOnly={readOnly} />}
      {extra && (
        <>
          {(reveal || p.subject) && (
            <button
              disabled={readOnly}
              onClick={(e) => journalMenu(e.currentTarget, p)}
            >
              {reveal
                ? about
                  ? "Reveals " + about
                  : "Choose what this reveals"
                : "Adds to the journal entry for " + about}
              {!readOnly && " ▾"}
            </button>
          )}
          {fields.length > 0 && (
            <div className="page-fields">
              {fields.map((label) => (
                <label key={label}>
                  {label}
                  <input
                    readOnly={readOnly}
                    value={p.fields?.[label] ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      store.patch(
                        p.id,
                        (x) => {
                          const fields = { ...x.fields, [label]: value };
                          if (!value) delete fields[label];
                          return { ...x, fields };
                        },
                        "Edited " + label,
                        p.id + "field" + label,
                      );
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          {p.time && (
            <div className="page-fields">
              {eras.length > 0 && (
                <label>
                  Era
                  <select
                    disabled={readOnly}
                    value={p.time.era || ""}
                    onChange={(e) =>
                      store.patch(
                        p.id,
                        (x) => ({
                          ...x,
                          time: { ...x.time, era: e.target.value },
                        }),
                        "Changed era",
                      )
                    }
                  >
                    <option value="">None</option>
                    {eras.map((er) => (
                      <option key={er.id} value={er.id}>
                        {er.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Time
                <input
                  type="number"
                  readOnly={readOnly}
                  value={p.time.order ?? ""}
                  placeholder="Year / tick"
                  onChange={(e) =>
                    store.patch(
                      p.id,
                      (x) => ({
                        ...x,
                        time: {
                          ...x.time,
                          order:
                            e.target.value === ""
                              ? undefined
                              : Number(e.target.value),
                        },
                      }),
                      "Changed time",
                      p.id + "timeo",
                    )
                  }
                />
              </label>
              <label>
                End
                <input
                  type="number"
                  readOnly={readOnly}
                  value={p.time.end ?? ""}
                  placeholder="Optional"
                  onChange={(e) =>
                    store.patch(
                      p.id,
                      (x) => ({
                        ...x,
                        time: {
                          ...x.time,
                          end:
                            e.target.value === ""
                              ? undefined
                              : Number(e.target.value),
                        },
                      }),
                      "Changed end time",
                      p.id + "timee",
                    )
                  }
                />
              </label>
            </div>
          )}
          {p.audio && (
            <>
              <Recording asset={p.audio} />
              {!readOnly && (
                <button onClick={() => setAudio(p, "")}>
                  Remove recording
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
