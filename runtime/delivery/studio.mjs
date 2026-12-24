// One MCP client for the standalone downloader and the release commands.
export function studio(url) {
  if (!url) throw Error("Set YARNOMANCY_URL to the studio MCP endpoint");
  const endpoint = new URL(url);
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password
  )
    throw Error("Use an HTTP(S) endpoint without embedded credentials");
  const headers = { "Content-Type": "application/json" };
  if (process.env.YARNOMANCY_TOKEN)
    headers.Authorization = "Bearer " + process.env.YARNOMANCY_TOKEN;
  let id = 0;
  return async (name, args = {}) => {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++id,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    if (!response.ok)
      throw Error(
        name + " HTTP " + response.status + " " + response.statusText,
      );
    const { result, error } = await response.json();
    const body = result?.content?.[0]?.text;
    if (error || result?.isError || typeof body !== "string")
      throw Error(
        name + " · " + (error?.message ?? body ?? "Invalid studio response"),
      );
    return JSON.parse(body);
  };
}

export async function download(call, edition, experience) {
  const chunks = [];
  let cursor = { record: 0, offset: 0 };
  while (cursor) {
    const { chunk, next } = await call("export_campaign", {
      edition,
      experience,
      ...cursor,
    });
    if (typeof chunk !== "string" || !chunk.length)
      throw Error("Empty campaign download chunk");
    chunks.push(chunk);
    if (next != null) {
      const { record, offset } = cursor;
      const valid = chunk.endsWith("\n")
        ? next.record === record + 1 && next.offset === 0
        : next.record === record &&
          next.offset === offset + Buffer.byteLength(chunk);
      if (!valid) throw Error("Invalid campaign download cursor");
      cursor = { record: next.record, offset: next.offset };
    } else cursor = null;
  }
  return Buffer.from(chunks.join(""));
}

async function hasExperience(call, edition, id) {
  const board = await call("read_storyboard", { edition: edition.id });
  return board.plans?.some((p) => p.kind === "Experience" && p.id === id);
}

export async function source(call, config, options) {
  const { manuscript, experience } = config;
  const catalog = await call("studio");
  const editions = (catalog.editions ?? []).filter(
    (e) => e.product === manuscript && !e.removed,
  );
  if (!editions.length) throw Error("Unknown manuscript " + manuscript);
  if (options.freeze) {
    const draft = editions.find((e) => e.id === options.from && !e.frozen);
    if (!draft || !(await hasExperience(call, draft, experience)))
      throw Error("Select a working edition containing " + experience);
    if (editions.some((e) => e.name === options.freeze))
      throw Error("That milestone name is already in use");
    const created = await call("freeze_milestone", {
      edition: draft.id,
      expected: draft.head,
      name: options.freeze,
    });
    if (!created.edition) throw Error("Studio returned no milestone ID");
    return { id: created.edition, name: options.freeze, head: created.head };
  }
  // The server allocates each frozen copy its own immutable edit token.
  const frozen = editions
    .filter((e) => e.frozen)
    .sort((a, b) => b.head - a.head);
  for (const e of frozen) {
    if (options.edition && e.id !== options.edition) continue;
    if (await hasExperience(call, e, experience))
      return { id: e.id, name: e.name, head: e.head };
  }
  throw Error(
    "No frozen edition of " +
      manuscript +
      " contains " +
      experience +
      (options.edition ? " at " + options.edition : ""),
  );
}
