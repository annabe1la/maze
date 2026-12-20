import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename, dirname, isAbsolute, resolve, sep } from "node:path";
import { test, type TestContext } from "node:test";
import { buildStandalone, entries } from "../scripts/build.ts";
import { compareVersion, formatVersion, parseVersion } from "../src/share.ts";

const skill = join(import.meta.dirname, "..", "skills", "maze");
const resources = [
  "scripts/snapshot.mjs", "references/verification.md", "assets/correction.md",
  "assets/feature-map.md", "assets/AGENTS.example.md", "assets/pull_request_template.md",
];
const modes = {
  体检: "只给了 Skill 名时，先做只读检查。",
  纠错或实现: "在指定范围内做到可验证的改动。",
  建立验证路径: "先覆盖一条真实的用户路径和一个能暴露缺陷的边界。",
  验收: "仅评估，不自动合并或发布。",
};

// The two metadata files use JSON strings on one line. This is not a general YAML parser.
function quoted(value: string | undefined, field: string): string {
  assert(value && value.startsWith('"'), field);
  let text: unknown;
  try {
    text = JSON.parse(value);
  } catch {
    assert.fail(field);
  }
  assert(typeof text === "string" && text.trim(), field);
  return text;
}

function validate(root: string): void {
  assert.equal(basename(root), "maze", "directory");
  const doc = readFileSync(join(root, "SKILL.md"), "utf8");
  const header = /^---\nname: maze\ndescription: (.+)\nmetadata:\n  version: "\d+\.\d+"\n---\n/.exec(doc);
  assert(header, "frontmatter");
  const description = quoted(header[1], "description");
  assert([...description].length <= 1024 && !/[<>]/.test(description), "description");

  const ui = readFileSync(join(root, "agents/openai.yaml"), "utf8");
  const fields = /^interface:\n  display_name: "maze"\n  short_description: (.+)\n  default_prompt: (.+)\n?$/.exec(ui);
  assert(fields, "interface");
  const length = [...quoted(fields[1], "short_description")].length;
  assert(length >= 25 && length <= 64, "short_description");
  assert.match(quoted(fields[2], "default_prompt"), /\$maze(?![A-Za-z0-9_-])/, "default_prompt");

  const body = doc.slice(header[0].length);
  const lines = body.split("\n");
  for (const [name, rule] of Object.entries(modes)) {
    const rows = lines.filter(line => line.startsWith("- **" + name + "**。"));
    assert(rows.length === 1 && rows[0]?.includes(rule), name);
  }
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    assert(!entry.isSymbolicLink(), "symlink " + path);
    assert.doesNotMatch(entry.name, /\.py[co]?$/i, "Python file " + path);
    if (entry.isFile() && /\.(?:md|yaml)$/i.test(entry.name)) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /\b(?:snapshot|share|evals\/run)\.py\b/, "stale tool " + path);
    }
  }

  const links = new Set(Array.from(body.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g), match => match[1]!));
  for (const path of resources) assert(links.has(path), "missing links " + path);
  for (const link of links) {
    if (link.includes("://")) continue;
    const target = resolve(root, link);
    assert(!isAbsolute(link) && target.startsWith(resolve(root) + sep), link);
    const stats = statSync(target);
    assert(stats.isFile() && stats.size > 0, link);
  }
}

function copySkill(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "maze-skill-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const copy = join(dir, "maze");
  cpSync(skill, copy, { recursive: true });
  validate(copy);
  return copy;
}

test("the distributed skill has valid metadata, instructions and resources", () => {
  validate(skill);
});

test("CI and local runs discover newly added test files and propagate failures", (t) => {
  const repo = dirname(import.meta.dirname);
  const workflow = readFileSync(join(repo, ".github/workflows/checks.yml"), "utf8");
  const { scripts } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "maze-discovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "tests/nested"), { recursive: true });
  writeFileSync(join(dir, "tests/future.test.ts"), 'throw new Error("new top-level test");');
  writeFileSync(join(dir, "tests/nested/future.test.ts"), 'throw new Error("new nested test");');
  writeFileSync(join(dir, "tests/evals.test.ts"), 'throw new Error("evaluation test");');
  for (const script of ["test", "test:tools"]) {
    // Run the exact command on a synthetic project, outside the parent test runner.
    const result = spawnSync("/bin/sh", ["-c", scripts[script]], {
      cwd: dir, env: { PATH: dirname(process.execPath) }, encoding: "utf8", timeout: 10_000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /new top-level test/);
    assert.match(result.stdout, /new nested test/);
    if (script === "test") assert.match(result.stdout, /evaluation test/);
    else assert.doesNotMatch(result.stdout, /evaluation test/);
  }
  assert.match(workflow, /^ +fetch-depth: 0$/m);
  assert.match(workflow, /^ +fetch-tags: true$/m);
  assert.match(workflow, /^ +run: npm test$/m);
});

test("older Node runtimes cannot report success without running a CLI", () => {
  for (const file of ["skills/maze/scripts/snapshot.mjs", "scripts/share.mjs", "evals/run.mjs"]) {
    const source = readFileSync(join(import.meta.dirname, "..", file), "utf8");
    const result = spawnSync(process.execPath, ["--input-type=module", "-", "--help"], {
      input: "delete import.meta.main;\n" + source, encoding: "utf8", timeout: 10_000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 2, file);
    assert.match(result.stderr, /Node\.js 24\.2\+/);
    assert.equal(result.stdout, "");
  }
});

test("damaged metadata, instructions and missing resources are rejected", (t) => {
  const copy = copySkill(t);
  const doc = join(copy, "SKILL.md");
  const text = readFileSync(doc, "utf8");
  const mutations: [RegExp, string][] = [
    [/frontmatter/, text.replace(/^description: .*\n/m, "")],
    [/description/, text.replace(/^description: .*/m, 'description: " "')],
    [/description/, text.replace('description: "', 'description: ["')],
    [/体检/, text.replace(/^- \*\*.*$/gm, "")],
    [/体检/, text.replace("先做只读检查", "先直接改写文件")],
    [/验收/, text.replace("不自动合并或发布", "自动合并或发布")],
    [/missing links/, text.replace("assets/correction.md", "assets/feature-map.md")],
  ];
  for (const [reason, mutated] of mutations) {
    assert.notEqual(text, mutated);
    writeFileSync(doc, mutated);
    assert.throws(() => validate(copy), reason);
  }
  writeFileSync(doc, text);
  const ui = join(copy, "agents/openai.yaml");
  writeFileSync(ui, readFileSync(ui, "utf8").replace("$maze", "$maze-old"));
  assert.throws(() => validate(copy), /default_prompt/);
});

test("the package rejects old Python tools and references to them", (t) => {
  const copy = copySkill(t);
  const guide = join(copy, "references/verification.md");
  const original = readFileSync(guide, "utf8");
  assert.match(original, /snapshot\.mjs/);
  writeFileSync(guide, original.replace("snapshot.mjs", "snapshot.py"));
  assert.throws(() => validate(copy), /stale tool/);
  writeFileSync(guide, original);
  writeFileSync(join(copy, "scripts/snapshot.py"), "# obsolete\n");
  assert.throws(() => validate(copy), /Python file/);
});

test("project, lockfile, skill metadata and CLI --version outputs match under unified comparison", () => {
  const repo = dirname(import.meta.dirname);
  const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { version: string };
  const lock = JSON.parse(readFileSync(join(repo, "package-lock.json"), "utf8")) as {
    version: string;
    packages: { "": { version: string } };
  };
  const doc = readFileSync(join(skill, "SKILL.md"), "utf8");
  const skillVerRaw = /^metadata:\n  version: "([^"]+)"/m.exec(doc)?.[1];
  assert.equal(pkg.version, "1.0.0");
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.equal(skillVerRaw, "1.0");

  const pkgVer = parseVersion(pkg.version);
  const skillVer = parseVersion(skillVerRaw!);
  const tagVer = parseVersion("v1.0");
  assert.ok(pkgVer && skillVer && tagVer);
  assert.equal(compareVersion(pkgVer, skillVer), 0);
  assert.equal(compareVersion(skillVer, tagVer), 0);
  assert.equal(formatVersion(pkgVer), "v1.0");
  assert.equal(formatVersion(skillVer), "v1.0");
  assert.equal(formatVersion([1, 0, 1]), "v1.0.1");

  for (const target of Object.values(entries)) {
    const cli = join(repo, target);
    for (const flag of ["--version", "-v"]) {
      const res = spawnSync(process.execPath, [cli, flag], { encoding: "utf8", timeout: 10_000 });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(res.stdout.trim(), `maze ${pkg.version}`);
    }
    const combined = spawnSync(process.execPath, [cli, "--version", "--help"], { encoding: "utf8", timeout: 10_000 });
    assert.equal(combined.status, 2, `${target} --version --help`);
  }
});

test("standalone CLI builder rejects bare builtins, relative or external modules, dynamic imports and createRequire", () => {
  const repo = dirname(import.meta.dirname);
  for (const [source, target] of Object.entries(entries)) {
    const code = readFileSync(join(repo, source), "utf8");
    assert.equal(buildStandalone(source, code), readFileSync(join(repo, target), "utf8"));
  }

  const valid = 'import { join } from "node:path";\nimport { stripTypeScriptTypes } from "node:module";\nconsole.log(join("a", "b"), typeof stripTypeScriptTypes);\n';
  assert.match(buildStandalone("src/sample.ts", valid), /node:path/);

  const forbidden: [string, RegExp][] = [
    ['import fs from "fs";\nconsole.log(fs);\n', /non-node builtin/],
    ['export { join } from "path";\n', /non-node builtin/],
    ['import fake from "node:not-a-builtin";\nconsole.log(fake);\n', /non-node builtin/],
    ['import { helper } from "./helper.mjs";\nconsole.log(helper);\n', /non-node builtin/],
    ['export * from "./helper.mjs";\n', /non-node builtin/],
    ['import ts from "typescript";\nconsole.log(ts.version);\n', /non-node builtin/],
    ['const mod = await import("node:fs");\nconsole.log(mod);\n', /dynamic import/],
    ['const mod = await import("./lazy.mjs");\nconsole.log(mod);\n', /dynamic import/],
    ['const fs = require("node:fs");\nconsole.log(fs);\n', /require\(\)/],
    ['import { createRequire } from "node:module";\nconsole.log(createRequire);\n', /createRequire/],
    ['import { createRequire as makeReq } from "node:module";\nconsole.log(makeReq);\n', /createRequire/],
    ['export { createRequire as cr } from "node:module";\n', /createRequire/],
    ['import * as mod from "node:module";\nconsole.log(mod.createRequire);\n', /explicit named imports/],
    ['import mod from "node:module";\nconsole.log((mod as Record<string, unknown>)["createRequire"]);\n', /explicit named imports/],
    ['export * from "node:module";\n', /wildcard re-export/],
    ['const m = (process as unknown as { getBuiltinModule: (id: string) => unknown }).getBuiltinModule("node:module");\nconsole.log(m);\n', /getBuiltinModule/],
  ];
  for (const [snippet, pattern] of forbidden) {
    assert.throws(() => buildStandalone("src/bad.ts", snippet), pattern, snippet);
  }
});

test("distributed skill and standalone CLIs execute in isolation without node_modules or src", (t) => {
  const repo = dirname(import.meta.dirname);
  const isolated = mkdtempSync(join(tmpdir(), "maze-isolated-"));
  t.after(() => rmSync(isolated, { recursive: true, force: true }));

  // 1. Standalone snapshot.mjs inside an isolated skill installation.
  const home = join(isolated, "home");
  const installedSkill = join(home, ".agents/skills/maze");
  mkdirSync(join(home, ".claude"), { recursive: true });
  cpSync(skill, installedSkill, { recursive: true });

  const work = join(isolated, "project");
  mkdirSync(work);
  writeFileSync(join(work, "app.ts"), "export const answer = 42;\n");
  const snapshotCli = join(installedSkill, "scripts/snapshot.mjs");
  const rec = spawnSync(process.execPath, [snapshotCli, "--", "app.ts"], { cwd: work, encoding: "utf8", timeout: 10_000 });
  assert.equal(rec.status, 0, rec.stderr);
  const parsed = JSON.parse(rec.stdout) as { digest: string; status: string };
  assert.equal(parsed.status, "recorded");

  const match = spawnSync(process.execPath, [snapshotCli, "--expect", parsed.digest, "--", "app.ts"], {
    cwd: work, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(match.status, 0, match.stderr);
  writeFileSync(join(work, "app.ts"), "export const answer = 43;\n");
  const changed = spawnSync(process.execPath, [snapshotCli, "--expect", parsed.digest, "--", "app.ts"], {
    cwd: work, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(changed.status, 1, changed.stderr);

  // 2. Standalone share.mjs without node_modules or repository src/.
  const toolsDir = join(isolated, "standalone-tools");
  mkdirSync(join(toolsDir, "scripts"), { recursive: true });
  cpSync(join(repo, "scripts/share.mjs"), join(toolsDir, "scripts/share.mjs"));
  const shared = spawnSync(process.execPath, [join(toolsDir, "scripts/share.mjs")], {
    cwd: toolsDir, env: { HOME: home }, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(shared.status, 0, shared.stderr);
  const checked = spawnSync(process.execPath, [join(toolsDir, "scripts/share.mjs"), "--check"], {
    cwd: toolsDir, env: { HOME: home }, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(checked.status, 0, checked.stderr);

  // 3. Standalone evals/run.mjs with fixtures only (no node_modules or src/).
  mkdirSync(join(toolsDir, "evals"), { recursive: true });
  cpSync(join(repo, "evals/run.mjs"), join(toolsDir, "evals/run.mjs"));
  cpSync(join(repo, "evals/fixtures"), join(toolsDir, "evals/fixtures"), { recursive: true });
  const exerciseDir = join(isolated, "photos");
  const prep = spawnSync(process.execPath, [join(toolsDir, "evals/run.mjs"), "prepare", "release", exerciseDir], {
    cwd: toolsDir, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(prep.status, 0, prep.stderr);
  const grade = spawnSync(process.execPath, [join(toolsDir, "evals/run.mjs"), "check", "release", exerciseDir], {
    cwd: toolsDir, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(grade.status, 0, grade.stderr);
});
