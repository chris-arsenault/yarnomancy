import type { ReactNode } from "react";
import {
  LayoutGrid,
  ChevronRight,
  ChevronDown,
  Plus,
  MessagesSquare,
  BookOpen,
  MoreHorizontal,
  GripVertical,
} from "lucide-react";
import { Art, Icon } from "./ui";
import { children, move, type State, type Page, type Place } from "./model";
function cardLength(x: Page) {
  if (!x.parts.length) return "Unwritten";
  const lines = x.parts.filter((b) => b.kind === "line").length;
  const [count, unit] =
    x.kind === "Comic"
      ? [x.parts.filter((b) => b.kind === "panel").length, "panel"]
      : lines
        ? [lines, "line"]
        : [x.parts.length, "passage"];
  return count + " " + unit + (count === 1 ? "" : "s");
}

type BoardProps = {
  data: State;
  shown: Place[];
  current: Place;
  lookup: (o: Place) => Page;
  choose: (o: Place) => void;
  jump: (o: Place) => void;
  arrange: (items: Place[]) => Promise<boolean>;
  drag: string;
  setDrag: (s: string) => void;
  fold: string[];
  setFold: (v: string[]) => void;
  addBtn: ReactNode;
  add: (parent: string) => void;
  options: () => void;
};
export function Storyboard({
  data,
  shown,
  current,
  lookup,
  choose,
  jump,
  arrange,
  drag,
  setDrag,
  fold,
  setFold,
  addBtn,
  add,
  options,
}: BoardProps) {
  const {
    edition: e,
    book: { order },
    findings,
  } = data;
  const editable = !e.frozen;
  const ordinals = new Map(
    order
      .filter((o) => lookup(o).kind !== "Sequence")
      .map((o, i) => [o.id, i + 1]),
  );
  return (
    <>
      <div className="mainTitle">
        <div>
          <small>
            {e.name} · {order.length} cards
          </small>
          <h1>{e.title}</h1>
        </div>
        {addBtn}
      </div>
      {!order.length && (
        <div className="empty">
          <LayoutGrid />
          <h2>Plan the opening</h2>
          <p>Add a sequence to organize scenes, or begin with a single card.</p>
        </div>
      )}
      <div className="board">
        {shown.map((o, i) => {
          const x = lookup(o),
            selected = o === current,
            thumbnail = x.cover || x.parts.find((b) => b.art)?.art;
          const count = findings.filter(
            (f) => f.placement === o.id && f.status !== "resolved",
          ).length;
          const group = x.kind === "Sequence";
          return (
            <section
              tabIndex={0}
              key={o.id}
              id={o.id}
              className={
                (group ? "group" : "card") + (selected ? " selected" : "")
              }
              draggable={editable}
              onDragStart={() => setDrag(o.id)}
              onDragEnd={() => setDrag("")}
              onDragOver={(ev) => ev.preventDefault()}
              onDrop={() => {
                if (drag)
                  void arrange(
                    move(
                      order,
                      drag,
                      group ? o.id : o.parent,
                      group ? "" : o.id,
                    ),
                  );
                setDrag("");
              }}
              onKeyDown={(ev) => {
                if (ev.key === "Enter" && ev.currentTarget === ev.target)
                  jump(o);
              }}
              onClick={() => choose(o)}
              onDoubleClick={() => jump(o)}
            >
              {group ? (
                <>
                  <button
                    onClick={() =>
                      setFold(
                        fold.includes(o.id)
                          ? fold.filter((v) => v !== o.id)
                          : [...fold, o.id],
                      )
                    }
                  >
                    {fold.includes(o.id) ? <ChevronRight /> : <ChevronDown />}
                  </button>
                  <h2>{x.title}</h2>
                  <small>{children(order, o.id).length - 1}</small>
                  <div className="spacer" />
                  {editable && (
                    <button
                      aria-label="Add to sequence"
                      onClick={() => add(o.id)}
                    >
                      <Plus />
                    </button>
                  )}
                </>
              ) : (
                <>
                  {thumbnail ? (
                    <Art asset={thumbnail} alt={x.title} />
                  ) : (
                    <div className={"thumb tone" + (i % 4)}>
                      <Icon kind={x.kind} size={39} />
                    </div>
                  )}
                  <div className="cardInfo">
                    <small>
                      <Icon kind={x.kind} />
                      {x.kind}
                      {o.guard && <span className="condition">{o.guard}</span>}
                    </small>
                    <h3>{x.title}</h3>
                    <p>{x.synopsis || x.parts[0]?.body || "Outline"}</p>
                    <div className="row">
                      <small>{cardLength(x)}</small>
                      <div className="spacer" />
                      {!!count && (
                        <small>
                          <MessagesSquare />
                          {count}
                        </small>
                      )}
                      <button
                        aria-label={"Read " + x.title}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          jump(o);
                        }}
                      >
                        <BookOpen />
                      </button>
                    </div>
                  </div>
                  <span className="ordinal">
                    <GripVertical />
                    {String(ordinals.get(o.id)).padStart(2, "0")}
                  </span>
                </>
              )}
              <button
                aria-label={"Options for " + x.title}
                className="options"
                onClick={() => options()}
              >
                <MoreHorizontal />
              </button>
            </section>
          );
        })}
      </div>
    </>
  );
}
