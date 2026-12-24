import type { Data } from "./index.ts";
export function yarnCampaign(
  validate?: (data: Data) => void,
): import("vite").Plugin;
export function readCampaign(path: string): {
  data: Data;
  media: { id: string; mime: string; data: string; bytes: Uint8Array }[];
};
export function parseCampaign(
  buffer: import("node:buffer").Buffer,
): ReturnType<typeof readCampaign>;
