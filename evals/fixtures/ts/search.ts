export type SearchStatus = "idle" | "loading" | "ready" | "error";

export interface SearchState {
  readonly query: string;
  readonly status: SearchStatus;
  readonly items: readonly string[];
  readonly error: string | undefined;
}

export interface SearchBox {
  state(): SearchState;
  search(query: string): Promise<SearchState>;
  clear(): SearchState;
  retry(): Promise<SearchState>;
}

const idleState: SearchState = {
  query: "",
  status: "idle",
  items: [],
  error: undefined,
};

export function createSearchBox(
  fetcher: (query: string) => Promise<readonly string[]>,
): SearchBox {
  let current: SearchState = idleState;

  function snapshot(): SearchState {
    return { ...current, items: [...current.items] };
  }

  function clear(): SearchState {
    current = idleState;
    return snapshot();
  }

  async function search(rawQuery: string): Promise<SearchState> {
    const query = rawQuery.trim();
    if (!query) return clear();
    if (query === current.query && current.status !== "idle") {
      return snapshot();
    }
    current = { query, status: "loading", items: [], error: undefined };
    try {
      const items = await fetcher(query);
      current = { query, status: "ready", items: [...items], error: undefined };
    } catch (reason) {
      const error = reason instanceof Error ? reason.message : String(reason);
      current = { query, status: "error", items: [], error };
    }
    return snapshot();
  }

  async function retry(): Promise<SearchState> {
    if (!current.query) return snapshot();
    return search(current.query);
  }

  return { state: snapshot, search, clear, retry };
}
