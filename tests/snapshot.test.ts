import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
