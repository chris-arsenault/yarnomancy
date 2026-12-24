import { useState, useEffect } from "react";
import { MessagesSquare } from "lucide-react";
import {
  api,
  page,
  type Block,
  type Revision,
  type State,
  type Page,
  type Finding,
  type Command,
  type Place,
} from "./model";
import { Profile } from "./Library";
import { Art, Rect, Modal } from "./ui";
import { Text, Writing } from "./Reading";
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
  const [original, setOriginal] = useState<Page>();
  const [error, setError] = useState("");
  const [body, setBody] = useState(""),
    [status, setStatus] = useState(f.status);
  return (
    <section className="thread">
      <div className="row">
        <small className="badge">{f.status}</small>
        <small>{f.round}</small>
        <div className="spacer" />
        {f.reference_version ? (
          <button
            onClick={() =>
              api<Page>("reference_revision", {
                id: f.page,
                reference_version: f.reference_version,
              })
                .then(setOriginal)
                .catch((x) => setError(String(x)))
            }
          >
            Original · v{f.reference_version}
          </button>
        ) : (
          <button onClick={history}>v{f.revision}</button>
        )}
        {error && <p role="alert">{error}</p>}
        {original && (
          <Modal
            title="Reviewed version"
            close={() => setOriginal(undefined)}
            wide
          >
            <div className="pad">
              <Profile entry={original} library={data.book.library} />
            </div>
          </Modal>
        )}
      </div>
      {jump && (
        <button className="link" onClick={jump}>
          {[...data.book.pages, ...data.book.library].find(
            (p) => p.id === f.page,
          )?.title || "Original location"}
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
  blind = false,
  data,
  place,
  p,
  part,
  quote,
  save,
  history,
}: {
  data: State;
  place?: Place;
  blind?: boolean;
  p: Page;
  part: string;
  quote: string;
  save: Command;
  history: (n: number) => void;
}) {
  const [round, setRound] = useState("Editorial"),
    [comment, setComment] = useState(""),
    [region, setRegion] = useState<number[]>([]),
    [through, setThrough] = useState("");
  const [compare, setCompare] = useState(false);
  const current = p.parts.find((b) => b.id === part);
  const findings = data.findings.filter(
    (f) => f.page === p.id && (!f.placement || f.placement === place?.id),
  );
  return (
    <div className="reviews">
      <small>
        <MessagesSquare /> Comments ({findings.length})
      </small>
      <label>
        Review round
        <input value={round} onChange={(e) => setRound(e.target.value)} />
      </label>
      {!blind && current && (
        <label>
          From passage {p.parts.indexOf(current) + 1} through
          <select value={through} onChange={(e) => setThrough(e.target.value)}>
            <option value="">This passage</option>
            {p.parts.slice(p.parts.indexOf(current) + 1).map((x, i) => (
              <option key={x.id} value={x.id}>
                {p.parts.indexOf(current) + i + 2} · {x.body.slice(0, 26)}
              </option>
            ))}
          </select>
        </label>
      )}
      {current && place && (
        <button className="link" onClick={() => setCompare(true)}>
          {current.kind === "line" ? "Compare exchange" : "Compare selection"}
        </button>
      )}
      {compare && (
        <Modal title="Compare exchange" wide close={() => setCompare(false)}>
          <CompareExchange {...{ data, p, part, through }} />
        </Modal>
      )}
      {current?.art && (
        <details>
          <summary>Mark a region</summary>
          <Art asset={current.art} crop={current.crop} region={region} />
          <Rect value={region} onChange={setRegion} />
        </details>
      )}
      {!blind && (quote || current) && (
        <blockquote>{quote || current?.caption || current?.body}</blockquote>
      )}
      <textarea
        rows={3}
        placeholder={
          current
            ? "Comment on selection"
            : place
              ? "Comment on this card"
              : "Comment on this entry"
        }
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      <button
        className="primary"
        disabled={!comment.trim() || (!!part && !current)}
        onClick={async () => {
          if (
            await save("comment_on_story", {
              placement: place?.id,
              reference_version: place ? undefined : p.version,
              page_id: p.id,
              part_id: current?.id,
              through,
              region,
              round,
              quote: blind
                ? ""
                : quote || current?.caption || current?.body || "",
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
      {findings
        .filter((f) => !blind || f.part === part)
        .map((f) => (
          <Thread
            f={f}
            key={f.id}
            data={data}
            save={save}
            history={() => history(f.revision)}
          />
        ))}
    </div>
  );
}

type Extracted = {
  parts: Block[];
  cast: { id: string; title: string }[];
  previous?: Block;
  next?: Block;
};
function CompareExchange({
  data,
  p,
  part,
  through,
}: {
  data: State;
  p: Page;
  part: string;
  through: string;
}) {
  const [versions, setVersions] = useState<Revision[]>([]);
  const [at, setAt] = useState(0);
  const [pair, show] = useState<{ before?: Extracted; after?: Extracted }>();
  const [error, setError] = useState("");
  const edition = data.edition.id;
  useEffect(() => {
    api<Revision[]>("read_history", { edition })
      .then((v) => {
        setVersions(v.slice(1));
        setAt(v[1]?.id || 0);
      })
      .catch((x) => setError(String(x)));
  }, [edition]);
  useEffect(() => {
    let skip = false;
    if (at)
      api<NonNullable<typeof pair>>("compare_exchange", {
        edition,
        page_id: p.id,
        part_id: part,
        through,
        at,
      })
        .then((x) => {
          if (!skip) {
            show(x);
            setError("");
          }
        })
        .catch((x) => {
          if (!skip) setError(String(x));
        });
    return () => {
      skip = true;
    };
  }, [at, through, edition, p.id, part]);
  return (
    <div className="pad">
      <label>
        Earlier revision
        <select value={at} onChange={(e) => setAt(+e.target.value)}>
          {versions.map((r) => (
            <option key={r.id} value={r.id}>
              v{r.id} · {r.summary}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        pair && (
          <div className="compare">
            {[pair.before, pair.after].map((v, i) => (
              <section key={i}>
                <small>{i ? "Current" : "Earlier"}</small>
                {v ? (
                  <>
                    <p className="muted">{v.previous?.body}</p>
                    <Writing
                      p={{ ...p, parts: v.parts }}
                      library={v.cast.map((c) => ({
                        ...page("Character", c.title),
                        id: c.id,
                      }))}
                    />
                    <p className="muted">{v.next?.body}</p>
                  </>
                ) : (
                  <p>Absent from this revision</p>
                )}
              </section>
            ))}
          </div>
        )
      )}
    </div>
  );
}
