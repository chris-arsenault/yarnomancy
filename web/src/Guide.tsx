import { Ellipsis, Plus, ScrollText, Upload } from "lucide-react";
import { block, GUIDE } from "./model";
import { store, useHydrate, useStudio } from "./store";
import { Ask, Glyph, Item, pop } from "./ui";
import { focusOn, Plain } from "./Text";
import {
  type Level,
  levelFor,
  levelName,
  live,
  newEntry,
  openEntry,
  onShelf,
  useTones,
  useUi,
} from "./studio";
import { Passage } from "./Passage";
import { Compose, Thread } from "./Comments";
import { borrow, Deleted, entryMenu, Scope } from "./Entry";

function create(title: string, level: Level, body = "") {
  const p = newEntry(GUIDE, title, level);
  p.parts = [block("paragraph", body)];
  store.edit("Added " + title, { library: [p] });
  openEntry(p.id);
  if (!body) focusOn(p.parts[0].id);
}
// Writing advice usually exists already, as a text or Markdown file.
function bring(level: Level) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".md,.markdown,.txt,text/plain,text/markdown";
  input.multiple = true;
  input.onchange = async () => {
    for (const file of input.files || []) {
      const text = (await file.text()).replace(/\r\n/g, "\n").trim();
      const head = text.match(/^# +(.+)\n*/);
      create(
        head?.[1].trim() || file.name.replace(/\.\w+$/, ""),
        level,
        head ? text.slice(head[0].length) : text,
      );
    }
  };
  input.click();
}
export function addGuide(at: Element, level = levelFor(GUIDE)) {
  pop(
    at,
    "New guide",
    <>
      <h4>Add to: {levelName(level)}</h4>
      <Ask
        label="Guide title, such as Dialogue"
        go="Write"
        done={(title) => create(title, level)}
      />
      <hr />
      <Item icon={Upload} run={() => bring(level)}>
        From a text file…
      </Item>
      <Item icon={ScrollText} run={() => void borrow(at, "Guides", level)}>
        From another world or manuscript…
      </Item>
    </>,
  );
}
export function Guide() {
  const { state, conflicts } = useStudio();
  const u = useUi();
  const { book, selection: edition, findings } = state!;
  const tones = useTones(book.library);
  const all = onShelf(book, "Guides");
  const p =
    book.library.find((x) => x.id === u.guide && x.kind === GUIDE) || all[0];
  useHydrate(p ? [p.id] : []);
  if (!p)
    return (
      <div className="blank">
        <h2>How should this be written?</h2>
        <p>
          Keep style rules, voice notes and review checklists here. Connected
          agents read the guides that apply before they draft or review.
        </p>
        {!edition.frozen && (
          <button className="go" onClick={(e) => addGuide(e.currentTarget)}>
            Add a guide
          </button>
        )}
      </div>
    );
  const readOnly = edition.frozen || !!p.removed;
  const notes = findings.filter(
    (f) => f.page === p.id && (live(f) || f.id === u.comment),
  );
  return (
    <div className="ct guide">
      <Deleted p={p} />
      <div className="hd">
        <h1>
          <Plain
            single
            onward
            value={p.title}
            label="Guide title"
            owner={"name-" + p.id}
            readOnly={readOnly}
            change={(title) =>
              store.patch(
                p.id,
                (x) => ({ ...x, title }),
                "Renamed a guide",
                p.id + "t",
              )
            }
          />
        </h1>
        <Glyph
          icon={Ellipsis}
          tip="Entry actions"
          run={(el) => entryMenu(el, p, readOnly)}
        />
      </div>
      <Scope p={p} readOnly={readOnly} />
      <Plain
        value={p.synopsis}
        className="soft"
        label="When to use it"
        placeholder="When to use it, such as reviewing dialogue"
        readOnly={readOnly}
        change={(synopsis) =>
          store.patch(
            p.id,
            (x) => ({ ...x, synopsis }),
            "Typing in " + p.title,
            p.id + "s",
          )
        }
      />
      {(notes.length > 0 || u.draft?.page === p.id) && (
        <div className="inline">
          {notes.map((f) => (
            <Thread key={f.id} f={f} on={f.id === u.comment} />
          ))}
          {u.draft?.page === p.id && <Compose p={p} />}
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
                {...{ p, b, library: book.library, tones, readOnly }}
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
                    "Started a guide",
                  )
                }
              >
                <Plus aria-hidden />
                Write the guide
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
