import {
  keepPreviousData,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import {
  api,
  type Catalog,
  type Page,
  fromWire,
  type Edition,
  type Book,
  type Finding,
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

export const worldKey = (id: string) => "world/" + id;
export async function load(key: string): Promise<State> {
  if (key.startsWith(worldKey(""))) {
    const { world, library } = await api<{ world: World; library: Page[] }>(
      "read_world",
      { world: key.slice(worldKey("").length) },
    );
    return {
      key,
      selection: { world: world.id, world_title: world.title },
      book: { types: [], pages: [], order: [], library: library.map(fromWire) },
      findings: [],
    };
  }
  const { edition, book, findings } = await api<{
    edition: Edition;
    book: Book;
    findings: Finding[];
  }>("read_edition", { edition: key });
  return {
    key,
    selection: edition,
    book: {
      types: book.types,
      order: book.order,
      pages: book.pages.map(fromWire),
      library: book.library.map(fromWire),
    },
    findings,
  };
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
  queryFn: async () => (await api<Page[]>("read_library")).map(fromWire),
  staleTime: 0,
});
