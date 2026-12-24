import { createHash } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";

const legacy = (id) => /^[0-9a-f]{32}$/.test(id);
const media = (campaign) =>
  campaign.media.map(({ id, mime, bytes }) => ({
    id,
    mime,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }));
const sections = ["journal", "banter", "discoveries"];

// The studio converted generated IDs to slugs, including on frozen copies.
// Pair only generated-to-readable IDs. Keep all content and bindings in the diff.
function align(old, next, renames) {
  function pair(a, b, key = "id") {
    if (legacy(a[key]) && b?.[key] && !legacy(b[key])) {
      renames.push({ from: a[key], to: b[key], field: key });
      a[key] = b[key];
    }
  }
  function rows(list, target, visit) {
    if (list.length !== target.length) return;
    list.forEach((a, i) => {
      const b = target[i];
      if (a.kind !== b.kind || a.stage !== b.stage || a.level !== b.level)
        return;
      pair(a, b);
      if (a.id === b.id) visit?.(a, b);
    });
  }
  const person = new Map(),
    asset = new Map(),
    parents = new Map();
  for (const [key, entries, other, map] of [
    ["name", old.cast, next.cast, person],
    ["sha256", old.assets, next.assets, asset],
  ]) {
    for (const a of entries) {
      if (!legacy(a.id)) continue;
      const matches = other.filter((b) => b[key] === a[key]);
      if (matches.length !== 1 || entries.some((x) => x.id === matches[0].id))
        continue;
      const id = a.id;
      pair(a, matches[0]);
      map.set(id, a.id);
    }
  }
  function ref(a, key, map) {
    if (map.has(a[key])) a[key] = map.get(a[key]);
  }
  for (const a of old.cast) ref(a, "portrait", asset);
  for (const a of old.levels) {
    const b = next.levels.find((x) => x.id === a.id);
    if (a.parents.length === b?.parents.length)
      a.parents.forEach((id, i) => {
        if (legacy(id) && !legacy(b.parents[i])) {
          parents.set(id, b.parents[i]);
          a.parents[i] = b.parents[i];
        }
      });
  }
  function page(a, b) {
    if (!person.has(a.subject)) pair(a, b, "subject");
    rows(a.parts, b.parts);
  }
  rows(old.screens, next.screens, (a, b) => rows(a.pages, b.pages, page));
  for (const key of sections) rows(old[key], next[key], page);
  for (const p of [
    ...old.screens.flatMap((s) => s.pages),
    ...sections.flatMap((k) => old[k]),
  ]) {
    ref(p, "subject", person);
    ref(p, "parent", parents);
    ref(p, "audio", asset);
    for (const part of p.parts) {
      ref(part, "art", asset);
      ref(part, "speaker", person);
      for (const balloon of part.balloons ?? [])
        ref(balloon, "speaker", person);
    }
  }
}

function project(campaign) {
  const d = structuredClone(campaign.data);
  d.assets = media(campaign);
  d.cast = Object.entries(d.cast).map(([id, v]) => ({ id, ...v }));
  return d;
}

// The same source can appear in several slots, even in the same screen.
function index(rows) {
  const counts = new Map();
  return new Map(
    rows.map((row) => {
      const id = typeof row === "string" ? row : (row.id ?? row.sets);
      const n = (counts.get(id) ?? 0) + 1;
      counts.set(id, n);
      return [n === 1 ? id : id + " #" + n, row];
    }),
  );
}

export function compare(previous, candidate) {
  const next = project(candidate),
    old = previous && project(previous);
  const changes = [],
    renames = [];
  if (old && legacy(old.experience) && !legacy(next.experience))
    align(old, next, renames);
  function list(section, path, from, to) {
    const before = index(from),
      after = index(to);
    const left = [...before.keys()].filter((id) => after.has(id));
    const right = [...after.keys()].filter((id) => before.has(id));
    if (
      !["assets", "cast", "inputs", "consumes"].includes(section) &&
      !equal(left, right)
    )
      changes.push({
        section,
        path,
        action: "reordered",
        before: left,
        after: right,
      });
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(id),
        b = after.get(id);
      if (equal(a, b)) continue;
      const row = b ?? a;
      const location =
        section === "screens"
          ? [row.level, row.stage, id].filter(Boolean).join("/")
          : id;
      const item = {
        section,
        path: [path, location].filter(Boolean).join("/"),
        kind: row.kind ?? row.stage,
      };
      const cast = b ? next.cast : old.cast;
      if (row.speaker)
        item.speaker =
          cast.find((p) => p.id === row.speaker)?.name ?? row.speaker;
      if (!a || !b) {
        changes.push({
          ...item,
          action: a ? "removed" : "added",
          before: a,
          after: b,
        });
        continue;
      }
      const x = {},
        y = {};
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (equal(a[key], b[key])) continue;
        if (key === "pages" || key === "parts")
          list(key, item.path, a[key], b[key]);
        else {
          x[key] = a[key] ?? null;
          y[key] = b[key] ?? null;
        }
      }
      if (Object.keys(x).length)
        changes.push({ ...item, action: "revised", before: x, after: y });
    }
  }
  for (const key of [
    "levels",
    "screens",
    ...sections,
    "cast",
    "inputs",
    "consumes",
    "outcomes",
    "assets",
  ])
    list(key, key, old?.[key] ?? [], next[key]);
  const identity = ({ edition, experience }) => ({ edition, experience });
  const counts = {};
  for (const change of changes) {
    const category = change.path.split("/")[0];
    const group = (counts[category] ??= {});
    group[change.action] = (group[change.action] ?? 0) + 1;
  }
  return {
    from: old && identity(old),
    to: identity(next),
    counts,
    renames,
    changes,
  };
}

export function describe({ from, to, counts, changes, renames }) {
  const lines = [(from?.edition ?? "Empty") + " → " + to.edition];
  if (renames.length)
    lines.push(
      renames.length + " legacy ID references matched to readable IDs",
    );
  if (!changes.length) lines.push("No content changes");
  for (const [category, group] of Object.entries(counts)) {
    lines.push(
      category +
        " · " +
        Object.entries(group)
          .map(([action, n]) => n + " " + action)
          .join(", "),
    );
  }
  const summary = (value) => JSON.stringify(value).slice(0, 180);
  for (const { action, path, kind, speaker, before, after } of changes) {
    const value = before ?? after;
    const label =
      value?.text ||
      value?.caption ||
      value?.game?.title ||
      value?.title ||
      value?.name;
    const details =
      action === "revised" || action === "reordered"
        ? " · " + summary(before) + " → " + summary(after)
        : label
          ? " · " + summary(label)
          : "";
    lines.push(
      [action, kind, speaker, path].filter(Boolean).join(" ") + details,
    );
  }
  return lines.join("\n");
}
