import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Copy, Glasses } from "lucide-react";
import {
  api,
  type BlindReading,
  type Effects,
  type Report,
  type Spot,
} from "./model";
import { client } from "./query";
import { config } from "./session";
import { store, useStudio } from "./store";
import { Glyph, pop, shut } from "./ui";
import { name, go, jump, openEntry, outcomes, when } from "./studio";
import { Route } from "./Read";

const say = (n: number, w: string) =>
  n.toLocaleString() + " " + w + (n === 1 ? "" : "s");
const later = (n: number | null) =>
  n === null
    ? "a discovery or draft"
    : n === 0
      ? "on this page"
      : n < 0
        ? say(-n, "page") + " earlier"
        : say(n, "page") + " later";

// Ask the server about the edition as it stands, saving what was typed first.
function useAnswer<T>(op: string, args: Record<string, unknown> = {}) {
  const { state } = useStudio();
  const edition = state!.key;
  const head = "head" in state!.selection ? state!.selection.head : 0;
  return useQuery({
    queryKey: [op, edition, head, args],
    queryFn: async () => {
      await store.flush();
      return api<T>(op, { edition, ...args });
    },
    staleTime: 0,
  });
}
const Problem = ({ error }: { error: Error }) => (
  <p role="alert">{error.message}</p>
);

export function Follow({ choice }: { choice: string }) {
  const { data, error } = useAnswer<Effects>("follow_choice", { choice });
  if (error) return <Problem error={error} />;
  if (!data) return <p className="none">Looking…</p>;
  return (
    <div className="list wide follow">
      {data.answers.map((a) => (
        <section key={a.sets}>
          <h4>{a.text}</h4>
          {a.changes.map((c, i) => (
            <button
              className="r"
              key={i}
              onClick={() => {
                shut();
                jump(c.placement, c.part || "");
              }}
            >
              <span>
                {c.part ? c.text || c.title : "Shows " + c.title}
                <small>
                  {c.part ? c.title + ", " : ""}
                  {later(c.cards_later)}
                </small>
              </span>
            </button>
          ))}
          {a.gameplay?.map((t) => (
            <p key={t}>Gameplay · {t}</p>
          ))}
          {!a.gameplay?.length && !a.changes.length && (
            <p className="none">Changes nothing later.</p>
          )}
        </section>
      ))}
    </div>
  );
}
function Part({
  title,
  n,
  children,
}: {
  title: string;
  n?: number;
  children: ReactNode;
}) {
  if (n === 0) return null;
  return (
    <section className="part" aria-label={title}>
      <h3>
        {title}
        {n !== undefined && <b className="n">{n}</b>}
      </h3>
      {children}
    </section>
  );
}
const Row = ({
  text,
  note,
  run,
}: {
  text: string;
  note?: string;
  run: () => void;
}) => (
  <button className="r" onClick={run}>
    <span>{text}</span>
    {note && <small>{note}</small>}
  </button>
);
// A story planned without causes lists every beat, so start with a few.
function Some({ children }: { children: ReactNode[] }) {
  const [all, set] = useState(false);
  const few = all || children.length <= 10;
  return (
    <>
      {few ? children : children.slice(0, 8)}
      {!few && (
        <button className="link" onClick={() => set(true)}>
          Show all {children.length}
        </button>
      )}
    </>
  );
}
const spots = (list: Spot[]) =>
  list.map((x) => (
    <Row
      key={x.placement + (x.part || "")}
      text={x.text || x.title}
      note={[x.part && x.title, x.routes && x.routes + " routes"]
        .filter(Boolean)
        .join(", ")}
      run={() => jump(x.placement, x.part)}
    />
  ));

export function Check() {
  const { data, error } = useAnswer<Report>("check_story");
  if (error) return <Problem error={error} />;
  if (!data)
    return (
      <div className="ct ck">
        <h1>Check</h1>
        <p className="none">Playing every route…</p>
      </div>
    );
  const { routes, questions, characters } = data;
  const { shortest, longest } = routes;
  return (
    <div className="ct ck">
      <h1>Check</h1>
      <p className="sum">
        {routes.every
          ? say(routes.played, "route")
          : "A sample of " + say(routes.played, "route")}
        {shortest &&
          longest &&
          ", " +
            (shortest.words === longest.words
              ? say(longest.words, "word")
              : shortest.words.toLocaleString() +
                " to " +
                say(longest.words, "word")) +
            " each"}
        . These are places to look. They say nothing about how well it reads.
      </p>
      {data.integration.length > 0 && (
        <Part
          title="Game bindings and availability"
          n={data.integration.length}
        >
          {data.integration.map((issue, i) => (
            <p key={i}>{issue}</p>
          ))}
        </Part>
      )}
      <Part
        title="Choices and results nothing depends on"
        n={data.choices.length}
      >
        {data.choices.map((c) => (
          <Row
            key={c.choice + c.answers[0].sets}
            text={c.answers.map((a) => a.text).join(" / ")}
            note={c.title + (c.answers.length > 1 ? ", same result" : "")}
            run={() => jump(c.placement)}
          />
        ))}
      </Part>
      <Part title="Never reached" n={data.never_reached.length}>
        {spots(data.never_reached)}
      </Part>
      <Part
        title={
          routes.every
            ? "Rarely reached"
            : "Reached by few or no sampled routes"
        }
        n={data.rarely_reached.length}
      >
        {spots(data.rarely_reached)}
      </Part>
      <Part title="Nothing written yet" n={data.empty.length}>
        {spots(data.empty)}
      </Part>
      <Part
        title="Beats no page shows yet"
        n={data.beats_without_a_scene.length}
      >
        {data.beats_without_a_scene.map((b) => (
          <Row
            key={b.beat}
            text={b.text || "Untitled beat"}
            note={b.title}
            run={() => go("Threads", { beat: b.beat })}
          />
        ))}
      </Part>
      <Part
        title="Threads that never affect another"
        n={data.separate_threads.length}
      >
        {data.separate_threads.map((t) => (
          <Row
            key={t.plan}
            text={t.title}
            run={() => go("Threads", { beat: t.beat })}
          />
        ))}
      </Part>
      <Part
        title="Beats with no cause and no consequence"
        n={data.loose_beats.length}
      >
        <Some>
          {data.loose_beats.map((b) => (
            <Row
              key={b.beat}
              text={b.text || "Untitled beat"}
              note={b.title}
              run={() => go("Threads", { beat: b.beat })}
            />
          ))}
        </Some>
      </Part>
      <Part
        title="Annotations whose anchor no longer matches"
        n={data.broken_annotations?.length ?? 0}
      >
        {(data.broken_annotations ?? []).map((a) => (
          <Row
            key={(a.placement || a.page) + a.part}
            text={a.anchor}
            note={a.title}
            run={() =>
              a.library ? openEntry(a.page) : jump(a.placement, a.part)
            }
          />
        ))}
      </Part>
      <Part title="Questions" n={questions.length || undefined}>
        {!questions.length && (
          <p className="none">
            Open a beat in Threads and choose Question to track what the
            audience knows.
          </p>
        )}
        {questions.map((q) => (
          <div className="ask-row" key={q.question + q.who}>
            <b>{q.question}</b>
            <small>
              {q.who !== "audience" && q.who + ". "}
              {q.raised[0]?.title
                ? "Raised in " + q.raised[0].title
                : "Not raised"}
              {q.answered[0]?.title
                ? ", answered in " + q.answered[0].title
                : ", not answered"}
              {q.cards_open !== null &&
                ", " + say(q.cards_open, "page") + " between"}
              .
            </small>
            {q.answered.map(
              (x) =>
                x.placement &&
                !!x.words?.length && (
                  <button
                    key={x.beat}
                    className="said"
                    data-tip={"Answer in " + x.title}
                    onClick={() => jump(x.placement!)}
                  >
                    {x.words.join(" ")}
                  </button>
                ),
            )}
            {q.problems.map((x, i) => (
              <button
                key={i}
                className="bad"
                onClick={() =>
                  x.placement
                    ? jump(x.placement)
                    : go("Threads", { beat: q.raised[0]?.beat || "" })
                }
              >
                {x.title ? x.title + ": " : ""}
                {x.problem} <small>{x.routes} routes</small>
              </button>
            ))}
          </div>
        ))}
      </Part>
      <Readings />
      <Part title="Who speaks" n={characters.length}>
        <table>
          <thead>
            <tr>
              <th>Character</th>
              <th>Lines</th>
              <th>Words</th>
              <th>Optional pages</th>
              <th>Longest silence</th>
            </tr>
          </thead>
          <tbody>
            {characters.map((c) => (
              <tr key={c.id}>
                <td>
                  <button className="link" onClick={() => openEntry(c.id)}>
                    {c.name}
                  </button>
                </td>
                <td>{c.lines}</td>
                <td>{c.words}</td>
                <td>{c.optional}</td>
                <td>
                  {c.longest_silence &&
                    say(c.longest_silence.cards, "page") +
                      " after " +
                      c.longest_silence.after}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Part>
    </div>
  );
}

const address = (reading: string) =>
  (config?.apiBaseUrl || location.origin) + "/mcp?reading=" + reading;
const instruction = (reading: string) =>
  "Do a blind reading. Connect to " +
  address(reading) +
  " and call continue_reading with reading " +
  reading +
  " until it says done.";
function Readings() {
  const { data, error } = useAnswer<BlindReading[]>("read_readings");
  const { state } = useStudio();
  const { book } = state!;
  const plans = book.pages.filter((p) => p.kind === "Experience");
  const [experience, select] = useState("");
  const [route, setRoute] = useState<string[]>([]);
  const [schedule, setSchedule] = useState<Record<string, string>>({});
  const screens =
    plans
      .find((p) => p.id === experience)
      ?.parts.filter((p) => p.kind === "screen") ?? [];
  const start = async (el: Element) => {
    try {
      await store.flush();
      const encounters: Record<string, string[]> = {};
      for (const [id, screen] of Object.entries(schedule))
        if (screen) (encounters[screen] ??= []).push(id);
      const r = await api<{ reading: string }>("start_reading", {
        edition: state!.key,
        ...(route.length ? { route } : {}),
        ...(experience ? { experience, encounters } : {}),
      });
      await client.invalidateQueries({ queryKey: ["read_readings"] });
      pop(el, "Blind reading", <Invite reading={r.reading} />);
    } catch (x) {
      store.fail(x);
    }
  };
  if (error) return <Problem error={error} />;
  return (
    <Part title="Blind readings">
      {plans.length > 0 && (
        <div className="kind-form">
          <label>
            Reading order
            <select
              value={experience}
              onChange={(e) => {
                select(e.target.value);
                setSchedule({});
              }}
            >
              <option value="">Story order</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          {outcomes(book).size > 0 && (
            <div className="answers">
              <span>Choices the reader makes</span>
              <button
                type="button"
                onClick={(e) =>
                  pop(
                    e.currentTarget,
                    "Choices the reader makes",
                    <Route route={route} set={setRoute} />,
                  )
                }
              >
                {route.length ? "Change choices…" : "Choose…"}
              </button>
              <small>
                {route.length
                  ? route.map((t) => when(book, t)).join(", and ") + "."
                  : "Follows the longest route unless you choose."}
              </small>
            </div>
          )}
          {experience && (
            <details>
              <summary>
                Optional encounters ·{" "}
                {Object.values(schedule).filter(Boolean).length} selected
              </summary>
              {book.order
                .filter((o) => o.mode === "unordered")
                .map((o) => (
                  <label key={o.id}>
                    {o.game?.banter ? "Banter" : "Find"} · {name(o)}
                    <select
                      value={schedule[o.id] || ""}
                      onChange={(e) =>
                        setSchedule({ ...schedule, [o.id]: e.target.value })
                      }
                    >
                      <option value="">Omit</option>
                      {screens.map((s, i) => (
                        <option key={s.id} value={s.id}>
                          {i + 1} · {s.body || s.id}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
            </details>
          )}
        </div>
      )}
      {data?.map((r) => (
        <details key={r.reading}>
          <summary>
            {r.name}
            <small>
              {r.done
                ? "Finished"
                : r.stops.filter((s) => s.notes).length +
                  " of " +
                  say(r.stops.length, "stop")}
              {r.edited_since && ", edited since"}
            </small>
          </summary>
          {!r.done && <Invite reading={r.reading} />}
          {r.stops
            .filter((s) => s.notes)
            .map((s) => (
              <div className="stop" key={s.screen || s.placement}>
                <button className="link" onClick={() => jump(s.placement)}>
                  <ArrowRight aria-hidden />
                  {s.title || "Removed"}
                </button>
                <dl>
                  {(
                    [
                      ["Understood", s.notes!.happening],
                      ["Wondered", s.notes!.wondering],
                      ["Planned to wonder", s.planned_questions.join(" ")],
                      ["Expected", s.notes!.expecting],
                      ["Stumbled on", s.notes!.stumbled],
                      ["Held by", s.notes!.held],
                    ] as const
                  ).map(
                    ([label, text]) =>
                      text && (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{text}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </div>
            ))}
        </details>
      ))}
      <button className="quiet" onClick={(e) => void start(e.currentTarget)}>
        <Glasses aria-hidden />
        Start a blind reading
      </button>
    </Part>
  );
}
function Invite({ reading }: { reading: string }) {
  const text = instruction(reading);
  return (
    <div className="card invite">
      <label>
        Give this to a fresh agent
        <span className="row">
          <input
            readOnly
            data-first
            value={text}
            onFocus={(e) => e.target.select()}
          />
          <Glyph
            icon={Copy}
            tip="Copy instruction"
            run={() =>
              navigator.clipboard?.writeText(text).then(
                () => store.say("Instruction copied"),
                () => {},
              )
            }
          />
        </span>
      </label>
    </div>
  );
}
