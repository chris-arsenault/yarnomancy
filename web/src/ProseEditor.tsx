import type { ClipboardEvent, ReactNode } from "react";
import {
  BookMarked,
  Ellipsis,
  Heading,
  ImagePlus,
  MessageSquare,
  Pilcrow,
  Plus,
} from "lucide-react";
import { block, type Block, type Book, type Page, type Place } from "./model";
import { store } from "./store";
import { Art, Glyph } from "./ui";
import { focusOn, Plain, Rich } from "./Text";
import { addPart, dropPart, nameOf } from "./studio";
import {
  AnnotationBar,
  anchorMatches,
  Passage,
  pictureMenu,
  startComment,
} from "./Passage";

// Continuous long-form editor for Prose pages. Every paragraph stays its own
// Part with a stable ID so beats, annotations, comments and downstream print
// layout sync continue to address individual paragraphs cleanly.
export function ProseEditor({
  p,
  place,
  book,
  library,
  tones,
  readOnly,
  marks,
  lit,
  conflicts,
}: {
  p: Page;
  place: Place;
  book: Book;
  library: Page[];
  tones: Record<string, string>;
  readOnly: boolean;
  marks: Map<string, string[]>;
  lit: string;
  conflicts: Record<string, Block>;
}) {
  const annotationsBy = new Map<string, Block[]>();
  const looseNotes: Block[] = [];
  for (const b of p.parts) {
    if (b.kind !== "annotation") continue;
    if (b.passage && p.parts.some((x) => x.id === b.passage)) {
      annotationsBy.set(b.passage, [
        ...(annotationsBy.get(b.passage) || []),
        b,
      ]);
    } else {
      looseNotes.push(b);
    }
  }

  const pasteInto = (b: Block) => (e: ClipboardEvent<HTMLElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/\n\s*\n/.test(text.trim())) return;
    e.preventDefault();
    e.stopPropagation();
    const pieces = text
      .trim()
      .split(/\n\s*\n/)
      .map((raw) => raw.trim())
      .filter(Boolean)
      .map((row) =>
        row.startsWith("# ")
          ? block("heading", row.slice(2).trim())
          : block("paragraph", row),
      );
    if (!pieces.length) return;
    const page = store.page(p.id)!;
    const i = page.parts.findIndex((x) => x.id === b.id);
    const next = {
      ...page,
      parts: [
        ...page.parts.slice(0, b.body.trim() ? i + 1 : i),
        ...pieces,
        ...page.parts.slice(i + 1),
      ],
    };
    store.edit("Pasted prose", { pages: [next] });
    focusOn(pieces.at(-1)!.id);
  };

  const addAnnotationFor = (targetId: string) => {
    const note = { ...block("annotation"), passage: targetId };
    addPart(p.id, targetId, note, "Added annotation");
  };

  const renderAnnotation = (ann: Block) => {
    const ok = anchorMatches(p, ann);
    return (
      <aside
        key={ann.id}
        data-part={ann.id}
        className={
          "prose-ann" + (lit === ann.id ? " on" : "") + (ok ? "" : " broken")
        }
      >
        <AnnotationBar p={p} b={ann} readOnly={readOnly} />
        <Rich
          value={ann.body}
          owner={ann.id}
          label="Annotation"
          placeholder="Reader-visible footnote or historian note…"
          marked={!!marks.get(ann.id)}
          readOnly={readOnly}
          change={(body) =>
            store.part(p.id, ann.id, { body }, "Typing annotation", ann.id)
          }
          erase={!readOnly ? () => dropPart(p.id, ann.id, true) : undefined}
        />
      </aside>
    );
  };

  const renderItem = (b: Block): ReactNode => {
    if (b.kind === "annotation") return null;
    const attached = annotationsBy.get(b.id) || [];
    if (b.kind === "heading") {
      return (
        <div
          key={b.id}
          data-part={b.id}
          className={"prose-h" + (lit === b.id ? " on" : "")}
        >
          <Plain
            single
            value={b.body}
            owner={b.id}
            label="Section heading"
            placeholder="Section heading"
            marks={marks.get(b.id)}
            readOnly={readOnly}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !readOnly) {
                e.preventDefault();
                addPart(p.id, b.id, block("paragraph"), "Added paragraph");
              } else if (
                e.key === "Backspace" &&
                !b.body &&
                !readOnly &&
                p.parts.length > 1
              ) {
                e.preventDefault();
                dropPart(p.id, b.id, true);
              }
            }}
            change={(body) =>
              store.part(p.id, b.id, { body }, "Typing in " + nameOf(p), b.id)
            }
          />
          {attached.map(renderAnnotation)}
        </div>
      );
    }
    if (b.kind === "paragraph") {
      return (
        <div
          key={b.id}
          data-part={b.id}
          className={"prose-p" + (lit === b.id ? " on" : "")}
          onPaste={readOnly ? undefined : pasteInto(b)}
        >
          <div className="prose-row">
            <div className="prose-text">
              <Rich
                value={b.body}
                owner={b.id}
                label="Paragraph"
                placeholder="Write a paragraph… (Enter for next paragraph)"
                marked={!!marks.get(b.id)}
                readOnly={readOnly}
                enterNext={!readOnly}
                change={(body) =>
                  store.part(
                    p.id,
                    b.id,
                    { body },
                    "Typing in " + nameOf(p),
                    b.id,
                  )
                }
                next={
                  !readOnly
                    ? () =>
                        addPart(
                          p.id,
                          b.id,
                          block("paragraph"),
                          "Added paragraph",
                        )
                    : undefined
                }
                erase={
                  !readOnly && p.parts.length > 1
                    ? () => dropPart(p.id, b.id, true)
                    : undefined
                }
              />
            </div>
            <div className="prose-tools">
              {!readOnly && (
                <Glyph
                  soft
                  className="hov"
                  icon={BookMarked}
                  tip="Attach reader annotation"
                  run={() => addAnnotationFor(b.id)}
                />
              )}
              <Glyph
                soft
                className="hov"
                icon={MessageSquare}
                tip="Comment"
                run={() =>
                  startComment({ page: p.id, place: place.id, part: b.id })
                }
              />
            </div>
          </div>
          {attached.map(renderAnnotation)}
        </div>
      );
    }
    if (b.kind === "image") {
      return (
        <figure
          key={b.id}
          data-part={b.id}
          className={
            "prose-fig" +
            (b.treatment ? " img-" + b.treatment : "") +
            (lit === b.id ? " on" : "")
          }
        >
          <div className="prose-fig-head">
            {b.treatment && <span className="pill">{b.treatment}</span>}
            {!readOnly && (
              <Glyph
                icon={Ellipsis}
                tip="Picture actions"
                run={(el) => pictureMenu(el, p.id, b, place)}
              />
            )}
          </div>
          {b.art ? (
            <div className="shot">
              <Art asset={b.art} crop={b.crop} alt={b.alt} fit="contain" />
            </div>
          ) : (
            <Plain
              className="brief"
              value={b.body}
              owner={b.id}
              label="Describe the picture"
              placeholder="Describe the picture"
              readOnly={readOnly}
              change={(body) =>
                store.part(p.id, b.id, { body }, "Typing art brief", b.id)
              }
            />
          )}
          {(b.caption || !readOnly) && (
            <Plain
              className="caption"
              owner={"caption-" + b.id}
              value={b.caption}
              label="Caption"
              placeholder="Caption (optional)"
              readOnly={readOnly}
              change={(caption) =>
                store.part(
                  p.id,
                  b.id,
                  { caption },
                  "Typing a caption",
                  b.id + "c",
                )
              }
            />
          )}
          {attached.map(renderAnnotation)}
        </figure>
      );
    }
    return (
      <div key={b.id}>
        <Passage
          p={p}
          b={b}
          place={place}
          library={library}
          tones={tones}
          readOnly={readOnly}
          label
          marks={marks.get(b.id)}
          on={lit === b.id}
          book={book}
          conflict={conflicts[b.id]}
        />
        {attached.map(renderAnnotation)}
      </div>
    );
  };

  return (
    <div className="prose-sheet">
      {p.parts.map(renderItem)}
      {looseNotes.length > 0 && (
        <div className="prose-notes">{looseNotes.map(renderAnnotation)}</div>
      )}
      {!readOnly && (
        <div className="prose-add">
          <button
            className="quiet"
            onClick={() =>
              addPart(p.id, "", block("paragraph"), "Added paragraph")
            }
          >
            <Pilcrow aria-hidden />
            Paragraph
          </button>
          <button
            className="quiet"
            onClick={() => addPart(p.id, "", block("heading"), "Added heading")}
          >
            <Heading aria-hidden />
            Heading
          </button>
          <button
            className="quiet"
            onClick={() =>
              addPart(p.id, "", block("image"), "Added illustration")
            }
          >
            <ImagePlus aria-hidden />
            Illustration
          </button>
          <button
            className="quiet"
            onClick={() =>
              addPart(p.id, "", block("annotation"), "Added annotation")
            }
          >
            <Plus aria-hidden />
            Annotation
          </button>
        </div>
      )}
    </div>
  );
}
