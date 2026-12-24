import Markdown from "react-markdown";
import { useState, type ReactNode } from "react";
import { Art, Icon } from "./ui";
import { active, type Page, type Block } from "./model";
export const names: Record<string, string> = {
  line: "Dialogue",
  panel: "Panel",
  instruction: "Tutorial",
  paragraph: "Paragraph",
  option: "Choice",
  note: "Writer’s note",
  image: "Illustration",
};
export function Text({ text }: { text: string }) {
  return (
    <Markdown skipHtml components={{ img: ({ alt }) => <em>{alt}</em> }}>
      {text}
    </Markdown>
  );
}
export function Writing({
  p,
  library,
  select,
  part,
  route,
  choose,
  speaker,
  showNotes = false,
  region,
}: {
  p: Page;
  library: Page[];
  select?: (b: Block) => void;
  part?: string;
  route?: string[];
  choose?: (s: string) => void;
  speaker?: string;
  showNotes?: boolean;
  region?: number[];
}) {
  return (
    <div className={"writing " + p.kind}>
      {p.parts
        .filter(
          (b) =>
            (showNotes || b.kind !== "note") &&
            (!speaker ||
              (speaker === "*" ? b.kind === "line" : b.speaker === speaker)) &&
            (!route || active(b.guard, route)),
        )
        .map((b) => {
          const name = library.find((x) => x.id === b.speaker)?.title;
          const image = b.kind === "image" || b.kind === "panel";
          return (
            <div
              key={b.id}
              className={"passage " + b.kind + (part === b.id ? " marked" : "")}
              onClick={
                select
                  ? (e) => {
                      e.stopPropagation();
                      select(b);
                    }
                  : undefined
              }
              data-part={b.id}
              tabIndex={select ? 0 : undefined}
              onKeyDown={(e) => {
                if (select && e.key === "Enter") select(b);
              }}
            >
              {showNotes && b.guard && (
                <small className="condition">{b.guard}</small>
              )}
              {image && (
                <>
                  {b.art ? (
                    <Art
                      asset={b.art}
                      crop={b.crop}
                      alt={route ? "" : b.body}
                      region={part === b.id ? region : undefined}
                    />
                  ) : (
                    !route && (
                      <div className="placeholder">
                        {b.body || "Awaiting illustration"}
                      </div>
                    )
                  )}
                  {showNotes && b.art && <small>{b.body}</small>}
                </>
              )}
              {name && <strong className="speaker">{name}</strong>}
              {b.direction && b.kind === "line" && <i>({b.direction})</i>}
              {[
                "instruction",
                "briefing",
                "objective",
                "aftermath",
                "note",
                "interface",
              ].includes(b.kind) && <small>{names[b.kind] || b.kind}</small>}
              {b.kind === "option" && choose ? (
                <button
                  className={route?.includes(b.cue) ? "primary" : "subtle"}
                  onClick={() => choose(b.cue)}
                >
                  {b.body}
                </button>
              ) : (
                <Text text={image ? b.caption : b.body} />
              )}
              {showNotes && b.kind === "option" && <small>{b.cue}</small>}
            </div>
          );
        })}
    </div>
  );
}
export function ManuscriptCard({
  p,
  library,
  selected,
  select,
  speaker,
  part,
  extra,
  region,
}: {
  p: Page;
  library: Page[];
  selected: boolean;
  select: (v?: Block) => void;
  speaker: string;
  part: string;
  extra: ReactNode;
  region?: number[];
}) {
  const [notes, setNotes] = useState(false);
  return (
    <article
      className={"sheet " + (selected ? "selected" : "")}
      onClick={() => select()}
    >
      <div className="row sheetHead">
        <small>
          <Icon kind={p.kind} />
          {p.kind}
        </small>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setNotes(!notes);
          }}
        >
          {notes ? "Hide notes" : "Notes"}
        </button>
        {extra}
      </div>
      <h1>{p.title}</h1>
      {notes && (
        <aside>
          {p.synopsis}
          <p>{p.notes || "No editorial notes"}</p>
        </aside>
      )}
      <Writing
        p={p}
        library={library}
        select={select}
        showNotes={notes}
        part={selected ? part : ""}
        speaker={speaker}
        region={region}
      />
      {!p.parts.length && <i>{p.synopsis || "Outline"}</i>}
    </article>
  );
}
