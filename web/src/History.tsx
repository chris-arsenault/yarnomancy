import { useState, useEffect } from "react";
import {
  api,
  type State,
  type Catalog,
  type Command,
  type Revision,
  type Page,
} from "./model";
import { Writing } from "./Reading";
import { Art } from "./ui";
export function History({
  data,
  cat,
  start,
  save,
}: {
  data: State;
  cat: Catalog;
  start: number;
  save: Command;
}) {
  const [old, setOld] = useState<State>(),
    [versions, setVersions] = useState<Revision[]>([]),
    [error, setError] = useState(""),
    [target, setTarget] = useState(start ? "v" + start : ""),
    [name, setName] = useState(""),
    [kind, setKind] = useState("branch_edition");
  const e = data.edition;
  useEffect(() => {
    api<Revision[]>("read_history", { edition: e.id })
      .then((v) => {
        setVersions(v);
        if (!target && v.length > 1) setTarget("v" + v[1].id);
      })
      .catch((x) => setError(String(x)));
  }, [e.id, e.head]);
  const rev = target.startsWith("v") ? Number(target.slice(1)) : 0;
  useEffect(() => {
    let ignore = false;
    setOld(undefined);
    if (target)
      api<State>(
        "read_edition",
        rev ? { edition: e.id, at: rev } : { edition: target.slice(1) },
      )
        .then((x) => {
          if (!ignore) setOld(x);
        })
        .catch((x) => setError(String(x)));
    return () => {
      ignore = true;
    };
  }, [target, e.id]);
  return (
    <div className="history">
      <h1>Versions</h1>
      <div className="row wrap">
        <select
          aria-label="Create version"
          value={kind}
          onChange={(ev) => setKind(ev.target.value)}
        >
          <option value="branch_edition">Branch current</option>
          <option value="freeze_milestone">Freeze milestone</option>
          {!!rev && <option value="restore">Branch from v{rev}</option>}
        </select>
        <input
          value={name}
          placeholder="Version name"
          onChange={(ev) => setName(ev.target.value)}
        />
        <button
          className="primary"
          disabled={!name.trim()}
          onClick={() =>
            save(kind === "restore" ? "branch_edition" : kind, {
              name,
              at: kind === "restore" ? rev : 0,
            })
          }
        >
          Create
        </button>
      </div>
      <h2>Compare with {e.name}</h2>
      <select
        aria-label="Compare version"
        value={target}
        onChange={(ev) => setTarget(ev.target.value)}
      >
        <option value="">Choose edition or revision</option>
        {cat.editions
          .filter((x) => x.product === e.product && x.id !== e.id)
          .map((x) => (
            <option key={x.id} value={"e" + x.id}>
              {x.name}
            </option>
          ))}
        {versions.map((x) => (
          <option key={x.id} value={"v" + x.id}>
            v{x.id} · {x.summary} · {x.author} ·{" "}
            {new Date(x.created).toLocaleString()}
            {x.basis ? " from v" + x.basis : ""}
          </option>
        ))}
      </select>
      {error && <p className="error">{error}</p>}
      {old && (
        <>
          <div className="compare">
            <h3>
              {old.edition.name} · v{old.at}
            </h3>
            <h3>
              {e.name} · v{e.head}
            </h3>
          </div>
          <div className="compare">
            {[old, data].map((x, i) => (
              <ol key={i}>
                {x.book.order.map((o) => (
                  <li key={o.id}>
                    {x.book.pages.find((p) => p.id === o.page)?.title} {o.guard}
                  </li>
                ))}
              </ol>
            ))}
          </div>
          {[
            ...new Set(
              [old, data].flatMap((x) =>
                [...x.book.pages, ...x.book.library].map((p) => p.id),
              ),
            ),
          ].map((id) => {
            const pair = [old, data].map((x) =>
              [...x.book.pages, ...x.book.library].find((p) => p.id === id),
            );
            function render(p: Page | undefined, i: number) {
              return p ? (
                <section key={i}>
                  <h2>{p.title}</h2>
                  {p.cover && <Art asset={p.cover} />}
                  <p>{p.synopsis}</p>
                  <p>{p.notes}</p>
                  <Writing
                    p={p}
                    library={[old!, data][i].book.library}
                    showNotes
                  />
                </section>
              ) : (
                <em key={i}>Absent</em>
              );
            }
            return (
              <details key={id} open={pair[0]?.version !== pair[1]?.version}>
                <summary>
                  {(pair[0] || pair[1])?.title} ·{" "}
                  {pair[0]?.version === pair[1]?.version
                    ? "Unchanged"
                    : "Changed"}
                </summary>
                <div className="compare">{pair.map(render)}</div>
              </details>
            );
          })}
        </>
      )}
    </div>
  );
}
