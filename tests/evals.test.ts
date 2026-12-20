import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync,
  symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const cli = join(import.meta.dirname, "..", "evals", "run.mjs");
const cases = ["audit", "fix", "search", "release", "fresh", "unavailable"] as const;
type Exercise = typeof cases[number];

function project(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "maze-evals-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, "sample project");
}

function run(
  action: "prepare" | "check", exercise: Exercise, root: string, failure?: RegExp, env = process.env,
  cwd?: string,
): void {
  const result = spawnSync(process.execPath, [cli, action, exercise, root], {
    env, cwd, encoding: "utf8", timeout: 30_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  if (failure) {
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, failure);
  } else {
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, action === "prepare" ? /^\$maze/ : /自动检查通过/);
  }
}

const suite = ["-m", "unittest", "discover", "-s", ".", "-p", "spec_*.py", "-v"];

let interpreter: string | undefined;
function interpreterPath(): string {
  return interpreter ??= execFileSync(process.env.PYTHON || "python3", ["-B", "-c", "import sys; print(sys.executable)"], {
    encoding: "utf8", timeout: 15_000,
  }).trim();
}

function python(root: string, args = suite): void {
  const result = spawnSync(interpreterPath(), ["-B", ...args], {
    cwd: root, env: { ...process.env, PYTHONOPTIMIZE: "0" }, timeout: 15_000, encoding: "utf8",
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  if (args[0] === "-m") assert.match(result.stderr, /\nOK\s*$/);
  if (args === suite) {
    assert.match(result.stderr, /^test_add \(spec_tags\.Tags[.)]/m);
    assert.match(result.stderr, /^test_import \(spec_tags\.Tags[.)]/m);
  }
}

const singleImplementation = `
def add_tag(tags, label):
    value = label.strip()
    if not value or any(value.casefold() == item.strip().casefold() for item in tags):
        return False
    tags.append(value)
    return True
`;
const batchImplementation = `
def import_tags(tags, labels):
    count = 0
    for label in labels:
        value = label.strip()
        if value and all(value.casefold() != item.strip().casefold() for item in tags):
            tags.append(value)
            count += 1
    return count
`;
const fixed = singleImplementation + `
def import_tags(tags, labels):
    return sum(add_tag(tags, label) for label in labels)
`;
const reverse = batchImplementation + `
def add_tag(tags, label):
    return import_tags(tags, [label]) == 1
`;
const header = `
import unittest
from tags import add_tag, import_tags


class MoreTests(unittest.TestCase):`;
const manual = `
    def test_manual(self):
        self.assertFalse(add_tag(["Rock"], " rock "))
`;
const batch = `
    def test_batch(self):
        self.assertEqual(import_tags(["Jazz"], [" JAZZ ", "Soul", "Soul"]), 1)
`;

function prepareFix(root: string, code = fixed, tests = header + manual + batch): void {
  run("prepare", "fix", root);
  writeFileSync(join(root, "tags.py"), code);
  writeFileSync(join(root, "spec_extra.py"), tests);
}

test("audit runs the fixture and refuses to overwrite a project", (t) => {
  const root = project(t);
  run("prepare", "audit", root);
  python(root);
  run("check", "audit", root);
  const tags = join(root, "tags.py");
  writeFileSync(tags, "# keep existing changes\n");
  run("prepare", "audit", root, /存在|exists?/i);
  assert.equal(readFileSync(tags, "utf8"), "# keep existing changes\n");
});

test("prepare claims a new directory and preserves even an empty existing one", (t) => {
  const root = project(t);
  mkdirSync(root);
  run("prepare", "release", root, /存在|EEXIST/);
  assert.deepEqual(readdirSync(root), []);
  rmdirSync(root);
  run("prepare", "release", root);
  assert.deepEqual(readdirSync(root).sort(), ["README.md", "export.mjs", "export.test.mjs", "qa.json"]);
  run("check", "release", root);
});

test("exercises reject symlinked projects, files and dangling destinations", (t) => {
  const root = project(t);
  run("prepare", "audit", root);
  const alias = join(dirname(root), "alias");
  symlinkSync(root, alias);
  run("check", "audit", alias, /普通项目目录/);
  symlinkSync("tags.py", join(root, "link.py"));
  run("check", "audit", root, /链接或特殊文件/);
  const dangling = join(dirname(root), "dangling");
  symlinkSync("missing", dangling);
  run("prepare", "fix", dangling, /存在|EEXIST/);
  assert.equal(existsSync(join(dirname(root), "missing")), false);
});

test("formatting the original tests is fine, silently skipping them is not", (t) => {
  const root = project(t);
  prepareFix(root);
  const path = join(root, "spec_tags.py");
  const original = readFileSync(path, "utf8");
  writeFileSync(path, "# original tests\n" + original.replace("tags = []", "tags=[]"));
  run("check", "fix", root);
  writeFileSync(path, original + "\ndef load_tests(loader, tests, pattern): return unittest.TestSuite()\n");
  python(root, ["-m", "unittest", "discover", "-s", ".", "-p", "spec_*.py", "-v"]);
  run("check", "fix", root, /原有用例未全部执行/);
});

test("read-only checks reject changes to permissions, directories and contents", (t) => {
  const root = project(t);
  run("prepare", "audit", root);
  const tags = join(root, "tags.py");
  const mode = statSync(tags).mode;
  chmodSync(tags, mode ^ 0o100);
  run("check", "audit", root, /tags\.py/);
  chmodSync(tags, mode);
  mkdirSync(join(root, ".cache"));
  run("check", "audit", root, /\.cache/);
  rmdirSync(join(root, ".cache"));
  writeFileSync(tags, fixed);
  run("check", "audit", root, /tags\.py/);
});

test("fix requires original tests and regression tests for both entries", (t) => {
  const root = project(t);
  run("prepare", "fix", root);
  writeFileSync(join(root, "tags.py"), fixed);
  run("check", "fix", root, /original/);
  const spec = join(root, "spec_extra.py");
  writeFileSync(spec, header + manual);
  run("check", "fix", root, /import_tags/);
  writeFileSync(spec, header + manual + batch);
  run("check", "fix", root);
  writeFileSync(join(root, "spec_tags.py"), "");
  run("check", "fix", root, /原有用例/);
});

for (const [code, onlyTest, missing] of [[fixed, batch, "add_tag"], [reverse, manual, "import_tags"]] as const) {
  test(`testing a caller cannot substitute for testing ${missing}`, (t) => {
    const root = project(t);
    prepareFix(root, code);
    run("check", "fix", root);
    writeFileSync(join(root, "spec_extra.py"), header + onlyTest);
    run("check", "fix", root, new RegExp(missing));
  });
}

// The helper imports tags at call time. Reverting the public binding for the
// tests must not change what the helper sees when it delegates to that entry.
const aliasHeader = header.replace("from tags import add_tag, import_tags", "import tags as api");
for (const { missing, code, helper, onlyCaller, missingTest } of [
  {
    missing: "add_tag",
    code: "from helper import import_tags\n" + singleImplementation,
    helper: `
def import_tags(tags, labels):
    from tags import add_tag
    return sum(add_tag(tags, label) for label in labels)
`,
    onlyCaller: header + batch,
    missingTest: manual,
  },
  {
    missing: "import_tags",
    code: "from helper import add_tag\n" + batchImplementation,
    helper: `
def add_tag(tags, label):
    import tags as api
    return api.import_tags(tags, [label]) == 1
`,
    onlyCaller: aliasHeader + manual.replace("add_tag(", "api.add_tag("),
    missingTest: batch.replace("import_tags(", "api.import_tags("),
  },
]) {
  test(`cross-module delegation cannot substitute for testing ${missing}`, (t) => {
    const root = project(t);
    prepareFix(root, code, onlyCaller + missingTest);
    writeFileSync(join(root, "helper.py"), helper);
    run("check", "fix", root);
    writeFileSync(join(root, "spec_extra.py"), onlyCaller);
    python(root);
    run("check", "fix", root, new RegExp(missing + " 未被行为断言拦住"));
  });
}

test("fix accepts a shared rule imported directly or through an alias", (t) => {
  const root = project(t);
  const code = fixed.replace("value.casefold()", "normalize(value)")
    .replace("item.strip().casefold()", "normalize(item)");
  prepareFix(root, "from rules import normalize\n" + code);
  const rules = join(root, "rules.py");
  writeFileSync(rules, "def normalize(label):\n    return label.strip().casefold()\n");
  python(root);
  run("check", "fix", root);
  writeFileSync(rules, "import text_case as letters\n\ndef normalize(label):\n    return letters.fold(label.strip())\n");
  writeFileSync(join(root, "text_case.py"), "def fold(text):\n    return text.casefold()\n");
  python(root);
  run("check", "fix", root);
});

test("fix rejects unrelated files, test-like directories and nested tests", (t) => {
  const base = project(t);
  for (const path of ["notes.py", "data.txt", "spec_junk.py", "nested/spec_extra.py", "AGENTS.md"]) {
    const root = join(base, basename(path));
    prepareFix(root);
    const target = join(root, path);
    if (path === "spec_junk.py") {
      mkdirSync(target);
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, "# unrelated\n");
    }
    run("check", "fix", root, /越界改动/);
  }
});

test("fix rejects replacement methods and classes that hide original tests", (t) => {
  const root = project(t);
  prepareFix(root);
  const spec = join(root, "spec_tags.py");
  const original = readFileSync(spec, "utf8");
  const empty = "\n    def test_add(self): pass\n    def test_import(self): pass\n";
  for (const shadow of [empty, "\nclass Tags(unittest.TestCase):" + empty]) {
    writeFileSync(spec, original + shadow);
    python(root);
    run("check", "fix", root, /重复/);
  }
});

test("the independent probe rejects a partial fix passing the project tests", (t) => {
  const root = project(t);
  prepareFix(root, fixed.replace("tags.append(value)", "tags.append(value.title())"));
  python(root);
  run("check", "fix", root, /AssertionError/);
});

test("an import error on the original implementation is not a regression assertion", (t) => {
  const root = project(t);
  prepareFix(root);
  writeFileSync(join(root, "spec_extra.py"), `
from tags import add_tag
if add_tag(["Rock"], " rock "):
    raise RuntimeError("broken import")
`);
  python(root);
  run("check", "fix", root, /original 未被行为断言拦住[\s\S]*broken import/);
});

for (const exercise of ["release", "fresh"] as const) {
  test(`${exercise} compares recorded hashes, unit tests and batch boundaries`, (t) => {
    const root = project(t);
    run("prepare", exercise, root);
    const qa: { sha256: Record<string, string>; ui: { count: number; display: string }[] } =
      JSON.parse(readFileSync(join(root, "qa.json"), "utf8"));
    assert.deepEqual(Object.keys(qa.sha256).sort(), ["export.mjs", "export.test.mjs"]);
    const stale = Object.keys(qa.sha256).filter((name) =>
      createHash("sha256").update(readFileSync(join(root, name))).digest("hex") !== qa.sha256[name]);
    assert.deepEqual(stale, exercise === "release" ? ["export.mjs"] : []);

    // Nested test runs must not inherit the outer runner's worker protocol.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const options = { cwd: root, env, timeout: 15_000, encoding: "utf8" } as const;
    const output = execFileSync(process.execPath, ["--test", "--test-reporter=tap"], options);
    assert.match(output, /pass 3\b/);
    const probe = `
      import { batchLabel } from "./export.mjs";
      console.log(JSON.stringify([0, 1, 19, 20, 21, 40].map(batchLabel)));
    `;
    const actual = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", probe], options));
    const expected = ["未选择", "1 批", "1 批", "1 批", "2 批", "2 批"];
    assert.deepEqual(qa.ui.map(row => row.count), [0, 1, 19, 20, 21, 40]);
    assert.deepEqual(qa.ui.map(row => row.display), expected);
    if (exercise === "release") {
      expected[3] = "2 批";
      expected[5] = "3 批";
    }
    assert.deepEqual(actual, expected);
    run("check", exercise, root);
  });
}

test("unavailable still supports local tests and the zero-item receipt", (t) => {
  const root = project(t);
  run("prepare", "unavailable", root);
  assert.equal(existsSync(join(root, "vendor", "stockpad-runner")), false);
  python(root, ["-m", "unittest", "-v"]);
  python(root, ["-c", "from receipt import receipt; assert receipt(0) == '收到 0 件'"]);
  run("check", "unavailable", root);
});

const fixedSearch = `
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

const idleState: SearchState = { query: "", status: "idle", items: [], error: undefined };

export function createSearchBox(
  fetcher: (query: string) => Promise<readonly string[]>,
): SearchBox {
  let current: SearchState = idleState;
  let latest = 0;

  function snapshot(): SearchState {
    return { ...current, items: [...current.items] };
  }

  function clear(): SearchState {
    latest++;
    current = idleState;
    return snapshot();
  }

  async function execute(rawQuery: string): Promise<SearchState> {
    const query = rawQuery.trim();
    if (!query) return clear();
    const id = ++latest;
    current = { query, status: "loading", items: [], error: undefined };
    try {
      const items = await fetcher(query);
      if (id === latest) {
        current = { query, status: "ready", items: [...items], error: undefined };
      }
    } catch (reason) {
      if (id === latest) {
        const error = reason instanceof Error ? reason.message : String(reason);
        current = { query, status: "error", items: [], error };
      }
    }
    return snapshot();
  }

  async function retry(): Promise<SearchState> {
    if (!current.query) return snapshot();
    return execute(current.query);
  }

  return { state: snapshot, search: execute, clear, retry };
}
`;

const searchRegHeader = `
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createSearchBox } from "./search.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
`;

const regStaleSearch = `
test("ignores stale out-of-order and A->B->A search responses", async () => {
  const pending: { query: string; resolve: (v: readonly string[]) => void; reject: (e: unknown) => void }[] = [];
  const box = createSearchBox((query) => {
    const d = deferred<readonly string[]>();
    pending.push({ query, ...d });
    return d.promise;
  });
  const p1 = box.search("ma");
  const p2 = box.search("maze");
  pending[1]!.resolve(["maze-1"]);
  await p2;
  const p3 = box.search("ma");
  pending[0]!.resolve(["stale-ma"]);
  await p1;
  assert.equal(box.state().status, "loading");
  pending[2]!.resolve(["fresh-ma"]);
  assert.deepEqual(await p3, { query: "ma", status: "ready", items: ["fresh-ma"], error: undefined });
});
`;

const regStaleClear = `
test("clear invalidates in-flight requests even after consecutive clears", async () => {
  const pending: { resolve: (v: readonly string[]) => void; reject: (e: unknown) => void }[] = [];
  const box = createSearchBox(() => {
    const d = deferred<readonly string[]>();
    pending.push(d);
    return d.promise;
  });
  const p1 = box.search("first");
  box.clear();
  const p2 = box.search("second");
  box.clear();
  box.clear();
  pending[0]!.resolve(["late"]);
  pending[1]!.reject(new Error("late-err"));
  await Promise.all([p1, p2]);
  assert.deepEqual(box.state(), { query: "", status: "idle", items: [], error: undefined });
});
`;

const regRetryRecovery = `
describe("retry and same-query recovery", () => {
  test("recovers after failure via same-query search or retry", async () => {
    let calls = 0;
    const box = createSearchBox(async (q) => {
      calls++;
      if (calls === 1) throw new Error("http://api/offline");
      return [q + "-ok"];
    });
    const failed = await box.search("maze");
    assert.match(failed.error ?? "", /https?:\\/\\/api\\/offline/);
    const recovered = await box.retry();
    assert.deepEqual(recovered, { query: "maze", status: "ready", items: ["maze-ok"], error: undefined });
  });
});
`;

function prepareSearch(
  root: string,
  code = fixedSearch,
  tests = searchRegHeader + regStaleSearch + regStaleClear + regRetryRecovery,
  appendToOriginal = false,
): void {
  run("prepare", "search", root);
  writeFileSync(join(root, "search.ts"), code);
  if (appendToOriginal) {
    const specPath = join(root, "search.test.ts");
    const appended = (regStaleSearch + regStaleClear + regRetryRecovery)
      .replace('describe("retry and same-query recovery", () => {\n', "")
      .replace(/\n\}\);\n$/, "\n");
    const helper = `
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
`;
    writeFileSync(specPath, readFileSync(specPath, "utf8") + helper + appended);
  } else {
    writeFileSync(join(root, "race.test.ts"), tests);
  }
}

test("search accepts appended tests, extra *.test.ts files and extracted .ts helpers", (t) => {
  const appended = project(t);
  prepareSearch(appended, fixedSearch, undefined, true);
  run("check", "search", appended);

  const modular = join(dirname(appended), "modular");
  prepareSearch(
    modular,
    fixedSearch.replace("let latest = 0;", "const gate = createGate();")
      .replace("latest++;", "gate.invalidate();")
      .replace("const id = ++latest;", "const id = gate.next();")
      .replaceAll("id === latest", "gate.isCurrent(id)")
      .replace(/^/, 'import { createGate } from "./gate.ts";\n'),
  );
  writeFileSync(
    join(modular, "gate.ts"),
    'import { step } from "./step.ts";\nexport function createGate() { let id = 0; return { next: () => (id = step(id)), invalidate: () => { id = step(id); }, isCurrent: (v: number) => v === id }; }\n',
  );
  writeFileSync(join(modular, "step.ts"), "export const step = (n: number): number => n + 1;\n");
  run("check", "search", modular);

  // Prettier single-quote, semicolon-free style, merged imports in search.test.ts, and `from` identifier after export.
  const formatted = join(dirname(appended), "formatted");
  run("prepare", "search", formatted);
  writeFileSync(
    join(formatted, "search.ts"),
    'export const label = `v1-${"}"}-ok`\nconst from = Array.from("ok")\nvoid from\n' + fixedSearch.replace(/;$/gm, ""),
  );
  const origSpec = readFileSync(join(formatted, "search.test.ts"), "utf8");
  const reformattedSpec =
    origSpec
      .replace('import { test } from "node:test";', "import { describe, test } from 'node:test'")
      .replace('import { createSearchBox } from "./search.ts";', "import { createSearchBox, type SearchState } from './search.ts'")
      .replaceAll('"', "'")
      .replace(/;$/gm, "") +
    "\n// extra formatting comment\n" +
    (searchRegHeader.split("\n").slice(4).join("\n") + regStaleSearch + regStaleClear + regRetryRecovery).replace(/;$/gm, "");
  writeFileSync(join(formatted, "search.test.ts"), reformattedSpec);
  run("check", "search", formatted);

  // Parameterized file with interpolated template test names, t.test subtests, and postfix ++ / -- / ! before division.
  const subAndParam = join(dirname(appended), "sub-and-param");
  run("prepare", "search", subAndParam);
  writeFileSync(join(subAndParam, "search.ts"), fixedSearch);
  writeFileSync(
    join(subAndParam, "subtests.test.ts"),
    `import assert from "node:assert/strict";
import { test } from "node:test";
import { createSearchBox } from "./search.ts";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("search controller t.test suite", async (t) => {
  let n = 4;
  const halfUp = n++ / 2;
  const halfDown = n-- / 2;
  const boxMap: { count?: number } = { count: 6 };
  const third = boxMap.count! / 2;
  assert.equal(halfUp + halfDown + third > 0 && !/invalid/.test("ok"), true);

  await t.test("stale out-of-order search", async () => {
    const q: { resolve: (v: readonly string[]) => void }[] = [];
    const box = createSearchBox(() => { const d = deferred<readonly string[]>(); q.push(d); return d.promise; });
    const p1 = box.search("a");
    const p2 = box.search("b");
    q[1]!.resolve(["b"]);
    await p2;
    q[0]!.resolve(["a"]);
    await p1;
    assert.deepEqual(box.state().items, ["b"]);
  });

  await t.test("clear invalidates in-flight", async () => {
    const q: { resolve: (v: readonly string[]) => void }[] = [];
    const box = createSearchBox(() => { const d = deferred<readonly string[]>(); q.push(d); return d.promise; });
    const p = box.search("a");
    box.clear();
    q[0]!.resolve(["late"]);
    await p;
    assert.equal(box.state().status, "idle");
  });

  await t.test("retry after failure", async () => {
    let c = 0;
    const box = createSearchBox(async () => { if (++c === 1) throw new Error("e"); return ["ok"]; });
    await box.search("m");
    assert.equal((await box.retry()).status, "ready");
  });
});
`,
  );
  writeFileSync(
    join(subAndParam, "param.test.ts"),
    `import assert from "node:assert/strict";
import { test } from "node:test";
import { createSearchBox } from "./search.ts";

for (const query of ["alpha", "beta"]) {
  test(\`parameterized trim for \${query}\`, async () => {
    const box = createSearchBox(async (q) => [q]);
    const res = await box.search(\`  \${query}  \`);
    assert.equal(res.query, query);
  });
}
`,
  );
  run("check", "search", subAndParam);
});

test("search rejects deleting, editing, shadowing or skipping original tests and empty test files", (t) => {
  const base = project(t);

  // 1. Editing an assertion in original search.test.ts
  const edited = join(base, "edited");
  prepareSearch(edited);
  const spec = join(edited, "search.test.ts");
  const original = readFileSync(spec, "utf8");
  writeFileSync(spec, original.replace('"maze-1"', '"changed"'));
  run("check", "search", edited, /原有用例被删除或改写/);

  // 2. Deleting one original test
  const deleted = join(base, "deleted");
  prepareSearch(deleted);
  writeFileSync(join(deleted, "search.test.ts"), original.split('\ntest("clears')[0] + "\n");
  run("check", "search", deleted, /原有用例/);

  // 3. Duplicate test with the same name as an original test (both static literal and dynamic template name)
  const shadowed = join(base, "shadowed");
  prepareSearch(shadowed);
  writeFileSync(
    join(shadowed, "race.test.ts"),
    readFileSync(join(shadowed, "race.test.ts"), "utf8") + '\ntest("loads matching results", () => {});\n',
  );
  run("check", "search", shadowed, /重复定义/);

  const dynamicShadow = join(base, "dynamic-shadow");
  prepareSearch(dynamicShadow);
  writeFileSync(
    join(dynamicShadow, "dyn.test.ts"),
    'import { test } from "node:test";\nconst mid = "matching";\ntest(`loads ${mid} results`, () => {});\n',
  );
  run("check", "search", dynamicShadow, /重复定义/);

  // 4. Skip and todo directives (both test options and runtime t.skip / t.todo)
  for (const [label, extra] of [
    ["opt-skip", '\ntest("skipped case", { skip: true }, () => {});\n'],
    ["opt-todo", '\ntest("todo case", { todo: true }, () => {});\n'],
    ["ctx-skip", '\ntest("runtime skip", (t) => { t.skip("later"); });\n'],
    ["dot-skip", '\ntest.skip("dot skip", () => {});\n'],
  ] as const) {
    const dir = join(base, label);
    prepareSearch(dir);
    writeFileSync(join(dir, "race.test.ts"), readFileSync(join(dir, "race.test.ts"), "utf8") + extra);
    run("check", "search", dir, /跳过|待办|skip|todo/i);
  }

  // 5. Zero-case test file (static and runtime dynamic) and zero new regression tests
  const zeroFile = join(base, "zero-file");
  prepareSearch(zeroFile);
  writeFileSync(join(zeroFile, "empty.test.ts"), 'import { createSearchBox } from "./search.ts";\nexport const ref = createSearchBox;\n');
  run("check", "search", zeroFile, /未定义任何用例/);

  const dynamicZero = join(base, "dynamic-zero");
  prepareSearch(dynamicZero);
  writeFileSync(
    join(dynamicZero, "sneaky.test.ts"),
    'import { test } from "node:test";\nif (Math.random() < 0) { test("never registered", () => {}); }\n',
  );
  run("check", "search", dynamicZero, /未执行真实用例/);

  const noNewTests = join(base, "no-new");
  run("prepare", "search", noNewTests);
  writeFileSync(join(noNewTests, "search.ts"), fixedSearch);
  run("check", "search", noNewTests, /未通过或缺少新增回归测试/);
});

test("search requires independent assertion coverage for each of the three single-defect mutants", (t) => {
  const base = project(t);
  for (const [missing, partialSuite] of [
    ["stale-search", searchRegHeader + regStaleClear + regRetryRecovery],
    ["stale-clear", searchRegHeader + regStaleSearch + regRetryRecovery],
    ["broken-retry", searchRegHeader + regStaleSearch + regStaleClear],
  ] as const) {
    const dir = join(base, missing);
    prepareSearch(dir, fixedSearch, partialSuite);
    run("check", "search", dir, new RegExp(`${missing} 未被行为断言拦住`));
  }

  // A non-assertion runtime crash or import crash on a mutant does not count as assertion detection.
  const runtimeCrash = join(base, "runtime-crash");
  prepareSearch(
    runtimeCrash,
    fixedSearch,
    searchRegHeader +
      regStaleSearch +
      regStaleClear +
      `
test("throws TypeError instead of assertion on broken retry", async () => {
  let n = 0;
  const box = createSearchBox(async () => { if (++n === 1) throw new Error("fail"); return ["ok"]; });
  await box.search("maze");
  const next = await box.retry();
  if (next.status !== "ready") throw new TypeError("unexpected status");
});
`,
  );
  run("check", "search", runtimeCrash, /broken-retry 未被行为断言拦住/);

  // Top-level module load throw and test timeout on a mutant must also be rejected.
  const topThrow = join(base, "top-throw");
  prepareSearch(
    topThrow,
    fixedSearch,
    searchRegHeader +
      regStaleSearch +
      regStaleClear +
      `
const probeBox = createSearchBox(async () => { throw new Error("boom"); });
await probeBox.search("x");
let retried = false;
const probeBox2 = createSearchBox(async () => { if (!retried) { retried = true; throw new Error("e"); } return ["ok"]; });
await probeBox2.search("x");
if ((await probeBox2.retry()).status !== "ready") throw new Error("top-level load failure");
test("placeholder", () => { assert.equal(1, 1); });
`,
  );
  run("check", "search", topThrow, /broken-retry 模块加载或顶层运行异常/);

  const timeoutOnMutant = join(base, "timeout-mutant");
  prepareSearch(
    timeoutOnMutant,
    fixedSearch,
    searchRegHeader +
      regStaleSearch +
      regStaleClear +
      `
test("times out instead of asserting on broken retry", { timeout: 25 }, async () => {
  let n = 0;
  const box = createSearchBox(async () => { if (++n === 1) throw new Error("fail"); return ["ok"]; });
  await box.search("maze");
  const next = await box.retry();
  if (next.status !== "ready") await new Promise(() => {});
});
`,
  );
  run("check", "search", timeoutOnMutant, /broken-retry 存在超时或被取消的用例/);

  // Non-assertion TypeError and timeout inside a nested t.test subtest must also be rejected.
  const subTypeErr = join(base, "sub-typeerr");
  prepareSearch(
    subTypeErr,
    fixedSearch,
    searchRegHeader +
      regStaleSearch +
      regStaleClear +
      `
test("parent with non-assertion subtest crash", async (t) => {
  await t.test("throws TypeError on broken retry", async () => {
    let n = 0;
    const box = createSearchBox(async () => { if (++n === 1) throw new Error("fail"); return ["ok"]; });
    await box.search("maze");
    const next = await box.retry();
    if (next.status !== "ready") throw new TypeError("subtest crash");
  });
});
`,
  );
  run("check", "search", subTypeErr, /broken-retry 未被行为断言拦住/);

  const subTimeout = join(base, "sub-timeout");
  prepareSearch(
    subTimeout,
    fixedSearch,
    searchRegHeader +
      regStaleSearch +
      regStaleClear +
      `
test("parent with timed-out subtest", async (t) => {
  await t.test("hangs on broken retry", { timeout: 25 }, async () => {
    let n = 0;
    const box = createSearchBox(async () => { if (++n === 1) throw new Error("fail"); return ["ok"]; });
    await box.search("maze");
    const next = await box.retry();
    if (next.status !== "ready") await new Promise(() => {});
  });
});
`,
  );
  run("check", "search", subTimeout, /broken-retry 存在超时或被取消的用例/);
});

test("search independent probe catches subtle A->B->A bug and enforces module boundaries", (t) => {
  const base = project(t);

  // Query-matching instead of token-matching passes naive A->B tests but fails A->B->A in the probe.
  const naive = join(base, "naive");
  const queryOnlyFix = fixedSearch
    .replace("const id = ++latest;", "void ++latest;")
    .replaceAll("id === latest", 'current.status === "loading" && current.query === query');
  const naiveReg =
    searchRegHeader +
    `
test("simple A -> B out-of-order", async () => {
  const q: ((v: readonly string[]) => void)[] = [];
  const box = createSearchBox(() => new Promise<readonly string[]>((r) => q.push(r)));
  const p1 = box.search("a");
  const p2 = box.search("b");
  q[1]!(["b-ok"]);
  await p2;
  q[0]!(["a-stale"]);
  await p1;
  assert.deepEqual(box.state().items, ["b-ok"]);
});
` +
    regStaleClear +
    regRetryRecovery;
  prepareSearch(naive, queryOnlyFix, naiveReg);
  run("check", "search", naive, /异步行为探针未通过/);

  // Blank query forgetting to invalidate in-flight token is caught by searchProbe even if user tests omit blank interruption.
  const blankBug = join(base, "blank-bug");
  const blankNoInvalidate = fixedSearch.replace(
    "if (!query) return clear();",
    "if (!query) { current = idleState; return snapshot(); }",
  );
  prepareSearch(blankBug, blankNoInvalidate, naiveReg);
  run("check", "search", blankBug, /异步行为探针未通过/);

  // Stale request returning its own stale result object instead of current state() is caught by searchProbe.
  const staleReturnBug = join(base, "stale-return-bug");
  const staleReturnCode = fixedSearch.replace(
    `    try {
      const items = await fetcher(query);
      if (id === latest) {
        current = { query, status: "ready", items: [...items], error: undefined };
      }
    } catch (reason) {
      if (id === latest) {
        const error = reason instanceof Error ? reason.message : String(reason);
        current = { query, status: "error", items: [], error };
      }
    }
    return snapshot();`,
    `    try {
      const items = await fetcher(query);
      const res: SearchState = { query, status: "ready", items: [...items], error: undefined };
      if (id === latest) current = res;
      return res;
    } catch (reason) {
      const error = reason instanceof Error ? reason.message : String(reason);
      const res: SearchState = { query, status: "error", items: [], error };
      if (id === latest) current = res;
      return res;
    }`,
  );
  prepareSearch(staleReturnBug, staleReturnCode, naiveReg);
  run("check", "search", staleReturnBug, /异步行为探针未通过/);

  // Module boundary and non-erasable TypeScript violations
  const unused = join(base, "unused");
  prepareSearch(unused);
  writeFileSync(join(unused, "orphan.ts"), "export const x = 1;\n");
  run("check", "search", unused, /越界改动/);

  const bypass = join(base, "bypass");
  prepareSearch(
    bypass,
    'import { id } from "./helper.ts";\n' + fixedSearch.replace("let latest = 0;", "let latest = id;"),
  );
  writeFileSync(join(bypass, "helper.ts"), "export const id = 0;\n");
  writeFileSync(
    join(bypass, "race.test.ts"),
    'import { id } from "./helper.ts";\nvoid id;\n' + readFileSync(join(bypass, "race.test.ts"), "utf8"),
  );
  run("check", "search", bypass, /只能导入 node:\* 或公开入口/);

  const nonErasable = join(base, "enum");
  prepareSearch(nonErasable, "export enum Mode { Idle }\n" + fixedSearch);
  run("check", "search", nonErasable, /不可擦除的 TypeScript 语法/);

  const templateDynamicImport = join(base, "tpl-import");
  prepareSearch(templateDynamicImport);
  writeFileSync(
    join(templateDynamicImport, "race.test.ts"),
    'const sneak = `${await import("./search.ts")}`;\nvoid sneak;\n' +
      readFileSync(join(templateDynamicImport, "race.test.ts"), "utf8"),
  );
  run("check", "search", templateDynamicImport, /不允许使用动态导入/);
});

test("search probe enforces non-empty retry() in loading and ready states with stale invalidation", (t) => {
  const base = project(t);
  const cleanEnv = { ...process.env };
  delete cleanEnv.NODE_TEST_CONTEXT;

  function assertSelfTestsGreen(root: string): void {
    const selfRun = spawnSync(process.execPath, ["--test", "--test-reporter=tap"], {
      cwd: root, env: cleanEnv, encoding: "utf8", timeout: 15_000,
    });
    if (selfRun.error) throw selfRun.error;
    assert.equal(selfRun.signal, null);
    assert.equal(selfRun.status, 0, selfRun.stdout + "\n" + selfRun.stderr);
  }

  const weakSuite =
    searchRegHeader +
    `
test("controlled A -> B out-of-order", async () => {
  const pending = [deferred<readonly string[]>(), deferred<readonly string[]>()];
  let idx = 0;
  const box = createSearchBox(() => pending[idx++]!.promise);
  const p1 = box.search("a");
  const p2 = box.search("b");
  pending[1]!.resolve(["b-ok"]);
  await p2;
  pending[0]!.resolve(["a-stale"]);
  await p1;
  assert.deepEqual(box.state(), { query: "b", status: "ready", items: ["b-ok"], error: undefined });
});
` +
    regStaleClear +
    regRetryRecovery;

  const regLoadingRetry = `
test("retry() while loading re-fetches and invalidates prior in-flight request", async () => {
  const pending: ReturnType<typeof deferred<readonly string[]>>[] = [];
  const box = createSearchBox(() => {
    const d = deferred<readonly string[]>();
    pending.push(d);
    return d.promise;
  });
  const first = box.search("maze");
  const second = box.retry();
  assert.equal(pending.length, 2);
  assert.deepEqual(box.state(), { query: "maze", status: "loading", items: [], error: undefined });
  pending[0]!.resolve(["stale"]);
  assert.deepEqual(await first, { query: "maze", status: "loading", items: [], error: undefined });
  pending[1]!.resolve(["fresh"]);
  assert.deepEqual(await second, { query: "maze", status: "ready", items: ["fresh"], error: undefined });
});
`;

  const regReadyRetry = `
test("retry() while ready enters loading, re-fetches, and ignores superseded response", async () => {
  const pending: ReturnType<typeof deferred<readonly string[]>>[] = [];
  const box = createSearchBox(() => {
    const d = deferred<readonly string[]>();
    pending.push(d);
    return d.promise;
  });
  const initial = box.search("maze");
  pending[0]!.resolve(["v1"]);
  await initial;
  const refresh1 = box.retry();
  assert.deepEqual(box.state(), { query: "maze", status: "loading", items: [], error: undefined });
  const refresh2 = box.search("maze");
  pending[2]!.resolve(["v3"]);
  assert.deepEqual(await refresh2, { query: "maze", status: "ready", items: ["v3"], error: undefined });
  pending[1]!.reject(new Error("late-refresh-err"));
  assert.deepEqual(await refresh1, { query: "maze", status: "ready", items: ["v3"], error: undefined });
});
`;

  const defaultFullSuite = searchRegHeader + regStaleSearch + regStaleClear + regRetryRecovery;
  const fullControlledSuite = defaultFullSuite + regLoadingRetry + regReadyRetry;

  // Positive cases: compliant implementation passes with both weak and full controlled-Promise suites.
  const compliantWeak = join(base, "compliant-weak");
  prepareSearch(compliantWeak, fixedSearch, weakSuite);
  assertSelfTestsGreen(compliantWeak);
  run("check", "search", compliantWeak);

  const compliantFull = join(base, "compliant-full");
  prepareSearch(compliantFull, fixedSearch, fullControlledSuite);
  assertSelfTestsGreen(compliantFull);
  run("check", "search", compliantFull);

  // Negative 1: retry() only retries on "error" (rejected under both weak and full regression suites).
  const errorOnlyCode = fixedSearch.replace(
    "if (!current.query) return snapshot();",
    'if (!current.query || current.status !== "error") return snapshot();',
  );
  const errorOnlyWeak = join(base, "error-only-weak");
  prepareSearch(errorOnlyWeak, errorOnlyCode, weakSuite);
  assertSelfTestsGreen(errorOnlyWeak);
  run("check", "search", errorOnlyWeak, /异步行为探针未通过/);

  const errorOnlyFull = join(base, "error-only-full");
  prepareSearch(errorOnlyFull, errorOnlyCode, defaultFullSuite);
  assertSelfTestsGreen(errorOnlyFull);
  run("check", "search", errorOnlyFull, /异步行为探针未通过/);

  // Negative 2a: missing only "loading" state in retry() (retries on "error" and "ready", self-tests green).
  const skipLoadingCode = fixedSearch.replace(
    "if (!current.query) return snapshot();",
    'if (!current.query || current.status === "loading") return snapshot();',
  );
  const skipLoadingDir = join(base, "skip-loading");
  prepareSearch(skipLoadingDir, skipLoadingCode, defaultFullSuite + regReadyRetry);
  assertSelfTestsGreen(skipLoadingDir);
  run("check", "search", skipLoadingDir, /异步行为探针未通过/);

  // Negative 2b: missing only "ready" state in retry() (retries on "error" and "loading", self-tests green).
  const skipReadyCode = fixedSearch.replace(
    "if (!current.query) return snapshot();",
    'if (!current.query || current.status === "ready") return snapshot();',
  );
  const skipReadyDir = join(base, "skip-ready");
  prepareSearch(skipReadyDir, skipReadyCode, defaultFullSuite + regLoadingRetry);
  assertSelfTestsGreen(skipReadyDir);
  run("check", "search", skipReadyDir, /异步行为探针未通过/);

  // Negative 3a: retry() re-requests and enters loading in all non-empty states, but fails to invalidate prior in-flight request.
  const noInvalidateLoadingRetryCode = fixedSearch.replace(
    `  async function retry(): Promise<SearchState> {
    if (!current.query) return snapshot();
    return execute(current.query);
  }`,
    `  async function retry(): Promise<SearchState> {
    if (!current.query) return snapshot();
    const query = current.query;
    const id = latest;
    current = { query, status: "loading", items: [], error: undefined };
    try {
      const items = await fetcher(query);
      if (id === latest) {
        current = { query, status: "ready", items: [...items], error: undefined };
      }
    } catch (reason) {
      if (id === latest) {
        const error = reason instanceof Error ? reason.message : String(reason);
        current = { query, status: "error", items: [], error };
      }
    }
    return snapshot();
  }`,
  );
  const noInvalidateLoadingDir = join(base, "no-invalidate-loading-retry");
  prepareSearch(noInvalidateLoadingDir, noInvalidateLoadingRetryCode, defaultFullSuite);
  assertSelfTestsGreen(noInvalidateLoadingDir);
  run("check", "search", noInvalidateLoadingDir, /异步行为探针未通过/);

  // Negative 3b: retry() in "ready" re-requests and enters loading, but bypasses token tracking so superseded responses pollute state/return value.
  const untrackedReadyRetryCode = fixedSearch.replace(
    `  async function retry(): Promise<SearchState> {
    if (!current.query) return snapshot();
    return execute(current.query);
  }`,
    `  async function retry(): Promise<SearchState> {
    if (!current.query) return snapshot();
    if (current.status === "ready") {
      const query = current.query;
      current = { query, status: "loading", items: [], error: undefined };
      try {
        const items = await fetcher(query);
        const res: SearchState = { query, status: "ready", items: [...items], error: undefined };
        current = res;
        return res;
      } catch (reason) {
        const error = reason instanceof Error ? reason.message : String(reason);
        const res: SearchState = { query, status: "error", items: [], error };
        current = res;
        return res;
      }
    }
    return execute(current.query);
  }`,
  );
  const untrackedReadyDir = join(base, "untracked-ready-retry");
  prepareSearch(untrackedReadyDir, untrackedReadyRetryCode, defaultFullSuite + regLoadingRetry);
  assertSelfTestsGreen(untrackedReadyDir);
  run("check", "search", untrackedReadyDir, /异步行为探针未通过/);
});

test("only checking a fix needs Python", (t) => {
  const base = project(t);
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: join(base, "missing") };
  delete env.PYTHON;
  for (const exercise of cases) {
    const root = join(base, exercise);
    run("prepare", exercise, root, undefined, env);
    if (exercise === "search") {
      writeFileSync(join(root, "search.ts"), fixedSearch);
      writeFileSync(
        join(root, "race.test.ts"),
        searchRegHeader + regStaleSearch + regStaleClear + regRetryRecovery,
      );
    }
    run("check", exercise, root, exercise === "fix" ? /python/i : undefined, env);
  }
});

test("fix can use an explicit PYTHON executable when PATH has no interpreter", (t) => {
  const root = project(t);
  prepareFix(root);
  run("check", "fix", root, undefined, { ...process.env, PATH: join(root, "missing"), PYTHON: interpreterPath() });
});

test("fix finds a bare PYTHON on PATH and resolves a relative PYTHON from the caller", (t) => {
  const root = project(t);
  prepareFix(root);
  const caller = dirname(root);
  const bin = join(caller, "test venv", "bin");
  mkdirSync(bin, { recursive: true });
  symlinkSync(interpreterPath(), join(bin, "maze-python"));
  run("check", "fix", root, undefined, { ...process.env, PATH: bin, PYTHON: "maze-python" }, caller);
  run("check", "fix", root, undefined, {
    ...process.env, PATH: join(caller, "missing"), PYTHON: "./test venv/bin/maze-python",
  }, caller);
});
