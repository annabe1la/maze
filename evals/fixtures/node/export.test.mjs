import test from "node:test";
import assert from "node:assert/strict";
import { batchLabel } from "./export.mjs";

test("未选择照片", () => assert.equal(batchLabel(0), "未选择"));
test("单张", () => assert.equal(batchLabel(1), "1 批"));
test("多批", () => assert.equal(batchLabel(21), "2 批"));
