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
const cases = ["audit", "fix", "release", "fresh", "unavailable"] as const;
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

test("only checking a fix needs Python", (t) => {
  const base = project(t);
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: join(base, "missing") };
  delete env.PYTHON;
  for (const exercise of cases) {
    const root = join(base, exercise);
    run("prepare", exercise, root, undefined, env);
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
