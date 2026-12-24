import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
export function readCampaign(path) {
  return parseCampaign(readFileSync(path));
}
export function parseCampaign(buffer) {
  const [story, ...media] = buffer
    .toString("utf8")
    .trimEnd()
    .split("\n")
    .map((row) => {
      const { id, mime, sha256, data } = JSON.parse(row);
      const bytes = Buffer.from(data, "base64");
      if (
        typeof id !== "string" ||
        !id ||
        bytes.toString("base64") !== data ||
        createHash("sha256").update(bytes).digest("hex") !== sha256
      )
        throw Error("Damaged .yarn record " + id);
      return { id, mime, data, bytes };
    });
  const data = JSON.parse(story.bytes.toString("utf8"));
  if (
    story.id !== "campaign" ||
    story.mime !== "application/json" ||
    !Array.isArray(data.assets) ||
    new Set(data.assets).size !== data.assets.length ||
    data.format !== 1 ||
    media.length !== data.assets.length ||
    media.some((m, i) => m.id !== data.assets[i])
  )
    throw Error("Invalid campaign or missing assets");
  return { data, media };
}
export function yarnCampaign(validate) {
  let files = false;
  return {
    name: "yarnomancy-campaign",
    enforce: "pre",
    configResolved(config) {
      files = config.command === "build" && config.mode !== "offline";
    },
    load(id) {
      if (!id.endsWith(".yarn")) return;
      const { data, media } = readCampaign(id);
      validate?.(data);
      const entries = media.map((m) => {
        if (!/^(image|audio)\/[a-z0-9-]+$/.test(m.mime))
          throw Error("Invalid artwork type");
        const src = files
          ? "import.meta.ROLLUP_FILE_URL_" +
            this.emitFile({
              type: "asset",
              name: m.id + "." + m.mime.split("/")[1],
              source: m.bytes,
            })
          : JSON.stringify("data:" + m.mime + ";base64," + m.data);
        return JSON.stringify(m.id) + ":" + src;
      });
      return (
        "export default {data:" +
        JSON.stringify(data) +
        ",assets:{" +
        entries.join(",") +
        "}}"
      );
    },
  };
}
