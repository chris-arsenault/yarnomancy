import { useState } from "react";
import { Send, MessagesSquare, Sparkles } from "lucide-react";
import {
  type State,
  type Page,
  type Finding,
  type Command,
  type Place,
} from "./model";
import { Art, Rect } from "./ui";
import { Text } from "./Reading";
export function Thread({
  f,
  data,
  save,
  jump,
  history,
}: {
  f: Finding;
  data: State;
  save: Command;
  jump?: () => void;
  history: () => void;
}) {
  const [body, setBody] = useState(""),
    [status, setStatus] = useState(f.status);
  return (
    <section className="thread">
      <div className="row">
        <small className="badge">{f.status}</small>
        <small>{f.round}</small>
        <div className="spacer" />
        <button onClick={history}>v{f.revision}</button>
      </div>
      {jump && (
        <button className="link" onClick={jump}>
          {data.book.pages.find((p) => p.id === f.page)?.title ||
            "Original location"}
        </button>
      )}
      {f.quote && <blockquote>{f.quote}</blockquote>}
      {f.replies.map((r) => (
        <div key={r.id} className="reply">
          <strong>{r.author}</strong>{" "}
          {r.addressed && <small>Revision {r.addressed}</small>}
          <Text text={r.body} />
        </div>
      ))}
      <details>
        <summary>Reply or change status</summary>
        <textarea
          aria-label="Reply"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="row">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {["open", "ready", "resolved", "rejected"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button
            className="subtle"
            disabled={!body.trim()}
            onClick={async () => {
              if (
                await save("reply_to_finding", {
                  finding: f.id,
                  last: f.replies.at(-1)!.id,
                  status,
                  body,
                  addressed: status === "ready" ? data.edition.head : 0,
                })
              )
                setBody("");
            }}
          >
            Post
          </button>
        </div>
      </details>
    </section>
  );
}
export function Review({
  data,
  place,
  p,
  part,
  quote,
  route,
  save,
  history,
  mode,
  setMode,
}: {
  data: State;
  place: Place;
  p: Page;
  part: string;
  quote: string;
  route: string[];
  save: Command;
  history: (n: number) => void;
  mode: string;
  setMode: (s: string) => void;
}) {
  const [round, setRound] = useState("Editorial"),
    [comment, setComment] = useState(""),
    [region, setRegion] = useState<number[]>([]),
    [through, setThrough] = useState("");
  const [question, setQuestion] = useState(""),
    [busy, setBusy] = useState(false);
  const current = p.parts.find((b) => b.id === part);
  const findings = data.findings.filter(
    (f) => f.page === p.id && (!f.placement || f.placement === place.id),
  );
  const chat = data.discussion.filter(
    (d) =>
      d.placement === place.id &&
      d.mode === mode &&
      d.route.join() === route.join(),
  );
  return (
    <div className="reviews">
      <div className="seg">
        <button className={!mode ? "active" : ""} onClick={() => setMode("")}>
          <MessagesSquare />
          Comments ({findings.length})
        </button>
        <button
          className={mode ? "active" : ""}
          onClick={() => setMode("first")}
        >
          <Sparkles />
          Ask editor
        </button>
      </div>
      {!mode ? (
        <>
          <label>
            Review round
            <input value={round} onChange={(e) => setRound(e.target.value)} />
          </label>
          {current && (
            <label>
              From passage {p.parts.indexOf(current) + 1} through
              <select
                value={through}
                onChange={(e) => setThrough(e.target.value)}
              >
                <option value="">This passage</option>
                {p.parts.slice(p.parts.indexOf(current) + 1).map((x, i) => (
                  <option key={x.id} value={x.id}>
                    {p.parts.indexOf(current) + i + 2} · {x.body.slice(0, 26)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {current?.art && (
            <details>
              <summary>Mark a region</summary>
              <Art asset={current.art} crop={current.crop} region={region} />
              <Rect value={region} onChange={setRegion} />
            </details>
          )}
          {(quote || current) && (
            <blockquote>
              {quote || current?.caption || current?.body}
            </blockquote>
          )}
          <textarea
            rows={3}
            placeholder={
              current ? "Comment on selection" : "Comment on this card"
            }
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button
            className="primary"
            disabled={!comment.trim()}
            onClick={async () => {
              if (
                await save("comment_on_story", {
                  placement: place.id,
                  page_id: p.id,
                  part_id: part,
                  through,
                  region,
                  round,
                  quote: quote || current?.caption || current?.body || "",
                  body: comment,
                })
              ) {
                setComment("");
                setRegion([]);
                setThrough("");
              }
            }}
          >
            Comment
          </button>
          {findings.map((f) => (
            <Thread
              f={f}
              key={f.id}
              data={data}
              save={save}
              history={() => history(f.revision)}
            />
          ))}
        </>
      ) : (
        <>
          <label>
            Reading context
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="first">First-time reader</option>
              <option value="manuscript">Whole manuscript</option>
              <option value="continuity">Continuity + library</option>
              <option value="editorial">Editorial + comments</option>
            </select>
          </label>
          <p className="muted">
            {mode === "first"
              ? "Only audience material through this card on the chosen route."
              : "Includes the full storyboard and artwork from this card."}{" "}
            Sent to the configured AI provider when you ask.
          </p>
          {chat.map((d, i) => (
            <div key={i} className="answer">
              <small>Revision {d.revision}</small>
              <strong>{d.question}</strong>
              <Text text={d.answer} />
              <button
                onClick={() => {
                  setComment(d.answer);
                  setMode("");
                }}
              >
                Use in comment
              </button>
            </div>
          ))}
          <textarea
            rows={4}
            placeholder="Discuss the writing…"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button
            className="primary"
            disabled={!question.trim() || busy}
            onClick={async () => {
              setBusy(true);
              if (
                await save("ask_editor", {
                  mode,
                  route,
                  placement: place.id,
                  question,
                })
              )
                setQuestion("");
              setBusy(false);
            }}
          >
            <Send />
            {busy ? "Reading…" : "Ask editor"}
          </button>
        </>
      )}
    </div>
  );
}
