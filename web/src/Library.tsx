import type { ReactNode } from "react";
import { PenLine } from "lucide-react";
import { Art } from "./ui";
import { Writing } from "./Reading";
import type { Edition, Page, Place } from "./model";
export function Library({
  e,
  order,
  lookup,
  entry,
  visibleLib,
  filter,
  setFilter,
  setLibId,
  jump,
  edit,
  addBtn,
}: {
  e: Edition;
  order: Place[];
  lookup: (o: Place) => Page;
  entry?: Page;
  visibleLib: Page[];
  filter: string;
  setFilter: (v: string) => void;
  setLibId: (v: string) => void;
  jump: (o: Place) => void;
  edit: (p: Page) => void;
  addBtn: ReactNode;
}) {
  const editable = !e.frozen;
  return (
    <>
      <div className="mainTitle">
        <h1>Library</h1>
        {addBtn}
      </div>
      {entry ? (
        <article className="sheet">
          <div className="row">
            <small>{entry.kind}</small>
            <div className="spacer" />
            {editable && (
              <button onClick={() => edit(entry)}>
                <PenLine />
                Edit
              </button>
            )}
          </div>
          <h1>{entry.title}</h1>
          <p>{entry.synopsis}</p>
          {entry.cover && <Art asset={entry.cover} />}
          <Writing p={entry} library={visibleLib} showNotes />
          <p>{entry.notes}</p>
          <small>
            Scope ·{" "}
            {entry.scopes
              .map((g) =>
                g === "*"
                  ? "Global"
                  : g.replace("product=" + e.product, e.title),
              )
              .join(" or ")}
          </small>
          <h3>Relationships</h3>
          {entry.links.map((l) => (
            <button
              className="link"
              key={l.target + l.verb}
              onClick={() => {
                setFilter("");
                setLibId(l.target);
              }}
            >
              {l.verb} → {visibleLib.find((x) => x.id === l.target)?.title}
            </button>
          ))}
          {visibleLib.flatMap((x) =>
            x.links
              .filter((l) => l.target === entry.id)
              .map((l) => (
                <button
                  key={l.verb + x.id}
                  onClick={() => {
                    setFilter("");
                    setLibId(x.id);
                  }}
                >
                  {x.title} → {l.verb}
                </button>
              )),
          )}
          <h3>In this manuscript</h3>
          {order
            .filter((o) => {
              const x = lookup(o);
              return (
                x.links.some((l) => l.target === entry.id) ||
                x.parts.some(
                  (b) => b.speaker === entry.id || b.refs.includes(entry.id),
                )
              );
            })
            .map((o) => (
              <button key={o.id} className="link" onClick={() => jump(o)}>
                {lookup(o).title}
              </button>
            ))}
        </article>
      ) : (
        <p>
          {filter
            ? "No matching entries."
            : "Add a character, a place or a writing guide."}
        </p>
      )}
    </>
  );
}
