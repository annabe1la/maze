import assert from "node:assert/strict";
import { test } from "node:test";
import { createSearchBox } from "./search.ts";

test("loads matching results", async () => {
  const box = createSearchBox(async (query) => [`${query}-1`, `${query}-2`]);
  const state = await box.search("  maze  ");
  assert.deepEqual(state, {
    query: "maze",
    status: "ready",
    items: ["maze-1", "maze-2"],
    error: undefined,
  });
});

test("clears the current results", async () => {
  const box = createSearchBox(async (query) => [query]);
  await box.search("maze");
  assert.deepEqual(box.clear(), {
    query: "",
    status: "idle",
    items: [],
    error: undefined,
  });
});
