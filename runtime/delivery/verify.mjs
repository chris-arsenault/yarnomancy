import { existsSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";
const { loadCampaign } = await import(
  existsSync(new URL("../index.mjs", import.meta.url))
    ? "../index.mjs"
    : "../index.ts"
);

const stages = [
  "opening",
  "introduction",
  "briefing",
  "gameplay",
  "debrief",
  "interlude",
  "ending",
];
const parts = (s) => s.pages.flatMap((p) => p.parts);
const fact = /^[^\s!=|]+=[^\s!=|]+$/;
const key = (term) => term.split("=")[0];

function checkGuard(guard, facts) {
  for (const group of guard.trim().split(/\s+/).filter(Boolean)) {
    let name;
    for (const raw of group.split("|")) {
      const value = raw.replace(/^!/, "");
      if (value.includes("=")) name = key(value);
      const term = value.includes("=") ? value : name + "=" + value;
      if (!name || !facts.has(term))
        throw Error("Unknown condition " + raw + " in " + guard);
    }
  }
}

function unique(rows, label) {
  const ids = new Set();
  for (const { id } of rows) {
    if (typeof id !== "string" || !id || ids.has(id))
      throw Error("Missing or duplicate " + label + " ID " + id);
    ids.add(id);
  }
  return ids;
}

export function validate({ data: d, media }) {
  loadCampaign({ data: d, assets: {} });
  const levels = unique(d.levels, "level");
  unique(d.screens, "screen");
  if (!d.screens.length) throw Error("Empty Experience");
  const incidental = [...d.banter, ...d.discoveries];
  unique(incidental, "incidental placement");
  unique(d.journal, "journal placement");
  const mediaTypes = new Map(media.map((m) => [m.id, m.mime]));
  function asset(id, type) {
    if (id && !mediaTypes.get(id)?.startsWith(type + "/"))
      throw Error("Missing " + type + " asset " + id);
  }
  function speaker(id) {
    if (id && !Object.hasOwn(d.cast, id)) throw Error("Unknown speaker " + id);
  }
  for (const item of Object.values(d.cast)) asset(item.portrait, "image");
  const facts = new Set([...d.inputs, ...d.outcomes.map((o) => o.sets)]);
  for (const b of d.screens.flatMap(parts)) {
    if (["option", "optional"].includes(b.kind)) facts.add(b.sets);
    if (["objective", "optional"].includes(b.kind) && !b.game?.key)
      throw Error("Missing objective key on " + b.id);
  }
  for (const term of facts)
    if (typeof term !== "string" || !fact.test(term))
      throw Error("Invalid fact " + term);
  for (const term of d.consumes)
    if (!facts.has(term)) throw Error("Missing consumed fact " + term);
  for (const o of d.outcomes) checkGuard(o.guard, facts);
  for (const s of d.screens) {
    if (
      !stages.includes(s.stage) ||
      (["opening", "ending"].includes(s.stage)
        ? s.level !== ""
        : !levels.has(s.level))
    )
      throw Error("Invalid stage or level on " + s.id);
    checkGuard(s.guard, facts);
  }
  for (const page of [
    ...d.screens.flatMap((s) => s.pages),
    ...d.journal,
    ...incidental,
  ]) {
    if (!page.id) throw Error("Missing placement ID");
    checkGuard(page.guard, facts);
    asset(page.audio, "audio");
    if (page.game.after && !levels.has(page.game.after))
      throw Error("Unknown preceding level on " + page.id);
    for (const b of page.parts) {
      if (!b.id || !b.kind) throw Error("Invalid passage on " + page.id);
      checkGuard(b.guard, facts);
      speaker(b.speaker);
      for (const x of b.balloons ?? []) speaker(x.speaker);
      asset(b.art, "image");
    }
  }
  for (const p of incidental) {
    const after = d.levels.findIndex((l) => l.id === p.game.after);
    if (
      !d.levels.some(
        (l, i) => i > after && (!p.parent || l.parents.includes(p.parent)),
      )
    )
      throw Error("No level in scope for " + p.id);
    if (
      p.parts.some(
        (b) =>
          b.sets ||
          b.game?.trigger ||
          ["objective", "optional", "option"].includes(b.kind),
      )
    )
      throw Error("Incidental content changes gameplay on " + p.id);
  }
}

// The game knows which hooks it implements. Here we can also protect keys
// used by previous saves, including decisions no longer shown on screen.
function bindings(d) {
  const keys = new Set();
  for (const l of d.levels) keys.add("level " + l.id);
  for (const key of ["inputs", "consumes"])
    for (const term of d[key]) keys.add(key + " " + term);
  for (const key of ["banter", "discoveries"])
    for (const p of d[key]) keys.add(key + " " + p.id);
  for (const s of d.screens)
    for (const b of parts(s)) {
      if (b.game?.key && s.stage === "gameplay")
        keys.add(b.kind + " " + s.level + "/" + b.game.key);
      if (b.sets) keys.add("decision " + b.sets);
    }
  return keys;
}
export function contract(previous, next) {
  const current = bindings(next);
  const issues = [...bindings(previous)]
    .filter((k) => !current.has(k))
    .map((k) => "Removed " + k);
  for (const id of Object.keys(previous.cast)) {
    if (
      !Object.hasOwn(next.cast, id) &&
      !(
        /^[a-f0-9]{32}$/.test(id) &&
        Object.values(next.cast).some((p) => p.name === previous.cast[id].name)
      )
    )
      issues.push("Removed character " + id);
  }
  return issues;
}

// Project the public fields in the studio's read_experience response.
// The studio uses display names and omits empty strings, lists and sizes.
function audience(engine, screen, state) {
  const name = (id) => engine.character(id)?.name;
  function passage(b) {
    const goal = ["option", "optional"].includes(b.kind);
    return {
      kind: b.kind,
      text: b.text ?? b.caption,
      speaker: name(b.speaker),
      direction: b.direction,
      alt: b.alt,
      art: b.art,
      crop: b.crop,
      span: b.span,
      height: b.height,
      balloons: b.balloons?.map((x) => ({ ...x, speaker: name(x.speaker) })),
      ...(goal && {
        caption: b.caption,
        sets: b.sets,
        chosen: state.includes(b.sets),
      }),
    };
  }
  return {
    screen: screen.id,
    sources: screen.pages.map((p) => p.id),
    passages: screen.pages.flatMap((p) => [
      ...Object.entries(p.fields)
        .filter(([, text]) => text)
        .map(([label, text]) => ({ kind: "field", label, text })),
      ...(p.audio ? [{ kind: "audio", audio: p.audio }] : []),
      ...p.parts.map(passage),
    ]),
  };
}
function normalized(value) {
  return JSON.parse(
    JSON.stringify(value, (k, v) => {
      if (
        k === "about" ||
        v == null ||
        v === "" ||
        (Array.isArray(v) && !v.length) ||
        (v === 0 && ["span", "height"].includes(k))
      )
        return undefined;
      return v;
    }),
  );
}
// Ask for the pool before the game narrows it to deployed characters and map sites.
// Scope by the level's full ancestry so act-wide discoveries are included too.
async function encounters(call, engine, route, seen) {
  const { edition, levels, cast, banter, discoveries } = engine.data;
  if (!banter.length && !discoveries.length) return;
  const completed = [];
  const state = engine.resolve(route);
  for (const level of levels) {
    const pool = await call("read_discoveries", {
      edition,
      route,
      completed: [...completed],
      banter: true,
    });
    const expected = pool.filter(
      (p) => !p.parent || level.parents.includes(p.parent),
    );
    const context = { state: route, level: level.id, completed };
    const available = engine.discoveries({ ...context, found: [] });
    const found = available.map((p) => p.id);
    if (
      engine.discoveries({ ...context, found }).length ||
      found.some(
        (id) =>
          !engine.journal(route, completed, found).some((p) => p.id === id),
      )
    )
      throw Error("Discovery history differs on " + level.id);
    const played = [];
    for (;;) {
      const page = engine.banter({
        ...context,
        participants: Object.keys(cast),
        played,
        seed: 1,
      });
      if (!page) break;
      if (played.includes(page.id)) throw Error("Repeated banter " + page.id);
      played.push(page.id);
      available.push(page);
    }
    if (available.length !== expected.length)
      throw Error(
        "Different incidental pool on " +
          level.id +
          " for " +
          JSON.stringify(route),
      );
    for (const page of available) {
      const source = expected.find((p) => p.placement === page.id);
      const actual = audience(engine, { pages: [page] }, state).passages;
      if (
        !source ||
        !!source.game?.banter !== played.includes(page.id) ||
        !equal(normalized(source.passages), normalized(actual))
      )
        throw Error(
          "Different incidental reading for " + page.id + " on " + level.id,
        );
      seen.add(page.id);
    }
    completed.push(level.id);
  }
}

async function readAllExperience(call, args) {
  const screens = [];
  let cursor = 0;
  for (;;) {
    const page = await call("read_experience", {
      ...args,
      cursor,
      limit: 10,
    });
    if (!page || !Array.isArray(page.screens))
      throw Error("Invalid read_experience response");
    screens.push(...page.screens);
    if (page.next == null) break;
    cursor = page.next;
  }
  return screens;
}

async function compareRoute(call, engine, route) {
  const { edition, experience, screens } = engine.data;
  const expected = await readAllExperience(call, {
    edition,
    experience,
    route,
  });
  const state = engine.resolve(route);
  const actual = screens
    .flatMap((s) =>
      engine.stage(s.level, s.stage, route).filter((x) => x.id === s.id),
    )
    .map((s) => audience(engine, s, state));
  if (!Array.isArray(expected) || !actual.length)
    throw Error("Empty or invalid reading for " + JSON.stringify(route));
  let count = 0;
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    const a = expected[i],
      b = actual[i];
    if (!a || !b || a.screen !== b.screen || !equal(a.sources, b.sources))
      throw Error(
        "Different screens or sources at " +
          (a?.screen ?? b.screen) +
          " on " +
          JSON.stringify(route),
      );
    const passages = a.passages ?? [];
    for (let j = 0; j < Math.max(passages.length, b.passages.length); j++) {
      if (
        !passages[j] ||
        !b.passages[j] ||
        !equal(normalized(passages[j]), normalized(b.passages[j]))
      )
        throw Error(
          "Audience mismatch at " +
            a.screen +
            " passage " +
            (j + 1) +
            " on " +
            JSON.stringify(route),
        );
      count++;
    }
  }
  return count;
}

export async function review(call, { data }, extra) {
  const engine = loadCampaign({ data, assets: {} });
  const report = await call("check_story", { edition: data.edition });
  const { played, every, shortest, longest } = report.routes;
  if (!(played > 0)) throw Error("Studio checked no routes");
  const warnings = [];
  for (const field of [
    "choices",
    "integration",
    "never_reached",
    "rarely_reached",
    "empty",
    "beats_without_a_scene",
  ]) {
    for (const item of report[field] ?? [])
      warnings.push(
        field +
          " · " +
          (typeof item === "string"
            ? item
            : [
                item.title ?? item.placement,
                item.choice,
                item.problem ?? item.routes,
              ]
                .filter(Boolean)
                .join(" · ") || JSON.stringify(item)),
      );
  }
  for (const q of report.questions ?? [])
    if (q.problems?.length) warnings.push("questions · " + JSON.stringify(q));
  const derived = new Set(data.outcomes.map((o) => key(o.sets)));
  const routes = [],
    seen = new Set();
  let passages = 0;
  const samples = [shortest, longest].map((r) =>
    (r?.route ?? []).filter((t) => !derived.has(key(t))),
  );
  for (const route of [[], ...samples, ...extra]) {
    if (routes.some((r) => equal(r, route))) continue;
    routes.push(route);
    passages += await compareRoute(call, engine, route);
    await encounters(call, engine, route, seen);
  }
  for (const p of [...data.discoveries, ...data.banter])
    if (!seen.has(p.id)) warnings.push("Outside sampled routes · " + p.id);
  return { played, every, warnings, routes, passages, incidental: seen.size };
}
