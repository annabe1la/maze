import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { main } from "../src/snapshot.ts";

const cli = join(import.meta.dirname, "../skills/maze/scripts/snapshot.mjs");
const sample = "测试 sample";

interface Snapshot {
  digest: string;
  files: Record<string, { sha256: string; exec_mask: string; executable: boolean }>;
  status: "recorded" | "match" | "changed";
}

function fixture(t: TestContext) {
  const root = fs.mkdtempSync(join(tmpdir(), "maze-snapshot-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (name: string) => join(root, name);
  fs.writeFileSync(at("main.ts"), "console.log(1)\n");
  fs.writeFileSync(at(sample), "one");

  function run(code: number, ...args: string[]): string {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: root, encoding: "utf8", timeout: 10_000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, code, result.stderr || JSON.stringify(args));
    if (code === 2) {
      assert.ok(result.stderr);
      assert.equal(result.stdout, "");
    }
    return result.stdout;
  }

  function invoke(code: 0 | 1, ...args: string[]): Snapshot {
    return JSON.parse(run(code, ...args));
  }

  return { root, at, run, invoke };
}

test("the same inputs match regardless of order without writing to the project", (t) => {
  const { invoke, at, root } = fixture(t);
  const record = invoke(0, "main.ts", sample);
  assert.equal(record.status, "recorded");
  const expected = createHash("sha256").update(fs.readFileSync(at("main.ts"))).digest("hex");
  assert.equal(record.files["main.ts"]?.sha256, expected);
  const check = invoke(0, "--expect", record.digest.toUpperCase(), "--", sample, "./main.ts");
  assert.equal(check.status, "match");
  assert.equal(check.digest, record.digest);
  assert.deepEqual(fs.readdirSync(root).sort(), ["main.ts", sample]);
});

test("editing a file invalidates previous evidence", (t) => {
  const { invoke, at } = fixture(t);
  const { digest } = invoke(0, "main.ts");
  fs.writeFileSync(at("main.ts"), "console.log(2)\n");
  const result = invoke(1, "--expect", digest, "main.ts");
  assert.equal(result.status, "changed");
  assert.notEqual(result.digest, digest);
});

test("renaming a file changes the digest even when its contents are unchanged", (t) => {
  const { invoke, at } = fixture(t);
  const { digest } = invoke(0, "main.ts");
  fs.renameSync(at("main.ts"), at("moved.ts"));
  assert.equal(invoke(1, "--expect", digest, "moved.ts").status, "changed");
});

test("changing only the file's case rejects the stale spelling", (t) => {
  const { invoke, run, at } = fixture(t);
  const { digest } = invoke(0, "main.ts");
  fs.renameSync(at("main.ts"), at("Main.ts"));
  run(2, "--expect", digest, "main.ts");
  invoke(1, "--expect", digest, "Main.ts");
});

test("changing only the parent's case rejects the stale spelling", (t) => {
  const { invoke, run, at } = fixture(t);
  fs.mkdirSync(at("src"));
  fs.renameSync(at("main.ts"), at("src/main.ts"));
  const { digest } = invoke(0, "src/main.ts");
  fs.renameSync(at("src"), at("Src"));
  run(2, "--expect", digest, "src/main.ts");
  invoke(1, "--expect", digest, "Src/main.ts");
});

test("case variants must refer to distinct directory entries", (t) => {
  const { invoke, run, at } = fixture(t);
  run(2, "main.ts", "MAIN.ts");
  if (!fs.existsSync(at("MAIN.ts"))) {
    fs.writeFileSync(at("MAIN.ts"), "two");
    const both = invoke(0, "main.ts", "MAIN.ts");
    assert.deepEqual(Object.keys(both.files), ["MAIN.ts", "main.ts"]);
  }
});

test("hard links are distinct paths", (t) => {
  const { invoke, at } = fixture(t);
  fs.linkSync(at("main.ts"), at("alias.ts"));
  const { files } = invoke(0, "main.ts", "alias.ts");
  assert.deepEqual(Object.keys(files), ["alias.ts", "main.ts"]);
  assert.deepEqual(files["alias.ts"], files["main.ts"]);
});

test("Unicode normalization respects actual directory entries", (t) => {
  const { invoke, run, at } = fixture(t);
  const name = "café";
  const decomposed = name.normalize("NFD");
  fs.writeFileSync(at(name), "one");
  if (fs.existsSync(at(decomposed))) {
    assert.deepEqual(Object.keys(invoke(0, decomposed).files), [decomposed]);
    run(2, name, decomposed);
  } else {
    run(2, decomposed);
    fs.writeFileSync(at(decomposed), "two");
    assert.deepEqual(Object.keys(invoke(0, name, decomposed).files), [decomposed, name]);
  }
});

test("invalid UTF-8 argv cannot match a real U+FFFD filename", { skip: process.platform === "win32" }, (t) => {
  const { root, at } = fixture(t);
  fs.writeFileSync(at("x\ufffd"), "one");
  fs.chmodSync(at("x\ufffd"), 0o644);
  // v0.5 recorded this digest for x<U+FFFD>. Pass byte FF via sh before Node decodes argv.
  const digest = "bea40130b58d4d8ac403c6fc924a9e3a8b0d835970a433758c0e8505911b3697";
  const script = String.raw`
    bad=$(printf 'x\377')
    test ! -e "$bad" || exit 9
    exec "$1" "$2" --expect "$3" -- "$bad"
  `;
  const result = spawnSync("/bin/sh", ["-c", script, "sh", process.execPath, cli, digest], {
    cwd: root, encoding: "utf8", timeout: 10_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 2, result.stdout || result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /U\+FFFD/);
});

test("literal U+FFFD is refused in any component without blocking ordinary Unicode", (t) => {
  const { at, run, invoke } = fixture(t);
  fs.mkdirSync(at("a\ufffd"));
  fs.writeFileSync(at("a\ufffd/file"), "one");
  fs.writeFileSync(at("x\ufffd"), "one");
  run(2, "--", sample, "x\ufffd");
  run(2, "--", "a\ufffd/file");
  assert.equal(invoke(0, "--", sample).status, "recorded");
});

test("invalid arguments never emit evidence", (t) => {
  const { run, at } = fixture(t);
  fs.mkdirSync(at("folder"));
  for (const args of [
    [], [""], ["."], ["missing"], ["folder"], [at("main.ts")], ["folder/../main.ts"],
    ["main.ts", "./main.ts"], ["main.ts/"], ["main.ts/."], ["--unknown", "main.ts"],
    ["--expect"], ["--expect", "invalid", "main.ts"], ["--expect", "f".repeat(64) + "\n", "main.ts"],
  ]) run(2, ...args);
});

test("symlinked files and parent directories are rejected", (t) => {
  const { run, at } = fixture(t);
  fs.symlinkSync("main.ts", at("alias"), "file");
  fs.symlinkSync(".", at("dir"), "dir");
  run(2, "alias");
  run(2, "dir/main.ts");
});

test("v0.4 digest and ASCII output survive numeric, prototype and non-BMP names", (t) => {
  const { run, at } = fixture(t);
  const names = ["2", "10", "__proto__", "constructor", "toJSON", "\ue000", "😀", "测试", "--expect"];
  for (const file of names) {
    fs.writeFileSync(at(file), "one");
    fs.chmodSync(at(file), 0o644);
  }
  const text = run(0, "--", ...names);
  const result: Snapshot = JSON.parse(text);
  // Captured with v0.4 for these exact inputs, including the execution masks.
  assert.equal(result.digest, "6e671db552e306b4d10a18619f26d5e2f8a85200fe508c0dc847b68674ab2e8d");
  assert.deepEqual(Object.keys(result.files).sort(), names.sort());
  assert.deepEqual(Array.from(text.matchAll(/^    "(.+)": \{$/gm), match => match[1]), [
    "--expect", "10", "2", "__proto__", "constructor", "toJSON", "\\u6d4b\\u8bd5", "\\ue000", "\\ud83d\\ude00",
  ]);
});

test("binary data spanning multiple chunks and empty files hash exactly", (t) => {
  const { invoke, at } = fixture(t);
  const data = Buffer.alloc(2 * 1024 * 1024 + 7, 0xff);
  fs.writeFileSync(at("binary"), data);
  fs.writeFileSync(at("empty"), "");
  const { files } = invoke(0, "binary", "empty");
  assert.equal(files.binary?.sha256, createHash("sha256").update(data).digest("hex"));
  assert.equal(files.empty?.sha256, createHash("sha256").digest("hex"));
});

// Trigger mutations at a precise point in the read sequence without relying on a timer.
function rejectMutation(t: TestContext, trigger: string, mutate: () => void) {
  const { root, at, invoke } = fixture(t);
  fs.mkdirSync(at("src"));
  fs.writeFileSync(at("src/first"), "one");
  fs.writeFileSync(at("second"), "two");
  const paths = ["--", "src/first", "second"];
  const { digest } = invoke(0, ...paths);
  const original = fs.openSync;
  let mutated = false;
  t.mock.method(fs, "openSync", (...args: Parameters<typeof original>) => {
    if (args[0] === trigger) {
      mutate();
      mutated = true;
    }
    return original(...args);
  });
  const out: string[] = [];
  const err: string[] = [];
  const cwd = process.cwd();
  try {
    process.chdir(root);
    const code = main(["--expect", digest, ...paths], {
      log: (message) => out.push(message),
      error: (...messages) => err.push(messages.join(" ")),
    });
    assert.ok(mutated, err.join("\n"));
    assert.equal(code, 2);
    assert.deepEqual(out, []);
    assert.ok(err.length);
  } finally {
    process.chdir(cwd);
  }
}

test("reject an earlier file edited while opening the second", (t) => {
  rejectMutation(t, "second", () => fs.writeFileSync("src/first", "edited"));
});

test("reject an earlier file removed while opening the second", (t) => {
  rejectMutation(t, "second", () => fs.unlinkSync("src/first"));
});

test("reject an earlier parent renamed by case while opening the second", (t) => {
  rejectMutation(t, "second", () => fs.renameSync("src", "Src"));
});

test("reject a later file edited while opening the first", (t) => {
  rejectMutation(t, "src/first", () => fs.writeFileSync("second", "edited"));
});

test("unchanged files retain identical metadata", (t) => {
  const { invoke } = fixture(t);
  const baseline = invoke(0, "--", "main.ts", sample);
  const check = invoke(0, "--expect", baseline.digest, "--", "main.ts", sample);
  assert.equal(check.status, "match");
  assert.deepEqual(check.files, baseline.files);
});

test("execute bits are distinct", { skip: process.platform === "win32" }, (t) => {
  const { invoke, at } = fixture(t);
  fs.chmodSync(at("main.ts"), 0o755);
  const baseline = invoke(0, "main.ts", sample);
  for (const [mode, mask, owner] of [[0o655, "011", false], [0o745, "101", true], [0o754, "110", true]] as const) {
    fs.chmodSync(at("main.ts"), mode);
    const changed = invoke(1, "--expect", baseline.digest, "main.ts", sample);
    assert.notEqual(changed.digest, baseline.digest);
    const record = changed.files["main.ts"];
    assert.ok(record);
    assert.equal(record.sha256, baseline.files["main.ts"]?.sha256);
    assert.equal(record.exec_mask, mask);
    assert.equal(record.executable, owner);
  }
});

test("baseline snapshot file pinpoints modified, mode-changed, added and removed files and rejects tampered JSON", (t) => {
  const { at, run } = fixture(t);
  const snapDir = fs.mkdtempSync(join(tmpdir(), "maze-base-json-"));
  t.after(() => fs.rmSync(snapDir, { recursive: true, force: true }));
  const baseFile = join(snapDir, "baseline.json");

  const recorded = run(0, "--", "main.ts", sample);
  fs.writeFileSync(baseFile, recorded);

  // 1. Reuse file list directly from baseline without repeating positional paths.
  const matched = JSON.parse(run(0, "--baseline", baseFile)) as Snapshot & {
    changes: { added: string[]; mode_changed: string[]; modified: string[]; removed: string[] };
  };
  assert.equal(matched.status, "match");
  assert.deepEqual(matched.changes, { added: [], mode_changed: [], modified: [], removed: [] });

  // 2. Edit main.ts, chmod sample, delete sample in round 2, and pass an extra file explicitly.
  fs.writeFileSync(at("main.ts"), "console.log(99)\n");
  if (process.platform !== "win32") fs.chmodSync(at(sample), 0o755);
  fs.writeFileSync(at("extra.ts"), "export {};\n");
  const diff1 = JSON.parse(run(1, "--baseline", baseFile, "--", "main.ts", sample, "extra.ts")) as typeof matched;
  assert.equal(diff1.status, "changed");
  assert.deepEqual(diff1.changes.modified, ["main.ts"]);
  assert.deepEqual(diff1.changes.added, ["extra.ts"]);
  if (process.platform !== "win32") assert.deepEqual(diff1.changes.mode_changed, [sample]);

  // 3. Removing baseline-tracked files reports them under changes.removed and keeps a valid 64-hex digest even when all are removed.
  fs.unlinkSync(at(sample));
  const diff2 = JSON.parse(run(1, "--baseline", baseFile)) as typeof matched;
  assert.equal(diff2.status, "changed");
  assert.deepEqual(diff2.changes.removed, [sample]);
  assert.deepEqual(diff2.changes.modified, ["main.ts"]);

  fs.unlinkSync(at("main.ts"));
  const diffAllRemoved = JSON.parse(run(1, "--baseline", baseFile)) as typeof matched;
  assert.equal(diffAllRemoved.status, "changed");
  assert.match(diffAllRemoved.digest, /^[0-9a-f]{64}$/);
  assert.deepEqual(diffAllRemoved.changes.removed, ["main.ts", sample].sort());

  // Unreadable parent directory during --baseline must exit 2 instead of masquerading as removed.
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    fs.mkdirSync(at("locked"));
    fs.writeFileSync(at("locked/secret.ts"), "export const s = 1;\n");
    const lockedBase = join(snapDir, "locked.json");
    fs.writeFileSync(lockedBase, run(0, "--", "locked/secret.ts"));
    fs.chmodSync(at("locked"), 0o000);
    try {
      run(2, "--baseline", lockedBase);
    } finally {
      fs.chmodSync(at("locked"), 0o755);
    }
  }

  // 4. Tampered baseline JSON (modified sha256 without matching overall digest) or --baseline + --expect is rejected.
  const tampered = join(snapDir, "tampered.json");
  fs.writeFileSync(tampered, recorded.replace(/[0-9a-f]{64}/, "0".repeat(64)));
  // Replace a file hash instead so overall digest mismatches computed files digest.
  const obj = JSON.parse(recorded) as Snapshot;
  obj.files["main.ts"]!.sha256 = "0".repeat(64);
  fs.writeFileSync(tampered, JSON.stringify(obj));
  run(2, "--baseline", tampered);
  run(2, "--baseline", baseFile, "--expect", obj.digest, "--", "main.ts");
});

test("baseline handles parent-replaced-by-file, case rename and NFC/NFD-distinct filesystems cleanly", (t) => {
  const { root, at, run } = fixture(t);
  const snapDir = fs.mkdtempSync(join(tmpdir(), "maze-base-edge-"));
  t.after(() => fs.rmSync(snapDir, { recursive: true, force: true }));

  // 1. Parent directory replaced by a plain file reports child as removed (exit 1); replaced by symlink exits 2.
  fs.mkdirSync(at("tests"));
  fs.writeFileSync(at("tests/b.ts"), "export const b = 1;\n");
  const nestedBase = join(snapDir, "nested.json");
  fs.writeFileSync(nestedBase, run(0, "--", "tests/b.ts"));
  fs.rmSync(at("tests"), { recursive: true, force: true });
  fs.writeFileSync(at("tests"), "now a regular file\n");
  const replacedOut = JSON.parse(run(1, "--baseline", nestedBase)) as {
    status: string;
    changes: { removed: string[] };
  };
  assert.equal(replacedOut.status, "changed");
  assert.deepEqual(replacedOut.changes.removed, ["tests/b.ts"]);
  fs.unlinkSync(at("tests"));
  fs.symlinkSync("main.ts", at("tests"));
  run(2, "--baseline", nestedBase);
  fs.unlinkSync(at("tests"));

  // 2. Case-only rename: explicit old spelling exits 2, implicit --baseline reports old spelling in removed (exit 1),
  // and explicit new spelling with --baseline reports both removed and added (exit 1).
  fs.writeFileSync(at("hello.txt"), "case test\n");
  const caseBase = join(snapDir, "case.json");
  const caseRecorded = run(0, "--", "hello.txt");
  fs.writeFileSync(caseBase, caseRecorded);
  const caseDigest = (JSON.parse(caseRecorded) as Snapshot).digest;
  fs.renameSync(at("hello.txt"), at("Hello.txt"));
  run(2, "--expect", caseDigest, "--", "hello.txt");
  const implicitCase = JSON.parse(run(1, "--baseline", caseBase)) as {
    changes: { added: string[]; removed: string[] };
  };
  assert.deepEqual(implicitCase.changes.removed, ["hello.txt"]);
  assert.deepEqual(implicitCase.changes.added, []);
  const explicitCase = JSON.parse(run(1, "--baseline", caseBase, "--", "Hello.txt")) as {
    changes: { added: string[]; removed: string[] };
  };
  assert.deepEqual(explicitCase.changes.removed, ["hello.txt"]);
  assert.deepEqual(explicitCase.changes.added, ["Hello.txt"]);

  // 3. Cross-filesystem NFC/NFD verification:
  // First exercise the real host filesystem directly (ext4 distinguishes NFC/NFD; APFS folds them to one inode),
  // then run a disk-consistent readdir+lstat simulation so normalization-distinct behavior is always covered.
  const nfc = "café.txt".normalize("NFC");
  const nfd = nfc.normalize("NFD");
  fs.writeFileSync(at(nfc), "coffee\n");
  const nfcBase = join(snapDir, "nfc.json");
  fs.writeFileSync(nfcBase, run(0, "--", nfc));

  if (!fs.existsSync(at(nfd))) {
    fs.renameSync(at(nfc), at(nfd));
    const implicitReal = JSON.parse(run(1, "--baseline", nfcBase)) as {
      status: string;
      changes: { added: string[]; removed: string[] };
    };
    assert.equal(implicitReal.status, "changed");
    assert.deepEqual(implicitReal.changes.removed, [nfc]);
    assert.deepEqual(implicitReal.changes.added, []);

    const explicitReal = JSON.parse(run(1, "--baseline", nfcBase, "--", nfd)) as {
      status: string;
      changes: { added: string[]; removed: string[] };
    };
    assert.equal(explicitReal.status, "changed");
    assert.deepEqual(explicitReal.changes.removed, [nfc]);
    assert.deepEqual(explicitReal.changes.added, [nfd]);

    run(2, "--baseline", nfcBase, "--", nfc);
    fs.renameSync(at(nfd), at(nfc));
  } else {
    const foldedReal = JSON.parse(run(0, "--baseline", nfcBase)) as { status: string };
    assert.equal(foldedReal.status, "match");
  }

  const realRoot = fs.realpathSync(root);
  const nfcResolved = join(realRoot, nfc);
  const nfdResolved = join(realRoot, nfd);
  const origReaddir = fs.readdirSync;
  const origLstat = fs.lstatSync;
  const readdirMock = t.mock.method(fs, "readdirSync", ((p: fs.PathLike, opts?: unknown) => {
    const list = origReaddir(p as string, opts as never) as unknown as string[];
    return resolve(String(p)) === realRoot
      ? list.map((name) => (name.normalize("NFC") === nfc ? nfd : name))
      : list;
  }) as typeof fs.readdirSync);
  const lstatMock = t.mock.method(fs, "lstatSync", ((p: fs.PathLike, opts?: fs.StatSyncOptions) => {
    const target = resolve(String(p));
    if (target === nfcResolved) {
      if (opts?.throwIfNoEntry === false) return undefined;
      throw Object.assign(new Error(`ENOENT: no such file or directory, lstat '${String(p)}'`), { code: "ENOENT" });
    }
    if (target === nfdResolved) {
      return origLstat(nfcResolved, opts as never);
    }
    return origLstat(p, opts as never);
  }) as typeof fs.lstatSync);

  const out: string[] = [];
  const err: string[] = [];
  const cwd = process.cwd();
  try {
    process.chdir(realRoot);
    const code = main(["--baseline", nfcBase], {
      log: (m) => out.push(m),
      error: (...m) => err.push(m.join(" ")),
    });
    assert.equal(code, 1, err.join("\n"));
    const parsed = JSON.parse(out[0]!) as { changes: { added: string[]; removed: string[] } };
    assert.deepEqual(parsed.changes.removed, [nfc]);
    assert.deepEqual(parsed.changes.added, []);

    const explicitOut: string[] = [];
    const explicitErr: string[] = [];
    const explicitCode = main(["--baseline", nfcBase, "--", nfc], {
      log: (m) => explicitOut.push(m),
      error: (...m) => explicitErr.push(m.join(" ")),
    });
    assert.equal(explicitCode, 2);
    assert.deepEqual(explicitOut, []);
    assert.ok(explicitErr.length > 0);
  } finally {
    process.chdir(cwd);
    readdirMock.mock.restore();
    lstatMock.mock.restore();
  }
});

test("baseline distinguishes missing paths from post-readdir disappearance, permission errors and symlinks", (t) => {
  const { root, at, run } = fixture(t);
  const snapDir = fs.mkdtempSync(join(tmpdir(), "maze-base-errors-"));
  t.after(() => fs.rmSync(snapDir, { recursive: true, force: true }));

  const nfc = "café.txt".normalize("NFC");
  const nfd = nfc.normalize("NFD");
  fs.writeFileSync(at(nfc), "tracked\n");
  const baseFile = join(snapDir, "tracked.json");
  fs.writeFileSync(baseFile, run(0, "--", nfc));

  // 1. Tracked regular file replaced by a (even dangling) symlink must fail with exit code 2, never emit removed.
  fs.unlinkSync(at(nfc));
  fs.symlinkSync("nonexistent-target", at(nfc));
  run(2, "--baseline", baseFile);
  fs.unlinkSync(at(nfc));
  fs.writeFileSync(at(nfc), "tracked\n");

  const realRoot = fs.realpathSync(root);
  const cwd = process.cwd();
  function runMain(args: string[]): { code: number; out: string[]; err: string[] } {
    const out: string[] = [];
    const err: string[] = [];
    process.chdir(realRoot);
    try {
      const code = main(args, {
        log: (m) => out.push(m),
        error: (...m) => err.push(m.join(" ")),
      });
      return { code, out, err };
    } finally {
      process.chdir(cwd);
    }
  }

  // 2. File disappearing right after readdirSync lists it must fail with exit code 2 (no false removed snapshot).
  const origReaddir = fs.readdirSync;
  const origLstat = fs.lstatSync;
  let unlinked = false;
  const vanishMock = t.mock.method(fs, "readdirSync", ((p: fs.PathLike, opts?: unknown) => {
    const list = origReaddir(p as string, opts as never) as unknown as string[];
    if (!unlinked && resolve(String(p)) === realRoot) {
      unlinked = true;
      fs.unlinkSync(at(nfc));
    }
    return list;
  }) as typeof fs.readdirSync);
  const vanished = runMain(["--baseline", baseFile]);
  vanishMock.mock.restore();
  assert.ok(unlinked);
  assert.equal(vanished.code, 2);
  assert.deepEqual(vanished.out, []);
  assert.ok(vanished.err.length > 0);

  // Also cover disappearance of the Unicode alias entry between lstat(requested) and lstat(alias).
  fs.writeFileSync(at(nfc), "tracked\n");
  const nfcResolved = join(realRoot, nfc);
  const nfdResolved = join(realRoot, nfd);
  const aliasReaddirMock = t.mock.method(fs, "readdirSync", ((p: fs.PathLike, opts?: unknown) => {
    const list = origReaddir(p as string, opts as never) as unknown as string[];
    return resolve(String(p)) === realRoot
      ? list.map((name) => (name.normalize("NFC") === nfc ? nfd : name))
      : list;
  }) as typeof fs.readdirSync);
  const aliasVanishLstatMock = t.mock.method(fs, "lstatSync", ((p: fs.PathLike, opts?: fs.StatSyncOptions) => {
    if (resolve(String(p)) === nfdResolved) {
      throw Object.assign(new Error(`ENOENT: vanished after readdir '${String(p)}'`), { code: "ENOENT" });
    }
    return origLstat(p, opts as never);
  }) as typeof fs.lstatSync);
  const aliasVanished = runMain(["--baseline", baseFile]);
  aliasVanishLstatMock.mock.restore();

  // 3. Permission errors (EACCES) in lstatSync(..., { throwIfNoEntry: false }) or readdirSync must exit 2, never masquerade as removed.
  const eaccesLstatMock = t.mock.method(fs, "lstatSync", ((p: fs.PathLike, opts?: fs.StatSyncOptions) => {
    if (resolve(String(p)) === nfcResolved) {
      throw Object.assign(new Error(`EACCES: permission denied, lstat '${String(p)}'`), { code: "EACCES" });
    }
    return origLstat(p, opts as never);
  }) as typeof fs.lstatSync);
  const permDeniedLstat = runMain(["--baseline", baseFile]);
  eaccesLstatMock.mock.restore();
  aliasReaddirMock.mock.restore();

  assert.equal(aliasVanished.code, 2);
  assert.deepEqual(aliasVanished.out, []);
  assert.equal(permDeniedLstat.code, 2);
  assert.deepEqual(permDeniedLstat.out, []);

  const eaccesReaddirMock = t.mock.method(fs, "readdirSync", (() => {
    throw Object.assign(new Error("EACCES: permission denied, scandir '.'"), { code: "EACCES" });
  }) as typeof fs.readdirSync);
  const permDeniedReaddir = runMain(["--baseline", baseFile]);
  eaccesReaddirMock.mock.restore();
  assert.equal(permDeniedReaddir.code, 2);
  assert.deepEqual(permDeniedReaddir.out, []);
});
