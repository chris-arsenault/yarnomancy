export type Stage =
  | "opening"
  | "introduction"
  | "briefing"
  | "gameplay"
  | "debrief"
  | "interlude"
  | "ending";
export interface Passage {
  id: string;
  kind: string;
  guard: string;
  text?: string;
  caption?: string;
  direction?: string;
  sets?: string;
  game?: { key: string; trigger: string };
  speaker?: string;
  alt?: string;
  art?: string;
  crop?: number[];
  span?: number;
  height?: number;
  balloons?: { text: string; speaker: string; x: number; y: number }[];
}
export interface Page {
  id: string;
  kind: string;
  layout: string;
  parts: Passage[];
  subject: string;
  guard: string;
  fields: Record<string, string>;
  audio: string;
  parent?: string;
  game: {
    key: string;
    location: string;
    title: string;
    after: string;
    site: string;
  };
}
export interface Screen {
  id: string;
  level: string;
  stage: Stage;
  guard: string;
  pages: Page[];
}
export interface Data {
  format: number;
  edition: string;
  experience: string;
  levels: { id: string; title: string; location: string; parents: string[] }[];
  screens: Screen[];
  journal: Page[];
  banter: Page[];
  discoveries: Page[];
  cast: Record<string, { name: string; portrait: string }>;
  outcomes: { guard: string; sets: string }[];
  inputs: string[];
  consumes: string[];
  assets: string[];
}
export interface Package {
  data: Data;
  assets: Record<string, string>;
}
export type Route = readonly string[];
export interface Context {
  level: string;
  state: Route;
  completed: Route;
}
export function matches(guard: string, route: Route) {
  return guard
    .trim()
    .split(/\s+/)
    .every((term) => {
      if (!term) return true;
      let key = "";
      return term.split("|").some((raw) => {
        const negative = raw.startsWith("!");
        const [name, value] = (negative ? raw.slice(1) : raw).split("=");
        if (value !== undefined) key = name;
        return route.includes(key + "=" + (value ?? name)) !== negative;
      });
    });
}
function visible(page: Page, state: Route): Page[] {
  if (!matches(page.guard, state)) return [];
  const parts = page.parts.filter((p) => matches(p.guard, state));
  return parts.length || page.audio || Object.keys(page.fields).length
    ? [{ ...page, parts }]
    : [];
}
export function draw<T>(list: T[], seed: number, salt: string) {
  let x = seed >>> 0;
  for (const char of salt) x = Math.imul(x ^ char.charCodeAt(0), 16777619);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return list[((x ^ (x >>> 16)) >>> 0) % list.length] as T | undefined;
}
export function loadCampaign({ data, assets }: Package) {
  if (data.format !== 1 || !data.levels.length)
    throw Error("Unsupported .yarn campaign");
  function resolve(route: Route) {
    const state = [...route];
    const keys = new Set(route.map((x) => x.split("=")[0]));
    for (const rule of data.outcomes) {
      const key = rule.sets.split("=")[0];
      if (!keys.has(key) && matches(rule.guard, state)) {
        state.push(rule.sets);
        keys.add(key);
      }
    }
    return state;
  }
  function levelInfo(id: string) {
    const level = data.levels.find((l) => l.id === id);
    if (!level) throw Error("Unknown level " + id);
    return level;
  }
  function stage(id: string, stage: Stage, route: Route) {
    const state = resolve(route);
    return data.screens
      .filter(
        (s) => s.stage === stage && s.level === id && matches(s.guard, state),
      )
      .map((s) => ({ ...s, pages: s.pages.flatMap((p) => visible(p, state)) }))
      .filter((s) => s.pages.length);
  }
  function available(list: Page[], context: Context) {
    const level = levelInfo(context.level);
    const state = resolve(context.state);
    return list
      .filter(
        (p) =>
          (!p.parent || level.parents.includes(p.parent)) &&
          (!p.game.after || context.completed.includes(p.game.after)),
      )
      .flatMap((p) => visible(p, state));
  }
  function level(id: string, route: Route) {
    const parts = (s: Stage) =>
      stage(id, s, route).flatMap((x) => x.pages.flatMap((p) => p.parts));
    const board = parts("gameplay");
    const objectives = board.filter(
      (x) => x.kind === "objective" || x.kind === "optional",
    );
    const event = (trigger: string) =>
      board.filter((x) => x.game?.trigger === trigger);
    return {
      ...levelInfo(id),
      objectives,
      event,
      objective(key: string) {
        const task = objectives.find((x) => x.game?.key === key);
        if (!task) throw Error("Missing objective " + id + "/" + key);
        return {
          ...task,
          onProgress: (n: number, done: boolean) => [
            ...event(key + "." + n),
            ...(done ? event(key) : []),
          ],
        };
      },
      get briefing() {
        return parts("briefing");
      },
      get introduction() {
        return stage(id, "introduction", route);
      },
      get debrief() {
        return stage(id, "debrief", route);
      },
      get interlude() {
        return stage(id, "interlude", route);
      },
    };
  }
  function record(route: Route, term: string) {
    const prefix = term.split("=")[0] + "=";
    return [...route.filter((t) => !t.startsWith(prefix)), term];
  }
  return {
    data,
    assets,
    resolve,
    level,
    stage,
    record,
    opening: (state: Route) => stage("", "opening", state),
    ending: (state: Route) => stage("", "ending", state),
    character: (id: string) => data.cast[id],
    choose(route: Route, screen: Screen, term: string) {
      if (
        !screen.pages.some((p) =>
          p.parts.some((b) => b.kind === "option" && b.sets === term),
        )
      )
        throw Error("Unavailable decision");
      return record(route, term);
    },
    journal(route: Route, completed: Route, found: Route = []) {
      const state = resolve(route);
      const ordered = data.journal
        .filter((p) => !p.game.after || completed.includes(p.game.after))
        .flatMap((p) => visible(p, state));
      return [
        ...ordered,
        ...data.discoveries
          .filter((p) => found.includes(p.id))
          .map((p) => ({
            ...p,
            parts: p.parts.filter((b) => matches(b.guard, state)),
          })),
      ];
    },
    discoveries(context: Context & { found: Route }) {
      return available(data.discoveries, context).filter(
        (p) => !context.found.includes(p.id),
      );
    },
    banter(
      context: Context & { participants: Route; played: Route; seed: number },
    ) {
      const choices = available(data.banter, context).filter(
        (p) =>
          !context.played.includes(p.id) &&
          p.parts.every(
            (b) => !b.speaker || context.participants.includes(b.speaker),
          ),
      );
      return draw(
        choices,
        context.seed,
        context.level + "." + context.played.length,
      );
    },
  };
}
