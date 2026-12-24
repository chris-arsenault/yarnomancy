import { useState } from "react";
import { ordered, upload, insert, type Place, type Page } from "./model";
import { store, catalogNow } from "./store";
import { Plain } from "./Text";
import { pop, shut, Recording } from "./ui";
import { name, jump, layoutOf, useUi } from "./studio";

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
        const guard = String(new FormData(e.currentTarget).get("guard")).trim();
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
          guard,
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
          <option value="ordered">Story order</option>
          <option value="unordered">Discovery</option>
          <option value="unplaced">Unplaced</option>
        </select>
      </label>
      {blocked ? (
        <small>Move linked scenes and discoveries first.</small>
      ) : (
        mode !== "unplaced" && (
          <label>
            Level or section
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
      <label>
        Condition
        <input
          name="guard"
          pattern="\s*(!?[a-zA-Z0-9_.\-]+=([a-zA-Z0-9_.\-]+)(\|!?([a-zA-Z0-9_.\-]+=)?[a-zA-Z0-9_.\-]+)*(\s+|$))*"
          title="Use key=value, with spaces between conditions."
          defaultValue={place.guard}
          placeholder="Always available"
        />
      </label>
      <small>Use key=value. Separate conditions with spaces.</small>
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
            Fixed discovery location key
            <input name="site" defaultValue={place.game?.site} />
          </label>
        </>
      )}
      <details>
        <summary>Game presentation</summary>
        <label>
          After level key
          <input name="after" defaultValue={place.game?.after} />
        </label>

        <label>
          Game key
          <input name="key" defaultValue={place.game?.key} />
        </label>
        <label>
          Public title
          <input name="title" defaultValue={place.game?.title} />
        </label>
        <label>
          Location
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
export const placementMenu = (
  at: Element | { x: number; y: number },
  place: Place,
) => pop(at, "Page placement", <Placement place={place} />);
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
export function PageDetails({
  p,
  place,
  readOnly,
}: {
  p: Page;
  place: Place;
  readOnly: boolean;
}) {
  const [error, fail] = useState("");
  const opening = useUi((u) => u.purpose === place.id);
  const fields =
    catalogNow().formats.find((f) => f.kind === p.kind)?.fields ?? [];
  const where = whereabouts(place);
  const purpose = written(p) || (!readOnly && opening);
  const layout = layoutOf(p.kind);
  const extra =
    fields.length > 0 ||
    where ||
    ["Generic", "Dossier", "Lore"].includes(layout) ||
    p.audio ||
    p.subject;
  const setAudio = (audio: string) =>
    store.patch(p.id, (x) => ({ ...x, audio }), "Changed recording");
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
            <label>
              Journal subject
              <select
                disabled={readOnly}
                value={p.subject ?? ""}
                onChange={(e) => {
                  const subject = e.target.value;
                  store.patch(
                    p.id,
                    (x) => ({ ...x, subject }),
                    "Changed journal subject",
                  );
                }}
              >
                <option value="">None</option>
                {store.book.library
                  .filter(
                    (x) =>
                      !x.removed &&
                      (layout === "Dossier"
                        ? x.kind === "Character"
                        : layout === "Lore"
                          ? x.kind !== "Character"
                          : true),
                  )
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {p.audio && <Recording asset={p.audio} />}
          {!readOnly &&
            (p.audio ? (
              <button onClick={() => setAudio("")}>Remove recording</button>
            ) : (
              <label className="attach">
                Attach recording
                <input
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/ogg"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    e.target.value = "";
                    fail("");
                    try {
                      setAudio(await upload(f, "upload_audio"));
                    } catch (err) {
                      fail(String(err));
                    }
                  }}
                />
              </label>
            ))}
          {error && <span role="alert">{error}</span>}
        </>
      )}
    </div>
  );
}
