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

test("documented README sample and verification.md snapshot commands execute end to end", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "maze-doc-examples-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const nodeBin = dirname(process.execPath);
  const env = { HOME: join(temp, "home"), TMPDIR: temp, PATH: `${nodeBin}:/usr/bin:/bin` };

  // 1. Execute the documented README quick-try release sample block.
  const blocks = [...readme.matchAll(/```sh\n(.*?)\n```/gs)].map((m) => m[1]!);
  const releaseExample = blocks.find((b) => b.includes("prepare release"));
  assert.ok(releaseExample, "Expected prepare release block in README");
  const sampleRun = spawnSync("/bin/sh", ["-eu", "-c", releaseExample], {
    cwd: repo, env, encoding: "utf8", timeout: 15_000,
  });
  assert.equal(sampleRun.status, 0, sampleRun.stderr);
  const preparedPath = sampleRun.stdout.trim().split("\n").at(-1)!;
  assert.ok(existsSync(join(preparedPath, "qa.json")));

  // 2. Execute the documented verification.md snapshot commands against an isolated HOME installation.
  const homeSkill = join(env.HOME, ".agents/skills/maze");
  mkdirSync(dirname(homeSkill), { recursive: true });
  const copyRes = spawnSync("/bin/cp", ["-R", join(repo, "skills/maze"), homeSkill]);
  assert.equal(copyRes.status, 0);

  const guide = readFileSync(join(repo, "skills/maze/references/verification.md"), "utf8");
  const snapBlock = /```sh\n(.*?)\n```/s.exec(guide)?.[1];
  assert.ok(snapBlock, "Expected sh block in verification.md");
  const [cmdRecord, cmdExpect, cmdBaseline, cmdBaselineAdded] = snapBlock.trim().split("\n");
  assert.ok(cmdRecord && cmdExpect && cmdBaseline && cmdBaselineAdded);

  const proj = join(temp, "sample-app");
  mkdirSync(join(proj, "src"), { recursive: true });
  mkdirSync(join(proj, "tests"), { recursive: true });
  writeFileSync(join(proj, "src/main.ts"), "export const v = 1;\n");
  writeFileSync(join(proj, "tests/main.test.ts"), "export const t = 1;\n");
  writeFileSync(join(proj, "src/extra.ts"), "export const extra = true;\n");
  const baseJson = join(temp, "saved-baseline.json");

  const r1 = spawnSync("/bin/sh", ["-eu", "-c", cmdRecord], { cwd: proj, env, encoding: "utf8", timeout: 10_000 });
  assert.equal(r1.status, 0, r1.stderr);
  writeFileSync(baseJson, r1.stdout);
  const digest = (JSON.parse(r1.stdout) as { digest: string }).digest;

  const r2 = spawnSync("/bin/sh", ["-eu", "-c", cmdExpect], {
    cwd: proj, env: { ...env, PREVIOUS_DIGEST: digest }, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(r2.status, 0, r2.stderr);

  const r3 = spawnSync("/bin/sh", ["-eu", "-c", cmdBaseline], {
    cwd: proj, env: { ...env, BASELINE_JSON: baseJson }, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(r3.status, 0, r3.stderr);
  assert.deepEqual((JSON.parse(r3.stdout) as { changes: { added: string[] } }).changes.added, []);

  const r4 = spawnSync("/bin/sh", ["-eu", "-c", cmdBaselineAdded], {
    cwd: proj, env: { ...env, BASELINE_JSON: baseJson }, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(r4.status, 1, r4.stderr);
  assert.deepEqual((JSON.parse(r4.stdout) as { changes: { added: string[] } }).changes.added, ["src/extra.ts"]);

  // 3. Execute the README baseline example block as well.
  const readmeSnapExample = blocks.find((b) => b.includes("snapshot.mjs --baseline"));
  assert.ok(readmeSnapExample, "Expected snapshot --baseline block in README");
  const readmeLines = readmeSnapExample.trim().split("\n");
  const readmeCheck = spawnSync(
    "/bin/sh",
    ["-eu", "-c", `${readmeLines[0]}\ntrap 'rm -f "$base"' EXIT\n${readmeLines[1]}\n${readmeLines[2]}\nif ${readmeLines[3]} >/dev/null; then exit 1; fi`],
    { cwd: repo, env, encoding: "utf8", timeout: 10_000 },
  );
  assert.equal(readmeCheck.status, 0, readmeCheck.stderr);
});
