import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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
    return shareEnv(status, {}, ...args);
  }

  function shareEnv(status: number, extraEnv: NodeJS.ProcessEnv, ...args: string[]) {
    const result = spawnSync(process.execPath, [join(root, "scripts/share.mjs"), ...args], {
      cwd: home, env: { HOME: home, ...extraEnv }, encoding: "utf8", timeout: 10_000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, status, result.stderr || result.stdout);
    return result;
  }

  return { temp, home, source, claude, command, share, shareEnv };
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
  const { home, source, claude, share } = fixture(t);
  const skill = join(source, "SKILL.md");
  unlinkSync(skill);
  const missingErr = share(2).stderr;
  assert.match(missingErr, /请先安装/);
  assert.match(missingErr, /--sync/);
  assert.doesNotMatch(missingErr, /^用法:/);
  writeFileSync(skill, "");
  assert.match(share(2).stderr, /请先安装/);
  assert.ok(!existsSync(dirname(claude)));

  // When no secondary client folders exist (e.g. Codex-only environment), report explicit readiness.
  rmSync(join(home, ".claude"), { recursive: true, force: true });
  rmSync(source, { recursive: true, force: true });
  assert.match(share(0, "--sync").stdout, /未检测到其他已配置的客户端目录/);
  assert.match(share(0, "--check").stdout, /未检测到其他已配置的客户端目录/);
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
  assert.match(share(0, "--help").stdout, /--sync/);
  share(2, "--typo");
  share(2, "--sync", "--check");
  share(2, "--backup");
  assert.ok(!existsSync(dirname(claude)));
});

const releaseCache = new Map<string, [string, Buffer][]>();
const requiredHistoryTags = ["v0.2", "v0.3", "v0.4", "v0.5", "v0.6", "v0.7"] as const;

function ensureGitTag(tag: string): void {
  const probe = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${tag}^{commit}`], {
    cwd: root, encoding: "utf8",
  });
  if (probe.status !== 0) {
    assert.fail(
      `缺少历史 Git 标签 ${tag}（常见于浅克隆）。请先运行 \`git fetch --tags\` 取回完整历史标签后再执行 npm test。`,
    );
  }
}

function writeOfficialRelease(tag: string, target: string): void {
  let files = releaseCache.get(tag);
  if (!files) {
    ensureGitTag(tag);
    const names = execFileSync("git", ["ls-tree", "-r", "--name-only", tag, "skills/maze"], {
      cwd: root, encoding: "utf8",
    }).trim().split("\n");
    files = names.map((full) => [
      full.slice("skills/maze/".length),
      execFileSync("git", ["show", `${tag}:${full}`], { cwd: root }),
    ]);
    releaseCache.set(tag, files);
  }
  rmSync(target, { recursive: true, force: true });
  for (const [rel, bytes] of files) {
    const dest = join(target, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  }
}

function writeOfficialV06(target: string): void {
  writeOfficialRelease("v0.6", target);
}

test("sync installs cleanly, upgrades a known old release and stays idempotent", (t) => {
  const { source, claude, share } = fixture(t);
  rmSync(source, { recursive: true, force: true });
  assert.match(share(0, "--sync").stdout, /已安装 v1\.0/);
  assert.equal(realpathSync.native(claude), source);
  assert.match(share(0, "--sync").stdout, /v1\.0, 已是最新/);

  writeOfficialV06(source);
  assert.match(share(0, "--check").stdout, /版本落后: 当前 v0\.6, 仓库 v1\.0/);
  assert.match(share(0, "--sync").stdout, /已从 v0\.6 更新至 v1\.0/);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "1\.0"/);
  assert.match(share(0, "--check").stdout, /v1\.0, .*, 与当前仓库一致/);

  // Direct upgrade from published v0.7 to v1.0.
  writeOfficialRelease("v0.7", source);
  assert.match(share(0, "--check").stdout, /版本落后: 当前 v0\.7, 仓库 v1\.0/);
  assert.match(share(0, "--sync").stdout, /已从 v0\.7 更新至 v1\.0/);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "1\.0"/);
});

test("sync enforces concurrency lock and reclaims stale dead-process locks", (t) => {
  const { source, share } = fixture(t);
  writeOfficialV06(source);
  const lockPath = join(dirname(source), ".maze.sync.lock");
  writeFileSync(lockPath, `${process.pid}\n`);
  assert.match(share(1, "--sync").stderr, /另一个同步进程正在运行/);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "0\.6"/);

  // Replace with an unreachable/dead PID and verify stale lock recovery.
  writeFileSync(lockPath, "99999999\n");
  assert.match(share(0, "--sync").stdout, /已从 v0\.6 更新至 v1\.0/);
  assert.equal(existsSync(lockPath), false);
});

test("interrupted sync does not auto-repair on --check, recovers on next --sync, and rolls back on replace failure", (t) => {
  const { source, share, shareEnv } = fixture(t);
  writeOfficialV06(source);
  const skillsDir = dirname(source);
  const txBackup = join(skillsDir, ".maze.sync.backup");

  // 1. Replace failure rolls back the original v0.6 directory cleanly.
  assert.match(shareEnv(1, { MAZE_TEST_SYNC_FAULT: "fail-replace" }, "--sync").stderr, /模拟替换阶段写入失败/);
  assert.equal(existsSync(txBackup), false);
  assert.equal(existsSync(join(skillsDir, ".maze.sync.stage")), false);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "0\.6"/);

  // 2. Crash right after moving the old directory aside.
  shareEnv(99, { MAZE_TEST_SYNC_FAULT: "interrupt-after-move" }, "--sync");
  assert.equal(existsSync(source), false);
  assert.equal(existsSync(txBackup), true);

  // --check must stay strictly read-only and report the recoverable backup without repairing it.
  assert.match(share(2, "--check").stderr, /上次同步未完成，可恢复备份位于/);
  assert.equal(existsSync(source), false);
  assert.equal(existsSync(txBackup), true);

  // Next --sync recovers the interrupted backup and completes the upgrade.
  assert.match(share(0, "--sync").stdout, /已恢复上次中断的安装; 已从 v0\.6 更新至 v1\.0/);
  assert.equal(existsSync(txBackup), false);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "1\.0"/);
  share(0, "--check");
});

test("partial client link failure during sync preserves upgraded package and succeeds on rerun", (t) => {
  const { home, source, claude, share } = fixture(t);
  writeOfficialV06(source);
  const cursorSkill = join(home, ".cursor/skills/maze");
  mkdirSync(cursorSkill, { recursive: true });
  writeFileSync(join(cursorSkill, "SKILL.md"), "custom cursor skill");

  const first = share(1, "--sync");
  assert.match(first.stdout, /已从 v0\.6 更新至 v1\.0/);
  assert.match(first.stderr, /Cursor 已保留有冲突的条目/);
  assert.equal(realpathSync.native(claude), source);
  assert.equal(readFileSync(join(cursorSkill, "SKILL.md"), "utf8"), "custom cursor skill");

  rmSync(cursorSkill, { recursive: true, force: true });
  const rerun = share(0, "--sync");
  assert.match(rerun.stdout, /已是最新/);
  assert.equal(realpathSync.native(cursorSkill), source);
  share(0, "--check");
});

test("sync preserves user edits, added files and unknown directories unless --backup is given", (t) => {
  const { source, share } = fixture(t);
  const skillsDir = dirname(source);

  // 1. User modified an official file in v0.6.
  writeOfficialV06(source);
  writeFileSync(join(source, "assets/correction.md"), "# my custom template\n");
  assert.match(share(1, "--sync").stderr, /已保留含用户改动的目录[\s\S]*修改: assets\/correction\.md/);
  assert.equal(readFileSync(join(source, "assets/correction.md"), "utf8"), "# my custom template\n");

  // 2. User added a custom file and empty folder to an otherwise clean v0.6 directory.
  writeOfficialV06(source);
  writeFileSync(join(source, "local-notes.md"), "keep me\n");
  mkdirSync(join(source, "my-empty-folder"));
  const addedErr = share(1, "--sync").stderr;
  assert.match(addedErr, /新增: .*local-notes\.md/);
  assert.match(addedErr, /my-empty-folder\//);
  assert.equal(readFileSync(join(source, "local-notes.md"), "utf8"), "keep me\n");

  // Explicit --sync --backup preserves all user additions in a recoverable backup and installs v1.0.
  const backedUp = share(0, "--sync", "--backup");
  assert.match(backedUp.stdout, /原目录已备份至/);
  const backups = readdirSync(skillsDir).filter((name) => name.startsWith("maze.backup-"));
  assert.equal(backups.length, 1);
  const saved = join(skillsDir, backups[0]!);
  assert.equal(readFileSync(join(saved, "local-notes.md"), "utf8"), "keep me\n");
  assert.ok(lstatSync(join(saved, "my-empty-folder")).isDirectory());
  assert.equal(existsSync(join(source, "local-notes.md")), false);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "1\.0"/);

  // 3. Unknown origin directory (non-maze or unknown version) is never silently overwritten.
  rmSync(source, { recursive: true, force: true });
  mkdirSync(source);
  writeFileSync(join(source, "README.txt"), "mystery skill\n");
  assert.match(share(1, "--sync").stderr, /拒绝覆盖来源不明的目录/);
  assert.equal(readFileSync(join(source, "README.txt"), "utf8"), "mystery skill\n");

  const unknownBackedUp = share(0, "--sync", "--backup");
  assert.match(unknownBackedUp.stdout, /原目录已备份至/);
  const allBackups = readdirSync(skillsDir).filter((name) => name.startsWith("maze.backup-")).sort();
  assert.equal(allBackups.length, 2);
  assert.equal(
    allBackups.some((b) => existsSync(join(skillsDir, b, "README.txt"))),
    true,
  );
});

test("sync recognizes same-source symlinks and protects foreign/dangling symlinks and plain files even with --backup", (t) => {
  const { temp, source, claude, share } = fixture(t);
  rmSync(source, { recursive: true, force: true });
  symlinkSync(join(root, "skills/maze"), source, "dir");
  assert.match(share(0, "--sync").stdout, /同源符号链接已同步/);
  assert.ok(lstatSync(source).isSymbolicLink());
  assert.equal(realpathSync.native(claude), realpathSync.native(join(root, "skills/maze")));

  // Foreign symlink
  const foreign = join(temp, "foreign-skill");
  cpSync(join(root, "skills/maze"), foreign, { recursive: true });
  unlinkSync(source);
  symlinkSync(foreign, source, "dir");
  for (const args of [["--sync"], ["--sync", "--backup"]]) {
    assert.match(share(1, ...args).stderr, /已保留符号链接/);
    assert.equal(readlinkSync(source), foreign);
  }

  // Dangling symlink
  unlinkSync(source);
  symlinkSync(join(temp, "does-not-exist"), source);
  for (const args of [["--sync"], ["--sync", "--backup"]]) {
    assert.match(share(1, ...args).stderr, /已保留符号链接/);
    assert.equal(lstatSync(source).isSymbolicLink(), true);
  }

  // Plain file
  unlinkSync(source);
  writeFileSync(source, "plain file");
  for (const args of [["--sync"], ["--sync", "--backup"]]) {
    assert.match(share(1, ...args).stderr, /已保留非目录条目/);
    assert.equal(readFileSync(source, "utf8"), "plain file");
  }
});

test("diagnostics separately report missing resources, outdated version and same-version content drift without mutating files", (t) => {
  const { source, share } = fixture(t);
  share(0);

  // 1. Outdated version
  writeOfficialV06(source);
  assert.match(share(0, "--check").stdout, /版本落后: 当前 v0\.6, 仓库 v1\.0/);
  assert.match(readFileSync(join(source, "SKILL.md"), "utf8"), /version: "0\.6"/);

  // 2. Same-version content drift
  rmSync(source, { recursive: true, force: true });
  cpSync(join(root, "skills/maze"), source, { recursive: true });
  writeFileSync(join(source, "extra.md"), "local note\n");
  assert.match(share(0, "--check").stdout, /v1\.0, 同版本内容差异/);
  assert.equal(readFileSync(join(source, "extra.md"), "utf8"), "local note\n");

  // 3. Missing required resource
  unlinkSync(join(source, "scripts/snapshot.mjs"));
  assert.match(share(2, "--check").stderr, /资源缺失 \(scripts\/snapshot\.mjs\)/);
  assert.equal(existsSync(join(source, "scripts/snapshot.mjs")), false);

  // 4. Symlinks inside the package (even pointing to a valid external file) and leftover .py tools are rejected.
  const externalSnap = join(dirname(source), "external-snapshot.mjs");
  cpSync(join(root, "skills/maze/scripts/snapshot.mjs"), externalSnap);
  symlinkSync(externalSnap, join(source, "scripts/snapshot.mjs"));
  assert.match(share(2, "--check").stderr, /非法链接或特殊文件 \(scripts\/snapshot\.mjs\)/);
  unlinkSync(join(source, "scripts/snapshot.mjs"));
  cpSync(externalSnap, join(source, "scripts/snapshot.mjs"));
  unlinkSync(externalSnap);

  writeFileSync(join(source, "scripts/snapshot.py"), "# leftover from manual v0.4 copy\n");
  assert.match(share(2, "--check").stderr, /残留旧版 Python 文件 \(scripts\/snapshot\.py\)/);
});

test("every tagged historical release (v0.2 through v0.7) upgrades cleanly via --sync and user-modified interrupted backup restores safely", (t) => {
  const { source, share, shareEnv } = fixture(t);
  for (const required of requiredHistoryTags) ensureGitTag(required);
  const tags = execFileSync("git", ["tag", "-l", "v*"], { cwd: root, encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean);
  for (const required of requiredHistoryTags) assert.ok(tags.includes(required), required);
  for (const tag of tags) {
    writeOfficialRelease(tag, source);
    const synced = share(0, "--sync");
    assert.match(synced.stdout, /更新至|已是最新/);
    share(0, "--check");
  }

  // Interrupted `--sync --backup` on a user-modified directory restores user files intact if next `--sync` omits `--backup`.
  writeOfficialRelease("v0.7", source);
  writeFileSync(join(source, "user-note.md"), "precious user note\n");
  shareEnv(99, { MAZE_TEST_SYNC_FAULT: "interrupt-after-move" }, "--sync", "--backup");
  assert.equal(existsSync(source), false);
  const restored = share(1, "--sync");
  assert.match(restored.stderr, /已恢复上次中断的安装; 已保留含用户改动的目录/);
  assert.equal(readFileSync(join(source, "user-note.md"), "utf8"), "precious user note\n");

  // If .maze.sync.backup holds an unarchived user-modified directory alongside an installed v1.0 directory,
  // --check explicitly flags the unarchived user backup without deleting it, and --sync archives it to maze.backup-*.
  rmSync(source, { recursive: true, force: true });
  cpSync(join(root, "skills/maze"), source, { recursive: true });
  const txBackup = join(dirname(source), ".maze.sync.backup");
  writeOfficialRelease("v0.7", txBackup);
  writeFileSync(join(txBackup, "unarchived-note.md"), "keep safe\n");
  const checkNote = share(0, "--check").stdout;
  assert.match(checkNote, /存在未归档的用户备份/);
  assert.equal(readFileSync(join(txBackup, "unarchived-note.md"), "utf8"), "keep safe\n");
  const archived = share(0, "--sync").stdout;
  assert.match(archived, /已将上次未归档的备份移至/);
  const savedDirs = readdirSync(dirname(source)).filter((n) => n.startsWith("maze.backup-"));
  assert.equal(savedDirs.length, 1);
  assert.equal(readFileSync(join(dirname(source), savedDirs[0]!, "unarchived-note.md"), "utf8"), "keep safe\n");
});
