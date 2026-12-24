import { BookOpen, Plus } from "lucide-react";
import { store, useCatalog, useStudio } from "./store";
import { Glyph } from "./ui";
import { go, onShelf, type Shelf } from "./studio";
import { manuscripts, newManuscript } from "./Where";

const shelves: [Shelf, string][] = [
  ["Cast", "Cast"],
  ["World", "Lore"],
  ["Guides", "Guides"],
];
// A world's own page: what takes place in it, and what those manuscripts share.
export function Overview() {
  const cat = useCatalog();
  const { state } = useStudio();
  const { selection: e, book } = state!;
  const here = manuscripts(cat!, e.world);
  return (
    <div className="ct ov">
      <h1>{e.world_title}</h1>
      <section className="part">
        <h3>
          Manuscripts
          {here.length > 0 && (
            <Glyph icon={Plus} tip="New manuscript" run={newManuscript} />
          )}
        </h3>
        {here.map((x) => {
          const n = cat!.editions.filter((y) => y.product === x.product).length;
          return (
            <button
              className="r"
              key={x.product}
              onClick={() => void store.open(x.id).catch(() => {})}
            >
              <BookOpen aria-hidden />
              <span>{x.title}</span>
              {n > 1 && <small>{n} versions</small>}
            </button>
          );
        })}
        {!here.length && (
          <button
            className="go"
            onClick={(ev) => newManuscript(ev.currentTarget)}
          >
            Start a manuscript
          </button>
        )}
      </section>
      <section className="part">
        <h3>Shared by every manuscript here</h3>
        {shelves.map(([shelf, label]) => {
          const all = onShelf(book, shelf, "world");
          return (
            <button className="r" key={shelf} onClick={() => go(shelf)}>
              <b>{label}</b>
              <span>
                {all.map((p) => p.title).join(", ") || <i>Nothing yet</i>}
              </span>
              <small>{all.length}</small>
            </button>
          );
        })}
      </section>
    </div>
  );
}
