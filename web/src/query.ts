import {
  keepPreviousData,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  api,
  type Catalog,
  type Page,
  type Revision,
  type Screen,
  type State,
  type World,
} from "./model";

// How often an open studio asks for work saved by agents and other writers.
export const POLL = 10 * 60 * 1000;

export const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: POLL,
      retry: false,
      // The studio can run on a local network without internet access.
      networkMode: "always",
      refetchOnReconnect: true,
    },
    mutations: { networkMode: "always" },
  },
});

// A world can be open without a manuscript. It behaves like an edition that has
// knowledge but no scenes, under the ID "world/ID".
export const worldKey = (id: string) => "world/" + id;
export async function load(id: string): Promise<State> {
  if (!id.startsWith(worldKey("")))
    return api<State>("read_edition", { edition: id });
  const world = id.slice(worldKey("").length);
  const found = await api<{ world: World; library: Page[] }>("read_world", {
    world,
  });
  return {
    edition: {
      id,
      head: 0,
      product: "",
      title: "",
      name: "",
      context: [],
      frozen: false,
      removed: false,
      world,
      world_title: found.world.title,
    },
    book: { order: [], pages: [], library: found.library },
    at: 0,
    findings: [],
  };
}

export const catalogQuery = queryOptions({
  queryKey: ["studio"],
  queryFn: () => api<Catalog>("studio"),
});
export const editionQuery = (id: string) =>
  queryOptions({ queryKey: ["edition", id], queryFn: () => load(id) });
export const historyQuery = (edition: string, head: number) =>
  queryOptions({
    queryKey: ["history", edition, head],
    queryFn: () => api<Revision[]>("read_history", { edition }),
  });
export const revisionQuery = (edition: string, at: number) =>
  queryOptions({
    queryKey: ["revision", edition, at],
    queryFn: () => api<State>("read_edition", { edition, at }),
  });
export const readingQuery = (
  edition: string,
  head: number,
  experience: string,
  route: string[],
  save: () => Promise<void>,
) =>
  queryOptions({
    queryKey: ["reading", edition, head, experience, route],
    queryFn: async () => {
      await save();
      return api<Screen[]>("read_experience", { edition, experience, route });
    },
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
export const libraryQuery = queryOptions({
  queryKey: ["library"],
  queryFn: () => api<Page[]>("read_library"),
  staleTime: 0,
});
