import {
  keepPreviousData,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  api,
  type Catalog,
  type Edition,
  type Finding,
  type FolderType,
  fromHeader,
  fromWire,
  type OutcomeGroup,
  type Page,
  type Place,
  type ScreenWindow,
  type SearchHit,
  type State,
  type World,
} from "./model";
import { cacheKey, getManyCached, putCached } from "./cache";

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

export const worldKey = (id: string) => "world/" + id;

type IndexResponse = {
  edition: Edition;
  types: FolderType[];
  order: Place[];
  outcomes?: OutcomeGroup[];
  findings: Finding[];
  pages: (Partial<Page> & { id: string; kind: string })[];
  plans: (Partial<Page> & { id: string; kind: string })[];
  library: (Partial<Page> & { id: string; kind: string })[];
};

async function warmFromCache(
  editionKey: string,
  frozen: boolean,
  list: Page[],
  isLibrary: boolean,
): Promise<Page[]> {
  if (!list.length) return list;
  const lookups = list.map((p) => ({
    key: cacheKey(editionKey, frozen, p.id, isLibrary),
    version: p.version,
  }));
  const hits = await getManyCached(lookups);
  if (!hits.size) return list;
  return list.map((header) => {
    const cached = hits.get(cacheKey(editionKey, frozen, header.id, isLibrary));
    if (!cached) return header;
    return {
      ...cached,
      loaded: true,
      stats: header.stats,
      beats_at: header.beats_at,
      display: header.display,
      author_only: header.author_only,
    };
  });
}

export async function load(key: string): Promise<State> {
  if (key.startsWith(worldKey(""))) {
    const worldId = key.slice(worldKey("").length);
    const { world, library } = await api<{
      world: World;
      library: (Partial<Page> & { id: string; kind: string })[];
    }>("read_index", { world: worldId });
    const headers = library.map(fromHeader);
    return {
      key,
      selection: { world: world.id, world_title: world.title },
      book: {
        types: [],
        pages: [],
        order: [],
        library: await warmFromCache(key, false, headers, true),
      },
      findings: [],
    };
  }
  const res = await api<IndexResponse>("read_index", { edition: key });
  const frozen = !!res.edition.frozen;
  const pageHeaders = [...res.pages, ...res.plans].map(fromHeader);
  const libHeaders = res.library.map(fromHeader);
  const [pages, library] = await Promise.all([
    warmFromCache(key, frozen, pageHeaders, false),
    warmFromCache(key, frozen, libHeaders, true),
  ]);
  return {
    key,
    selection: res.edition,
    book: {
      types: res.types,
      order: res.order,
      pages,
      library,
      outcomes: res.outcomes,
    },
    findings: res.findings,
  };
}

export async function fetchPages(
  editionKey: string | undefined,
  frozen: boolean,
  ids: string[],
): Promise<{ pages: Page[]; library: Page[] }> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return { pages: [], library: [] };
  const edition =
    editionKey && !editionKey.startsWith(worldKey("")) ? editionKey : undefined;
  const allPages: Page[] = [];
  const allLibrary: Page[] = [];
  for (let i = 0; i < unique.length; i += 25) {
    const batch = unique.slice(i, i + 25);
    const res = await api<{ pages?: Page[]; library?: Page[] }>("read_pages", {
      ...(edition ? { edition } : {}),
      ids: batch,
    });
    const pages = (res.pages ?? []).map(fromWire);
    const library = (res.library ?? []).map(fromWire);
    allPages.push(...pages);
    allLibrary.push(...library);
    const cacheScope = edition ?? editionKey ?? "";
    putCached([
      ...pages.map((p) => ({
        key: cacheKey(cacheScope, frozen, p.id, false),
        version: p.version,
        page: p,
      })),
      ...library.map((p) => ({
        key: cacheKey(cacheScope, frozen, p.id, true),
        version: p.version,
        page: p,
      })),
    ]);
  }
  return { pages: allPages, library: allLibrary };
}

export async function searchStudio(
  key: string,
  query: string,
  limit = 25,
): Promise<{ hits: SearchHit[]; total: number }> {
  const isWorld = key.startsWith(worldKey(""));
  return api<{ hits: SearchHit[]; total: number }>("search", {
    ...(isWorld ? { world: key.slice(worldKey("").length) } : { edition: key }),
    query,
    limit,
  });
}

export const catalogQuery = queryOptions({
  queryKey: ["studio"],
  queryFn: () => api<Catalog>("studio"),
});
export const editionQuery = (id: string) =>
  queryOptions({ queryKey: ["edition", id], queryFn: () => load(id) });
export const readingQuery = (
  edition: string,
  head: number,
  experience: string,
  route: string[],
  cursor: number,
  save: () => Promise<void>,
) =>
  queryOptions({
    queryKey: ["reading", edition, head, experience, route, cursor],
    queryFn: async () => {
      await save();
      return api<ScreenWindow>("read_experience", {
        edition,
        ...(experience ? { experience } : {}),
        route,
        cursor,
        limit: 1,
      });
    },
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
export const libraryQuery = queryOptions({
  queryKey: ["library"],
  queryFn: async () =>
    (
      await api<(Partial<Page> & { id: string; kind: string })[]>(
        "read_library",
      )
    ).map(fromHeader),
  staleTime: 0,
});
