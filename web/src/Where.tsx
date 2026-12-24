import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  BookX,
  ChevronDown,
  ChevronRight,
  Diff,
  GitBranch,
  GitBranchPlus,
  Globe,
  Layers,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react";
import { api, type Catalog, type Edition } from "./model";
import { useQuery } from "@tanstack/react-query";
import { catalogQuery, worldKey } from "./query";
import { store, useCatalog, useStudio } from "./store";
import { Ask, Item, pop, shut } from "./ui";
import { go, levelOf } from "./studio";
import { example } from "./example";
import { round } from "./Comments";

const open = (id: string) => void store.open(id).catch(() => {});
// One row per manuscript, preferring the edition people work in.
export function manuscripts(cat: Catalog, world?: string, removed = false) {
  return [
    ...new Map(
      cat.editions
        .filter((e) => (!world || e.world === world) && e.removed === removed)
        .sort((a, b) => Number(b.frozen) - Number(a.frozen))
        .map((e) => [e.product, e]),
    ).values(),
  ].sort((a, b) => a.title.localeCompare(b.title));
}
// Return to the manuscript last used in a world.
function enter(cat: Catalog, world: string) {
  const last = localStorage.getItem("last/" + world);
  const known =
    last === worldKey(world) ||
    cat.editions.some((e) => e.id === last && !e.removed && e.world === world);
  open(known ? last! : manuscripts(cat, world)[0]?.id || worldKey(world));
}
async function change(op: string, args: Record<string, unknown>, said: string) {
  try {
    await store.call(op, args);
    await store.catalog();
    await store.refresh();
    store.say(said);
    return true;
  } catch {
    // The reason is shown in the status bar.
    return false;
  }
}
async function begin(world: string, title: string) {
  try {
    const made = await api<{ edition: string }>("start_manuscript", {
      world,
      title,
    });
    await store.open(made.edition);
  } catch (x) {
    store.fail(x);
  }
}
async function createWorld(title: string) {
  const made = await api<{ world: string }>("create_world", { title });
  return made.world;
}
// The first screen: name a world and the manuscript that takes place in it.
export function GoneWorlds() {
  const gone = useCatalog()!.worlds.filter((w) => w.removed);
  if (!gone.length) return null;
  return (
    <section className="gone">
      <h3>Deleted worlds</h3>
      {gone.map((w) => (
        <div className="row" key={w.id}>
          <Globe aria-hidden />
          <span>{w.title}</span>
          <button className="link" onClick={() => void restoreWorld(w)}>
            Restore
          </button>
        </div>
      ))}
    </section>
  );
}
async function restoreWorld(w: { id: string; title: string }) {
  try {
    await api("update_world", { world: w.id, removed: false });
    await store.open(worldKey(w.id));
    store.say("Restored " + w.title);
  } catch (x) {
    store.fail(x);
  }
}
async function restoreManuscript(x: Edition) {
  if (
    await change(
      "update_manuscript",
      { manuscript: x.product, removed: false },
      "",
    )
  ) {
    await store.open(x.id).catch(() => {});
    store.say("Restored " + x.title);
  }
}
export function newManuscript(at: Element) {
  const world = useStudio.getState().state!.edition.world;
  pop(
    at,
    "New manuscript",
    <Ask
      label="Manuscript title"
      go="Start"
      done={(title) => void begin(world, title)}
    />,
  );
}
async function removeWorld(e: Edition) {
  const world = { id: e.world, title: e.world_title };
  if (!(await change("update_world", { world: e.world, removed: true }, "")))
    return;
  await store.open().catch(() => {});
  store.say(
    "Deleted " + world.title,
    "Restore",
    () => void restoreWorld(world),
  );
}
export function Begin() {
  const [world, setWorld] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="card fresh"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const id = await createWorld(world.trim());
          if (title.trim()) await begin(id, title.trim());
          else await store.open(worldKey(id));
        } catch (x) {
          store.fail(x);
        }
        setBusy(false);
      }}
    >
      <label>
        World
        <input
          className="big"
          placeholder="Such as Bellwater"
          value={world}
          onChange={(e) => setWorld(e.target.value)}
        />
      </label>
      <label>
        First manuscript, if you have one in mind
        <input
          className="big"
          placeholder="Such as The Last Light"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <button className="go" disabled={busy || !world.trim()}>
        Start
      </button>
    </form>
  );
}
function useWhere() {
  // Agents can add worlds and manuscripts while this window is open.
  const { data } = useQuery({ ...catalogQuery, refetchOnMount: "always" });
  return { cat: data!, e: useStudio().state!.edition };
}
function WorldMenu({ at }: { at: Element }) {
  const { cat, e } = useWhere();
  const worlds = cat.worlds.filter((w) => !w.removed);
  const gone = cat.worlds.filter((w) => w.removed);
  const inside = manuscripts(cat, e.world).length;
  const general = e.world === "general";
  return (
    <>
      <div className="list">
        {worlds.map((w) => {
          const n = manuscripts(cat, w.id).length;
          return (
            <Item
              key={w.id}
              icon={Globe}
              on={w.id === e.world}
              run={() => w.id !== e.world && enter(cat, w.id)}
            >
              {w.title}
              <small>
                {n
                  ? n + (n === 1 ? " manuscript" : " manuscripts")
                  : "No manuscripts"}
              </small>
            </Item>
          );
        })}
      </div>
      <Item icon={Layers} on={general} run={() => open(worldKey("general"))}>
        General
        <small>Applies in every world</small>
      </Item>
      <hr />
      <Item
        icon={Plus}
        run={() =>
          pop(
            at,
            "New world",
            <Ask
              label="World name"
              go="Create"
              done={(title) =>
                void createWorld(title).then(
                  (id) => open(worldKey(id)),
                  (x) => store.fail(x),
                )
              }
            />,
          )
        }
      >
        New world…
      </Item>
      {!general && (
        <>
          <Item
            icon={Pencil}
            run={() =>
              pop(
                at,
                "Rename world",
                <Ask
                  label="World name"
                  start={e.world_title}
                  go="Rename"
                  done={(title) =>
                    void change(
                      "update_world",
                      { world: e.world, title },
                      "Renamed the world " + title,
                    )
                  }
                />,
              )
            }
          >
            Rename {e.world_title}…
          </Item>
          <Item
            icon={Trash2}
            bad
            disabled={inside > 0}
            run={() => {
              const n = store.book.library.filter(
                (p) => !p.removed && levelOf(p) === "world",
              ).length;
              if (!n) return void removeWorld(e);
              pop(
                at,
                "Delete " + e.world_title,
                <div className="card">
                  <p>
                    {n === 1 ? "1 entry goes" : n + " entries go"} with it. You
                    can restore the world later, with everything in it.
                  </p>
                  <button
                    className="go bad"
                    data-first
                    onClick={() => {
                      shut();
                      void removeWorld(e);
                    }}
                  >
                    Delete {e.world_title}
                  </button>
                </div>,
              );
            }}
          >
            Delete {e.world_title}
            {inside > 0 && <small>Has manuscripts</small>}
          </Item>
        </>
      )}
      {!cat.editions.some((x) => x.title === "The Last Light") && (
        <Item
          icon={BookOpen}
          run={() =>
            void example().then(
              (id) => store.open(id),
              (x) => store.fail(x),
            )
          }
        >
          Add the sample world
        </Item>
      )}
      {gone.length > 0 && (
        <Item
          icon={Undo2}
          run={() =>
            pop(
              at,
              "Deleted worlds",
              <>
                <h4>Restore a world</h4>
                {gone.map((w) => (
                  <Item
                    key={w.id}
                    icon={Globe}
                    run={() => void restoreWorld(w)}
                  >
                    {w.title}
                  </Item>
                ))}
              </>,
            )
          }
        >
          Deleted worlds…
        </Item>
      )}
    </>
  );
}
function ManuscriptMenu({ at }: { at: Element }) {
  const { cat, e } = useWhere();
  const here = manuscripts(cat, e.world);
  const gone = manuscripts(cat, e.world, true);
  const others = cat.worlds.filter((w) => !w.removed && w.id !== e.world);
  return (
    <>
      <div className="list">
        {here.map((x) => (
          <Item
            key={x.product}
            icon={BookOpen}
            on={x.product === e.product}
            run={() => x.product !== e.product && open(x.id)}
          >
            {x.title}
          </Item>
        ))}
      </div>
      <Item
        icon={Globe}
        on={!e.product}
        run={() => e.product && open(worldKey(e.world))}
      >
        All of {e.world_title}
        <small>What every manuscript here shares</small>
      </Item>
      <hr />
      <Item icon={Plus} run={() => newManuscript(at)}>
        New manuscript…
      </Item>
      {e.product && (
        <>
          <Item
            icon={Pencil}
            run={() =>
              pop(
                at,
                "Rename manuscript",
                <Ask
                  label="Manuscript title"
                  start={e.title}
                  go="Rename"
                  done={(title) =>
                    void change(
                      "update_manuscript",
                      { manuscript: e.product, title },
                      "Renamed the manuscript " + title,
                    )
                  }
                />,
              )
            }
          >
            Rename…
          </Item>
          {others.length > 0 && (
            <Item
              icon={ArrowRight}
              run={() =>
                pop(
                  at,
                  "Move to another world",
                  <>
                    <h4>Move {e.title} to</h4>
                    <div className="list">
                      {others.map((w) => (
                        <Item
                          key={w.id}
                          icon={Globe}
                          run={() =>
                            void change(
                              "update_manuscript",
                              { manuscript: e.product, world: w.id },
                              "Moved to " + w.title,
                            )
                          }
                        >
                          {w.title}
                        </Item>
                      ))}
                    </div>
                  </>,
                )
              }
            >
              Move to another world…
            </Item>
          )}
          <Item
            icon={Trash2}
            bad
            run={async () => {
              const done = await change(
                "update_manuscript",
                { manuscript: e.product, removed: true },
                "",
              );
              if (!done) return;
              await store.open(worldKey(e.world)).catch(() => {});
              store.say(
                "Deleted " + e.title,
                "Restore",
                () => void restoreManuscript(e),
              );
            }}
          >
            Delete {e.title}
          </Item>
        </>
      )}
      {gone.length > 0 && (
        <Item
          icon={Undo2}
          run={() =>
            pop(
              at,
              "Deleted manuscripts",
              <>
                <h4>Restore a manuscript</h4>
                {gone.map((x) => (
                  <Item
                    key={x.product}
                    icon={BookX}
                    run={() => void restoreManuscript(x)}
                  >
                    {x.title}
                  </Item>
                ))}
              </>,
            )
          }
        >
          Deleted manuscripts…
        </Item>
      )}
    </>
  );
}
function VersionMenu({ at }: { at: Element }) {
  const { cat, e } = useWhere();
  const create = (op: string, name: string) =>
    void store.call<{ edition: string }>(op, { name }).then(
      (x) => store.open(x.edition),
      () => {},
    );
  return (
    <>
      <div className="list">
        {cat.editions
          .filter((x: Edition) => x.product === e.product)
          .map((x) => (
            <Item
              key={x.id}
              icon={x.frozen ? Lock : GitBranch}
              on={x.id === e.id}
              run={() => open(x.id)}
            >
              {x.name}
              {x.frozen && <small>Frozen</small>}
            </Item>
          ))}
      </div>
      <hr />
      <Item icon={Diff} run={() => go("Compare", { since: 0 })}>
        See what changed
      </Item>
      <Item
        icon={GitBranchPlus}
        run={() =>
          pop(
            at,
            "New version",
            <Ask
              label="Version name"
              go="Start"
              done={(v) => create("branch_edition", v)}
            />,
          )
        }
      >
        Try a different version…
      </Item>
      <Item
        icon={Lock}
        run={() =>
          pop(
            at,
            "Freeze",
            <Ask
              label="Name, such as First reading"
              go="Freeze"
              done={(v) => create("freeze_milestone", v)}
            />,
          )
        }
      >
        Freeze a copy…
      </Item>
      <Item
        icon={MessageSquare}
        run={() =>
          pop(
            at,
            "Review round",
            <Ask
              label="Review round"
              start={round()}
              go="Set"
              done={(v) => {
                localStorage.setItem("round", v);
                store.say("New comments go to " + v);
                shut();
              }}
            />,
          )
        }
      >
        Review round: {round()}
      </Item>
    </>
  );
}
// World, then the manuscript in it, then the version of that manuscript.
export function Where() {
  const e = useStudio().state!.edition;
  const general = e.world === "general";
  return (
    <div className="where">
      <button
        className="ed one"
        aria-label="Where you are"
        onClick={(x) => {
          const at = x.currentTarget;
          pop(
            at,
            "Where you are",
            <>
              <Item
                icon={general ? Layers : Globe}
                run={() => pop(at, "World", <WorldMenu at={at} />)}
              >
                {e.world_title}
                <small>World</small>
              </Item>
              {!general && (
                <Item
                  icon={BookOpen}
                  run={() => pop(at, "Manuscript", <ManuscriptMenu at={at} />)}
                >
                  {e.title || "All of " + e.world_title}
                  <small>Manuscript</small>
                </Item>
              )}
              {e.product && (
                <Item
                  icon={e.frozen ? Lock : GitBranch}
                  run={() => pop(at, "Version", <VersionMenu at={at} />)}
                >
                  {e.name}
                  <small>Version</small>
                </Item>
              )}
            </>,
          );
        }}
      >
        <span>
          <b>{e.title || (general ? "General" : "All of " + e.world_title)}</b>
          <small>
            {e.product
              ? e.world_title + " · " + e.name
              : general
                ? "Applies in every world"
                : "World"}
          </small>
        </span>
        <ChevronDown aria-hidden />
      </button>
      <button
        className="ed world"
        aria-label={"World: " + e.world_title}
        data-tip="World"
        onClick={(x) =>
          pop(x.currentTarget, "World", <WorldMenu at={x.currentTarget} />)
        }
      >
        {general ? <Layers aria-hidden /> : <Globe aria-hidden />}
        <span>{e.world_title}</span>
        <ChevronDown aria-hidden />
      </button>
      {!general && (
        <>
          <ChevronRight className="sep" aria-hidden />
          <button
            className={"ed title" + (e.product ? "" : " no")}
            aria-label={"Manuscript: " + (e.title || "all of " + e.world_title)}
            data-tip="Manuscript"
            onClick={(x) =>
              pop(
                x.currentTarget,
                "Manuscript",
                <ManuscriptMenu at={x.currentTarget} />,
              )
            }
          >
            <span>{e.title || "All of " + e.world_title}</span>
            <ChevronDown aria-hidden />
          </button>
        </>
      )}
      {e.product && (
        <>
          <ChevronRight className="sep" aria-hidden />
          <button
            className="ed version"
            aria-label={"Version: " + e.name}
            data-tip="Version"
            onClick={(x) =>
              pop(
                x.currentTarget,
                "Version",
                <VersionMenu at={x.currentTarget} />,
              )
            }
          >
            {e.frozen ? <Lock aria-hidden /> : <GitBranch aria-hidden />}
            <span>{e.name}</span>
            <ChevronDown aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}
