/** Exercise the exact installer from the README in a temporary HOME, offline. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync,
  rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const repo = dirname(import.meta.dirname);
const readme = readFileSync(join(repo, "README.md"), "utf8");

function installer(text: string): string {
  const blocks = [...text.matchAll(/<!-- maze-install -->\s*```sh\n(.*?)\n```/gs)];
  assert.equal(blocks.length, 1, "Expected one marked install block per README");
  const script = blocks[0]?.[1];
  assert.ok(script);
  return script;
}

test("README translations link to each other and use the same shell commands", () => {
  const docs = readdirSync(repo).filter((name) => /^README.*\.md$/.test(name));
  const commands = /^```sh\n.*?\n```$/gms;
  for (const doc of docs) {
    const text = readFileSync(join(repo, doc), "utf8");
    const links = new Set([...text.matchAll(/\]\((README[^/)]*\.md)\)/g)].map((match) => match[1]));
    assert.deepEqual(links, new Set(docs.filter((other) => other !== doc)), doc);
    assert.equal(installer(text), installer(readme), doc);
    assert.deepEqual(text.match(commands), readme.match(commands), doc);
  }
});

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "maze-install-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "fake home");
  const dest = join(home, ".agents/skills/maze");
  mkdirSync(home);

  function stub(command: "gh" | "cp", body: string) {
    writeFileSync(join(root, command), `#!/bin/sh\nset -eu\n${body}\n`, { mode: 0o755 });
  }
  stub("gh", "mkdir -p maze/skills/maze\necho current > maze/skills/maze/SKILL.md");

  function install(success = true) {
    const result = spawnSync("/bin/sh", ["-c", installer(readme)], {
      cwd: root, env: { HOME: home, PATH: `${root}:/usr/bin:/bin` }, timeout: 10_000, encoding: "utf8",
    });
    if (result.error) throw result.error;
    assert.equal(result.signal, null);
    assert.equal(result.status === 0, success, result.stderr || result.stdout);
  }

  return { root, dest, stub, install };
}

test("the documented installer copies the new checkout", (t) => {
  const { dest, install } = fixture(t);
  install();
  assert.equal(readFileSync(join(dest, "SKILL.md"), "utf8"), "current\n");
});

test("a failed clone cannot install a stale checkout", (t) => {
  const { root, dest, stub, install } = fixture(t);
  const stale = join(root, "maze/skills/maze");
  mkdirSync(stale, { recursive: true });
  writeFileSync(join(stale, "SKILL.md"), "stale");
  stub("gh", "exit 9");
  install(false);
  assert.ok(!existsSync(dest));
});

test("a failed cd cannot install from the working directory", (t) => {
  const { root, dest, stub, install } = fixture(t);
  const stale = join(root, "skills/maze");
  mkdirSync(stale, { recursive: true });
  writeFileSync(join(stale, "SKILL.md"), "unrelated");
  stub("gh", "exit 0");
  install(false);
  assert.ok(!existsSync(dest));
});

test("a partial copy leaves no installation or staging directory", (t) => {
  const { dest, stub, install } = fixture(t);
  stub("cp", 'mkdir -p "$3"\necho partial > "$3/SKILL.md"\nexit 8');
  install(false);
  assert.deepEqual(readdirSync(dirname(dest)), []);
});

test("an empty SKILL.md leaves no installation or staging directory", (t) => {
  const { dest, stub, install } = fixture(t);
  stub("gh", "mkdir -p maze/skills/maze\n: > maze/skills/maze/SKILL.md");
  install(false);
  assert.deepEqual(readdirSync(dirname(dest)), []);
});

test("the installer preserves an existing installation", (t) => {
  const { dest, install } = fixture(t);
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, "SKILL.md"), "local");
  install();
  assert.deepEqual(readdirSync(dest), ["SKILL.md"]);
  assert.equal(readFileSync(join(dest, "SKILL.md"), "utf8"), "local");
});

test("the installer preserves a dangling link", (t) => {
  const { root, dest, install } = fixture(t);
  mkdirSync(dirname(dest), { recursive: true });
  const target = join(root, "missing");
  symlinkSync(target, dest);
  install();
  assert.equal(readlinkSync(dest), target);
  assert.ok(!existsSync(target));
});
