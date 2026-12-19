import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync,
  unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { test, type TestContext } from "node:test";

const root = dirname(import.meta.dirname);
const modes = [[], ["--check"]];

function fixture(t: TestContext) {
  const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "maze-share-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, "fake home");
  const source = join(home, ".agents/skills/maze");
  const claude = join(home, ".claude/skills/maze");
  const command = join(home, ".gemini/commands/maze.toml");
  cpSync(join(root, "skills/maze"), source, { recursive: true });
  mkdirSync(join(home, ".claude"));

  function share(status: number, ...args: string[]) {
    const result = spawnSync(process.execPath, [join(root, "scripts/share.mjs"), ...args], {
      cwd: home, env: { HOME: home }, encoding: "utf8", timeout: 10_000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stderr);
    return result;
  }

  return { temp, home, source, claude, command, share };
}

test("all clients share one installation and aliases are only processed once", (t) => {
  const { home, claude, source, command, share } = fixture(t);
  const clients = [".gemini/config", ".gemini/antigravity-ide", ".cursor", ".trae", ".codeium/windsurf"];
  for (const folder of clients) mkdirSync(join(home, folder), { recursive: true });
  const old = join(home, ".gemini/antigravity/skills");
  mkdirSync(dirname(old));
  symlinkSync("../config/skills", old, "dir");
  share(1, "--check");
  assert.ok(!existsSync(dirname(claude)));
  share(0);
  share(0);
  const { stdout } = share(0, "--check");
  assert.equal(stdout.match(/已就绪/g)?.length, 6);
  assert.ok(!existsSync(command));
  for (const target of [claude, join(old, "maze"), ...clients.map((p) => join(home, p, "skills/maze"))]) {
    assert.ok(lstatSync(target).isSymbolicLink());
    assert.ok(!isAbsolute(readlinkSync(target)));
    for (const file of ["SKILL.md", "references/verification.md", "scripts/snapshot.mjs"]) {
      assert.equal(realpathSync.native(join(target, file)), realpathSync.native(join(source, file)));
    }
  }
});

test("missing and empty SKILL.md fail before creating any client entries", (t) => {
  const { source, claude, share } = fixture(t);
  const skill = join(source, "SKILL.md");
  unlinkSync(skill);
  assert.match(share(2).stderr, /请先安装/);
  writeFileSync(skill, "");
  assert.match(share(2).stderr, /请先安装/);
  assert.ok(!existsSync(dirname(claude)));
});

test("client links follow a master switched between versions and then a directory", (t) => {
  const { temp, source, claude, share } = fixture(t);
  const first = join(temp, "version 1");
  const second = join(temp, "version 2");
  renameSync(source, first);
  cpSync(first, second, { recursive: true });
  symlinkSync(first, source, "dir");
  share(0);
  share(0, "--check");
  assert.equal(realpathSync.native(claude), first);
  unlinkSync(source);
  symlinkSync(second, source, "dir");
  assert.equal(realpathSync.native(claude), second);
  share(0, "--check");
  unlinkSync(source);
  cpSync(second, source, { recursive: true });
  assert.equal(realpathSync.native(claude), source);
  share(0, "--check");
});

test("a link pinned to the current version is reported and preserved", (t) => {
  const { temp, source, claude, share } = fixture(t);
  const version = join(temp, "version 1");
  renameSync(source, version);
  symlinkSync(version, source, "dir");
  mkdirSync(dirname(claude));
  symlinkSync(version, claude, "dir");
  for (const args of modes) {
    assert.match(share(1, ...args).stderr, /冲突/);
    assert.equal(readlinkSync(claude), version);
  }
});

test("clients may use the shared skills directory itself", (t) => {
  const { source, claude, share } = fixture(t);
  symlinkSync(dirname(source), dirname(claude), "dir");
  share(0, "--check");
  share(0);
  assert.ok(!lstatSync(source).isSymbolicLink());
});

test("a skills directory pointing to the package cannot create a self-link", (t) => {
  const { source, claude, share } = fixture(t);
  symlinkSync(source, dirname(claude), "dir");
  for (const args of modes) {
    assert.match(share(1, ...args).stderr, /共享包内/);
    assert.equal(lstatSync(join(source, "maze"), { throwIfNoEntry: false }), undefined);
    assert.equal(readlinkSync(dirname(claude)), source);
  }
});

test("a redirected client cannot create a skills folder inside a linked version", (t) => {
  const { home, source, share } = fixture(t);
  const version = join(home, "version 1");
  renameSync(source, version);
  symlinkSync(version, source, "dir");
  symlinkSync(join(version, "assets"), join(home, ".cursor"), "dir");
  for (const args of modes) {
    assert.match(share(1, ...args).stderr, /共享包内/);
    assert.ok(!existsSync(join(version, "assets/skills")));
  }
});

test("Gemini commands cannot be written into a package subdirectory", (t) => {
  const { source, command, share } = fixture(t);
  mkdirSync(dirname(dirname(command)));
  symlinkSync(join(source, "references"), dirname(command), "dir");
  share(0);
  for (const args of modes) {
    assert.match(share(1, "--gemini-command", ...args).stderr, /共享包内/);
    assert.ok(!existsSync(command));
  }
});

test("a command and a skill may share the same directory", (t) => {
  const { claude, source, command, share } = fixture(t);
  share(0);
  mkdirSync(dirname(dirname(command)));
  symlinkSync(dirname(claude), dirname(command), "dir");
  share(1, "--gemini-command", "--check");
  assert.ok(!existsSync(command));
  share(0, "--gemini-command");
  assert.ok(lstatSync(command).isFile());
  assert.equal(realpathSync.native(claude), source);
  share(0, "--gemini-command", "--check");
});

test("a client folder outside HOME is rejected even when its name starts with HOME", (t) => {
  const { home, claude, share } = fixture(t);
  const outside = home + " other skills";
  mkdirSync(outside);
  symlinkSync(outside, dirname(claude), "dir");
  for (const args of modes) {
    assert.match(share(1, ...args).stderr, /个人目录以外/);
    assert.deepEqual(readdirSync(outside), []);
  }
});

test("a redirected configuration directory cannot create folders outside HOME", (t) => {
  const { home, temp, share } = fixture(t);
  const outside = join(temp, "other config");
  mkdirSync(outside);
  symlinkSync(outside, join(home, ".cursor"), "dir");
  symlinkSync(outside, join(home, ".gemini"), "dir");
  for (const args of modes) {
    assert.match(share(1, "--gemini-command", ...args).stderr, /个人目录以外/);
    assert.deepEqual(readdirSync(outside), []);
  }
});

test("files in place of client folders are reported without modification", (t) => {
  const { home, claude, share } = fixture(t);
  const cursor = join(home, ".cursor");
  writeFileSync(dirname(claude), "personal");
  writeFileSync(cursor, "client config");
  for (const args of modes) {
    const { stderr } = share(1, ...args);
    assert.ok(stderr.includes(`目录 ${dirname(claude)}`));
    assert.ok(stderr.includes(`目录 ${cursor}`));
    assert.equal(readFileSync(dirname(claude), "utf8"), "personal");
    assert.equal(readFileSync(cursor, "utf8"), "client config");
  }
});

test("a dangling client folder is preserved", (t) => {
  const { home, claude, share } = fixture(t);
  const missing = join(home, "missing");
  symlinkSync(missing, dirname(claude), "dir");
  for (const args of modes) {
    share(1, ...args);
    assert.ok(!existsSync(missing));
    assert.equal(readlinkSync(dirname(claude)), missing);
  }
});

test("dangling links and private skill directories are preserved", (t) => {
  const { claude, share } = fixture(t);
  mkdirSync(dirname(claude));
  symlinkSync("missing", claude);
  share(1);
  assert.equal(readlinkSync(claude), "missing");
  unlinkSync(claude);
  mkdirSync(claude);
  const skill = join(claude, "SKILL.md");
  writeFileSync(skill, "private");
  share(1);
  assert.equal(readFileSync(skill, "utf8"), "private");
});

test("legacy Gemini command remains byte compatible with v0.4 and opt-in", (t) => {
  const { home, command, share } = fixture(t);
  share(0);
  assert.ok(!existsSync(join(home, ".gemini")));
  share(1, "--gemini-command", "--check");
  assert.ok(!existsSync(join(home, ".gemini")));
  share(0, "--gemini-command");
  share(0, "--gemini-command", "--check");
  const content = readFileSync(command);
  assert.equal(createHash("sha256").update(content).digest("hex"),
    "c5a79a1a0fcd57c16022eea25ffedf7b03b6a6d1e5f095469b4aa014513b32b9");
  const text = content.toString();
  assert.ok(text.includes("~/.agents/skills/maze/SKILL.md"));
  assert.equal(text.split("{{args}}").length, 2);
  assert.ok(!text.includes("!{"));
  writeFileSync(command, "personal");
  share(1, "--gemini-command");
  assert.equal(readFileSync(command, "utf8"), "personal");
  const original = join(home, "original.toml");
  writeFileSync(original, content);
  unlinkSync(command);
  symlinkSync(original, command);
  assert.match(share(1, "--gemini-command").stderr, /冲突/);
  assert.equal(readlinkSync(command), original);
});

test("help and invalid flags do not configure clients", (t) => {
  const { claude, share } = fixture(t);
  assert.match(share(0, "--help").stdout, /--gemini-command/);
  share(2, "--typo");
  assert.ok(!existsSync(dirname(claude)));
});
