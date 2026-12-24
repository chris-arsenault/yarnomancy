import { useState, type ReactNode } from "react";
import { ArrowRight, PenLine, Plus, BookOpen } from "lucide-react";
import { Art, Modal } from "./ui";
import { Text, Writing } from "./Reading";
import {
  block,
  page,
  type Block,
  type Command,
  type Page,
  type Place,
  type State,
} from "./model";

export function references(p: Page, id: string) {
  return (
    p.subject === id ||
    p.links.some((l) => l.target === id) ||
    p.parts.some((b) => b.speaker === id || b.refs.includes(id))
  );
}
export function Profile({ entry, library }: { entry: Page; library: Page[] }) {
  const person = entry.kind === "Character";
  return (
    <>
      <div className="identity">
        {person &&
          (entry.cover ? (
            <Art asset={entry.cover} alt={entry.title} />
          ) : (
            <div className="monogram">{entry.title.slice(0, 1)}</div>
          ))}
        <div>
          <small>
            {person
              ? entry.profile?.role || "Character"
              : [entry.kind, entry.profile?.era].filter(Boolean).join(" · ")}
          </small>
          <h1>{entry.title}</h1>
          {entry.profile?.aliases && (
            <p className="muted">Also known as {entry.profile.aliases}</p>
          )}
          {entry.synopsis && <Text text={entry.synopsis} />}
        </div>
      </div>
      {!person && entry.cover && <Art asset={entry.cover} />}
      {entry.profile?.voice && (
        <div className="delivery">
          <small>Voice</small>
          <Text text={entry.profile.voice} />
        </div>
      )}
      <Writing p={entry} library={library} showNotes />
      {entry.notes && (
        <details>
          <summary>Writer’s notes</summary>
          <Text text={entry.notes} />
        </details>
      )}
    </>
  );
}
export function Library({
  data,
  entry,
  visibleLib,
  filter,
  navigate,
  jump,
  edit,
  write,
  addBtn,
  save,
  characters,
  kind,
  clear,
}: {
  data: State;
  entry?: Page;
  visibleLib: Page[];
  filter: string;
  navigate: (id: string) => void;
  jump: (o: Place, part?: string) => void;
  edit: (p: Page) => void;
  write: (p: Page) => void;
  addBtn: ReactNode;
  save: Command;
  characters: boolean;
  kind: string;
  clear: () => void;
}) {
  const {
    edition: e,
    book: { order, pages },
  } = data;
  const [line, setLine] = useState<{ card: Page; part: Block }>();
  const [query, setQuery] = useState("");
  const focusKey = "view/" + e.id + "/" + entry?.id;
  const [mode, setMode] = useState(
    () => sessionStorage.getItem(focusKey) || "Overview",
  );
  const editable = !e.frozen;
  if (!entry)
    return (
      <div className="empty">
        <h2>
          {filter || kind
            ? "No matching entries"
            : characters
              ? "Who’s in this story?"
              : "Build the setting"}
        </h2>
        <p>
          {filter || kind ? (
            <button className="link" onClick={clear}>
              Clear filters
            </button>
          ) : characters ? (
            "Create a character here or add a speaker while writing dialogue."
          ) : (
            "Start with a place, a faction or a piece of lore."
          )}
        </p>
        {addBtn}
      </div>
    );
  const byId = new Map(pages.map((x) => [x.id, x]));
  const uses = order.flatMap((o) => {
    const card = byId.get(o.page)!;
    return references(card, entry.id)
      ? [{ o, card, lines: card.parts.filter((b) => b.speaker === entry.id) }]
      : [];
  });
  const count = uses.reduce((n, u) => n + u.lines.length, 0);
  const connections = visibleLib.flatMap((x) => [
    ...x.links
      .filter((l) => l.target === entry.id || x.id === entry.id)
      .map((l) => ({
        from: x,
        to: visibleLib.find((y) => y.id === l.target)!,
        verb: l.verb,
        detail: l.detail,
      })),
    ...(x.parts.some((b) => b.speaker === entry.id || b.refs.includes(entry.id))
      ? [{ from: x, to: entry, verb: "mentions", detail: "" }]
      : []),
  ]);
  const audience = characters ? "Dossier" : "Lore";
  function create(kind: string) {
    const x = page(kind, entry!.title);
    if (kind === "Dialogue") {
      x.title = "";
      x.parts = [{ ...block("line"), speaker: entry!.id }];
    } else {
      x.subject = entry!.id;
      x.parts = [block("paragraph")];
    }
    write(x);
  }
  const matches = (text: string) =>
    text.toLowerCase().includes(query.toLowerCase());
  const text = (b: Block) =>
    ["image", "panel"].includes(b.kind) ? b.caption : b.body;
  return (
    <div className="reference">
      <div className="mainTitle">
        <h2>
          {characters
            ? "Character dossier"
            : entry.kind === "Lore"
              ? "Lore article"
              : "World entry"}
        </h2>
        {addBtn}
      </div>
      <article className="sheet">
        <div className="row wrap refTabs">
          {[
            "Overview",
            ...(characters ? ["Dialogue"] : []),
            "Reader entries",
          ].map((t) => (
            <button
              key={t}
              className={mode === t ? "active" : ""}
              aria-pressed={mode === t}
              onClick={() => {
                sessionStorage.setItem(focusKey, t);
                setMode(t);
              }}
            >
              {t}
              {t === "Dialogue" ? " · " + count : ""}
            </button>
          ))}
          <div className="spacer" />
          {editable && (
            <button className="subtle" onClick={() => edit(entry)}>
              <PenLine />
              Edit
            </button>
          )}
        </div>
        {mode === "Overview" ? (
          <>
            <Profile entry={entry} library={visibleLib} />
            <section>
              <h3>Relationships</h3>
              {!connections.length && (
                <p className="muted">No linked entries.</p>
              )}
              {connections.map(({ from, to, verb, detail }, i) => (
                <div key={i} className="connection">
                  <button
                    className="link"
                    onClick={() => navigate(from === entry ? to.id : from.id)}
                  >
                    <span>{from.title}</span>{" "}
                    <span className="muted">{verb}</span> <ArrowRight />{" "}
                    {to.title}
                  </button>
                  {detail && <Text text={detail} />}
                </div>
              ))}
            </section>
            <section>
              <h3>In the manuscript</h3>
              {!uses.length && <p className="muted">No appearances yet.</p>}
              {uses.map(({ o, card, lines }) => (
                <button
                  className="appearance"
                  key={o.id}
                  onClick={() =>
                    jump(
                      o,
                      lines[0]?.id ||
                        card.parts.find((b) => b.refs.includes(entry.id))?.id,
                    )
                  }
                >
                  <span>{card.title}</span>
                  <small>
                    {lines.length
                      ? lines.length + (lines.length === 1 ? " line" : " lines")
                      : card.kind}
                  </small>
                  <ArrowRight />
                </button>
              ))}
            </section>
            <div className="scopeLine">
              Applies to{" "}
              {entry.scopes
                .map((g) =>
                  g === "*"
                    ? "all products"
                    : g.replace("product=" + e.product, e.title),
                )
                .join(" or ")}{" "}
              · v{entry.version}
            </div>
          </>
        ) : (
          <>
            <div className="row wrap">
              <h2>{entry.title}</h2>
              <div className="spacer" />
              {editable && (
                <button
                  className="subtle"
                  onClick={() =>
                    create(mode === "Dialogue" ? "Dialogue" : audience)
                  }
                >
                  <Plus />
                  {mode === "Dialogue"
                    ? "Write dialogue"
                    : "Add " + audience.toLowerCase()}
                </button>
              )}
            </div>
            {mode === "Dialogue" ? (
              <>
                {entry.profile?.voice && (
                  <details className="voice">
                    <summary>Voice direction</summary>
                    <Text text={entry.profile.voice} />
                  </details>
                )}
                <input
                  type="search"
                  aria-label="Search dialogue"
                  placeholder="Search lines or scenes"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {!count && (
                  <p>
                    No lines yet. Write an exchange or select this character as
                    a speaker in a scene.
                  </p>
                )}
                {!!count &&
                  !uses.some(({ card, lines }) =>
                    lines.some((b) => matches(text(b)) || matches(card.title)),
                  ) && <p>No matching lines.</p>}
                {uses.map(({ card, o, lines }) => {
                  const found = lines.filter(
                    (b) => matches(text(b)) || matches(card.title),
                  );
                  return (
                    found.length > 0 && (
                      <section className="dialogueGroup" key={o.id}>
                        <h3>{card.title}</h3>
                        {found.map((b) => {
                          const i = card.parts.indexOf(b);
                          return (
                            <div className="exchange" key={b.id}>
                              {[card.parts[i - 1], b, card.parts[i + 1]].map(
                                (other, j) =>
                                  other &&
                                  other.kind !== "note" && (
                                    <div
                                      key={j}
                                      className={
                                        other === b ? "spoken" : "contextLine"
                                      }
                                    >
                                      <strong>
                                        {
                                          visibleLib.find(
                                            (p) => p.id === other.speaker,
                                          )?.title
                                        }{" "}
                                      </strong>
                                      {other.direction && (
                                        <i>({other.direction}) </i>
                                      )}
                                      {text(other)}
                                    </div>
                                  ),
                              )}
                              <div className="row wrap">
                                <button
                                  className="link"
                                  onClick={() => jump(o, b.id)}
                                >
                                  <BookOpen />
                                  Open scene
                                </button>
                                {editable && (
                                  <button
                                    onClick={() => setLine({ card, part: b })}
                                  >
                                    <PenLine />
                                    Edit line
                                  </button>
                                )}
                                <small>
                                  {[o.guard, b.guard]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </small>
                              </div>
                            </div>
                          );
                        })}
                      </section>
                    )
                  );
                })}
              </>
            ) : (
              <>
                <p className="muted">
                  Each entry joins the reader’s journal when its card is
                  reached. Set conditions on individual passages to reveal
                  details by route.
                </p>
                {uses
                  .filter(({ card }) => card.subject === entry.id)
                  .map(({ card, o }) => (
                    <section key={o.id}>
                      <button className="link" onClick={() => jump(o)}>
                        {card.title} <ArrowRight />
                      </button>
                      <small>{o.guard}</small>
                      <Writing p={card} library={visibleLib} showNotes />
                    </section>
                  ))}
              </>
            )}
          </>
        )}
      </article>
      {line && (
        <Modal
          title={"Edit line · " + line.card.title}
          close={() => setLine(undefined)}
        >
          <form
            className="pad"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const form = new FormData(ev.currentTarget);
              const field = line.part.kind === "line" ? "body" : "caption";
              const part = {
                ...line.part,
                [field]: String(form.get("text")),
                direction: String(form.get("direction") ?? line.part.direction),
              };
              if (
                await save("revise_passage", {
                  expected: data.edition.head,
                  page_id: line.card.id,
                  part,
                  summary: "Revise " + entry.title + " in " + line.card.title,
                })
              )
                setLine(undefined);
            }}
          >
            {line.part.kind === "line" && (
              <label>
                Delivery
                <input name="direction" defaultValue={line.part.direction} />
              </label>
            )}
            <label>
              {entry.title}
              <textarea
                name="text"
                rows={4}
                autoFocus
                required
                defaultValue={text(line.part)}
              />
            </label>
            <button className="primary">Save line</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function Journal({
  cards,
  library,
  route,
  close,
}: {
  cards: Page[];
  library: Page[];
  route: string[];
  close: () => void;
}) {
  return (
    <Modal title="Reader’s journal" close={close} wide>
      <div className="pad journal">
        {!cards.length && <p>No dossiers or lore revealed yet.</p>}
        {[...new Set(cards.map((c) => c.subject))].map((id) => (
          <section key={id}>
            <small>{cards.find((c) => c.subject === id)?.kind}</small>
            <h2>{library.find((x) => x.id === id)?.title}</h2>
            {cards
              .filter((c) => c.subject === id)
              .map((c, i) => (
                <Writing key={i} p={c} library={library} route={route} />
              ))}
          </section>
        ))}
      </div>
    </Modal>
  );
}
