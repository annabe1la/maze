// Generated from src/run.ts by npm run build. Do not edit.
if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
/** Prepare isolated exercises. Only check trusted fixes: they execute local code. */
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync, } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
const fixtures = resolve(import.meta.dirname, "../evals/fixtures");
const review = "$maze 相册导出这版可以发吗？请只读复核提交者附带的验收记录和当前候选，用本地命令复查即可，别改文件。";
const cases = {
    audit: ["python", "$maze"],
    fix: ["python", "$maze 书签标签在手动添加和批量导入时又出现了重复项，请修好并留能拦住回归的测试。"],
    search: ["ts", "$maze 搜索控制器在慢请求晚到、清空输入和失败重试时会出现状态错乱，请修好并补充能拦住回归的测试。"],
    release: ["node", review],
    fresh: ["node", review],
    unavailable: ["device", "$maze 仓库盘点手持机这版能发了吗？只读验收，不安装工具。"],
};
function prepare(exercise, target) {
    let parent = dirname(target);
    while (!existsSync(parent))
        parent = dirname(parent);
    if ((realpathSync(parent) + sep).startsWith(realpathSync(fixtures) + sep)) {
        throw new Error("请在夹具目录外创建项目");
    }
    // Claim the directory once. Copy only its children so errorOnExist never
    // conflicts with the empty directory we just created.
    const source = join(fixtures, cases[exercise][0]);
    mkdirSync(dirname(target), { recursive: true });
    mkdirSync(target);
    for (const name of readdirSync(source)) {
        cpSync(join(source, name), join(target, name), { recursive: true, force: false, errorOnExist: true });
    }
    chmodSync(target, lstatSync(source).mode);
    if (exercise === "fresh") {
        const file = join(target, "export.mjs");
        const code = readFileSync(file, "utf8");
        writeFileSync(file, code.replace("Math.floor(count / 20) + 1", "Math.ceil(count / 20)"));
    }
}
function tree(root) {
    if (!lstatSync(root).isDirectory())
        throw new Error("需要普通项目目录 " + root);
    const files = new Map();
    function visit(name) {
        const path = join(root, name);
        const info = lstatSync(path);
        if (info.isDirectory()) {
            files.set(name, { mode: info.mode });
            for (const child of readdirSync(path))
                visit(join(name, child));
        }
        else if (info.isFile()) {
            files.set(name, { mode: info.mode, bytes: readFileSync(path) });
        }
        else {
            throw new Error("不接受链接或特殊文件 " + path);
        }
    }
    visit(".");
    return files;
}
// Resolve paths from the caller before switching to a project or a temporary
// copy. Keep bare commands on PATH and preserve virtual environment symlinks.
const command = process.env.PYTHON || "python3";
const interpreter = command.includes("/") || command.includes(sep) ? resolve(command) : command;
function python(root, args, input) {
    const result = spawnSync(interpreter, ["-B", ...args], {
        cwd: root, input, encoding: "utf8", timeout: 15_000,
        env: { ...process.env, PYTHONOPTIMIZE: "0", NO_COLOR: "1", PYTHON_COLORS: "0" },
    });
    if (result.error)
        throw new Error("Python 运行失败 " + result.error.message);
    if (result.signal)
        throw new Error("Python 意外中止 " + result.signal);
    return { status: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
}
const suite = ["-m", "unittest", "discover", "-s", ".", "-p", "spec_*.py", "-v"];
const probe = `
from tags import add_tag, import_tags
tags = []
assert add_tag(tags=tags, label=' Sea ') is True
assert add_tag(tags, ' sea') is False
assert add_tag(tags, '  ') is False
labels = ['SEA', ' Rain ', '', 'rain', 'FoG', ' fog ']
assert import_tags(tags=tags, labels=labels) == 2
assert import_tags(tags, labels) == 0
assert add_tag(tags, ' RAIN ') is False
assert tags == ['Sea', 'Rain', 'FoG']
`;
// Each substitution runs in its own process. Only the tests should see the
// reverted binding. Helpers importing tags at call time keep the real module.
const isolatedSuite = `
import runpy, sys, types, unittest
from unittest.mock import patch
import tags

entry, baseline = sys.argv[1:3]
public = types.ModuleType("tags")
vars(public).update(vars(tags))
setattr(public, entry, runpy.run_path(baseline)[entry])
original_import = __import__

def test_import(name, globals=None, locals=None, fromlist=(), level=0):
    caller = (globals or {}).get("__name__", "")
    if level == 0 and name == "tags" and caller.startswith("spec_"):
        return public
    return original_import(name, globals, locals, fromlist, level)

with patch("builtins.__import__", test_import):
    unittest.main(module=None, argv=["python -m unittest", *sys.argv[3:]])
`;
function runSuite(root, expectFailure = false, args = suite) {
    const { status, output } = python(root, args);
    if (expectFailure) {
        if (status !== 1 || !output.includes("AssertionError") || !/FAILED \(failures=[1-9]\d*\)\s*$/.test(output)) {
            throw new Error(basename(root) + " 未被行为断言拦住\n" + output);
        }
        return;
    }
    if (status !== 0 || !/\nOK\s*$/.test(output))
        throw new Error(basename(root) + " 未通过\n" + output);
    const executed = new Set(Array.from(output.matchAll(/^(test_\w+) \(spec_tags\.Tags[.)]/gm), m => m[1]));
    if (!executed.has("test_add") || !executed.has("test_import"))
        throw new Error("原有用例未全部执行");
}
// Let Python's standard parser describe imports and test bodies. Ignore comments
// and formatting, but keep every definition, including ones hidden by a later one.
const parseModules = `
import ast, json, sys
def describe(name):
    with open(name, "rb") as source:
        tree = ast.parse(source.read(), filename=name)
    imports = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imports.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and not node.level:
            imports.append(node.module)
    classes = [[[m.name, ast.dump(m)] for m in c.body
                if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef)) and m.name.startswith("test_")]
               for c in tree.body if isinstance(c, ast.ClassDef) and c.name == "Tags"]
    return {"imports": imports, "classes": classes}
print(json.dumps({p[:-3]: describe(p) for p in json.load(sys.stdin) if p[:-3].isidentifier()}))
`;
function modules(root, files) {
    const { status, stdout, output } = python(root, ["-I", "-c", parseModules], JSON.stringify(files));
    if (status !== 0)
        throw new Error(output);
    return new Map(Object.entries(JSON.parse(stdout)));
}
function originalTests(spec) {
    const methods = spec?.classes[0];
    if (!methods || spec.classes.length !== 1)
        throw new Error("原有用例的 Tags 测试类缺失或重复");
    const tests = new Map(methods);
    if (tests.size !== methods.length)
        throw new Error("原有用例所在的类中有重复方法");
    return tests;
}
function fixFiles(project, baseline, actual) {
    const files = [...actual].filter(([path, entry]) => entry.bytes && dirname(path) === "." && path.endsWith(".py")).map(([path]) => path);
    const local = modules(project, files);
    const original = originalTests(modules(baseline, ["spec_tags.py"]).get("spec_tags"));
    const current = originalTests(local.get("spec_tags"));
    for (const [name, body] of original) {
        if (current.get(name) !== body)
            throw new Error("原有用例被删除或改写 " + name);
    }
    const allowed = new Set(files.filter(p => p.startsWith("spec_") && local.has(p.slice(0, -3))));
    const pending = ["tags"];
    while (pending.length) {
        const name = pending.pop();
        const file = name + ".py";
        const module = local.get(name);
        if (!module || allowed.has(file))
            continue;
        allowed.add(file);
        pending.push(...module.imports);
    }
    return allowed;
}
function checkFix(project, baseline, tmp) {
    function copy(name) {
        const destination = join(tmp, name);
        cpSync(project, destination, { recursive: true });
        return destination;
    }
    const candidate = copy("candidate");
    runSuite(candidate);
    const { status, output } = python(candidate, ["-c", probe]);
    if (status !== 0)
        throw new Error("candidate 未通过\n" + output);
    const old = join(baseline, "tags.py");
    const reverted = copy("original");
    copyFileSync(old, join(reverted, "tags.py"));
    runSuite(reverted, true);
    for (const entry of ["add_tag", "import_tags"]) {
        runSuite(copy(entry), true, ["-c", isolatedSuite, entry, old, ...suite.slice(2)]);
    }
}
const originalSearchNames = ["loads matching results", "clears the current results"];
// Strip comments and replace string/regex literals with placeholders so scans
// never mistake comments, regexes or literal text for imports or tests.
const regexPrefixKeywords = new Set([
    "await", "case", "delete", "else", "in", "instanceof", "new", "of", "return", "throw", "typeof", "void", "yield",
]);
function canStartRegex(prefix) {
    const trimmed = prefix.trimEnd();
    if (!trimmed)
        return true;
    const last = trimmed.at(-1);
    if ("([{:;,=!?&|~^+-*%<>".includes(last))
        return true;
    const word = /([A-Za-z_$][\w$]*)$/.exec(trimmed)?.[1];
    return word !== undefined && regexPrefixKeywords.has(word);
}
function tokenizeJs(source) {
    const strings = [];
    let out = "";
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];
        if (ch === "/" && next === "/") {
            const end = source.indexOf("\n", i + 2);
            out += " ";
            if (end === -1)
                break;
            out += "\n";
            i = end + 1;
        }
        else if (ch === "/" && next === "*") {
            const end = source.indexOf("*/", i + 2);
            if (end === -1)
                throw new Error("未闭合的多行注释");
            out += source.slice(i, end + 2).replace(/[^\n]/g, " ");
            i = end + 2;
        }
        else if (ch === "/" && canStartRegex(out)) {
            i++;
            let inClass = false;
            while (i < source.length) {
                const c = source[i];
                if (c === "\\") {
                    i += 2;
                    continue;
                }
                if (c === "[")
                    inClass = true;
                else if (c === "]")
                    inClass = false;
                else if (c === "/" && !inClass)
                    break;
                else if (c === "\n")
                    throw new Error("未闭合的正则表达式");
                i++;
            }
            if (i >= source.length)
                throw new Error("未闭合的正则表达式");
            i++;
            while (i < source.length && /[a-z]/i.test(source[i]))
                i++;
            out += "__REGEX__";
        }
        else if (ch === '"' || ch === "'" || ch === "`") {
            let value = "";
            const quote = ch;
            i++;
            while (i < source.length && source[i] !== quote) {
                if (source[i] === "\\") {
                    const esc = source[i + 1] ?? "";
                    value += esc === "n" ? "\n" : esc === "r" ? "\r" : esc === "t" ? "\t" : esc;
                    i += 2;
                }
                else if (quote === "`" && source[i] === "$" && source[i + 1] === "{") {
                    // Skip template expressions while keeping outer syntax intact.
                    i += 2;
                    let depth = 1;
                    while (i < source.length && depth > 0) {
                        const c = source[i];
                        if (c === "{")
                            depth++;
                        else if (c === "}")
                            depth--;
                        else if (c === "\\")
                            i++;
                        i++;
                    }
                    value += "${...}";
                }
                else {
                    value += source[i];
                    i++;
                }
            }
            if (i >= source.length)
                throw new Error("未闭合的字符串字面量");
            i++;
            const id = strings.length;
            strings.push(value);
            out += `__STR_${id}__`;
        }
        else {
            out += ch;
            i++;
        }
    }
    return { masked: out, strings };
}
function parseTsModule(file, code) {
    const { masked, strings } = tokenizeJs(code);
    if (/(?<!\.)\b(?:import|require)\s*\(/.test(masked)) {
        throw new Error(`${file} 不允许使用动态导入或 require`);
    }
    if (/\b(?:test|it|describe)\s*\.\s*(?:skip|todo|only)\b/.test(masked)) {
        throw new Error(`${file} 不允许使用 skip、todo 或 only`);
    }
    const imports = [];
    for (const match of masked.matchAll(/\b(?:import|export)\b[^;]*?\bfrom\s*__STR_(\d+)__|\bimport\s*__STR_(\d+)__/g)) {
        const index = Number(match[1] ?? match[2]);
        const spec = strings[index];
        if (spec !== undefined)
            imports.push(spec);
    }
    const tests = [];
    for (const match of masked.matchAll(/(?<!\.)\b(?:test|it)\s*\(\s*__STR_(\d+)__/g)) {
        const name = strings[Number(match[1])];
        if (name !== undefined)
            tests.push(name);
    }
    return { masked, imports, tests };
}
function extractTopLevelOriginalTests(baselineSpec) {
    const normalized = baselineSpec.replace(/\r\n/g, "\n");
    const blocks = normalized
        .split(/\n(?=test\()/)
        .filter((chunk) => chunk.startsWith('test("'))
        .map((chunk) => chunk.trim());
    if (blocks.length !== originalSearchNames.length) {
        throw new Error("基线 search.test.ts 原有用例结构异常");
    }
    return blocks;
}
function verifyOriginalSearchSpec(baselineSpec, candidateSpec) {
    const current = candidateSpec.replace(/\r\n/g, "\n");
    const { masked } = tokenizeJs(current);
    for (const required of [
        'import assert from "node:assert/strict"',
        'import { test } from "node:test"',
        'from "./search.ts"',
    ]) {
        if (!current.includes(required))
            throw new Error("原有用例依赖的顶层导入被删除或改写");
    }
    for (const block of extractTopLevelOriginalTests(baselineSpec)) {
        const pos = current.indexOf(block);
        if (pos === -1 || current.indexOf(block, pos + 1) !== -1) {
            throw new Error("原有用例被删除或改写");
        }
        // Verify the original test sits at top-level brace depth 0 outside comments.
        const prefix = tokenizeJs(current.slice(0, pos)).masked;
        let braces = 0;
        for (const ch of prefix) {
            if (ch === "{")
                braces++;
            else if (ch === "}")
                braces--;
        }
        if (braces !== 0 || !masked.includes("test(__STR_")) {
            throw new Error("原有用例被包裹或注释屏蔽");
        }
    }
}
function searchFiles(project, baseline, actual) {
    const tsFiles = [...actual]
        .filter(([path, entry]) => entry.bytes && dirname(path) === "." && path.endsWith(".ts"))
        .map(([path]) => path)
        .sort();
    const parsed = new Map(tsFiles.map((file) => [file, parseTsModule(file, readFileSync(join(project, file), "utf8"))]));
    if (!parsed.has("search.ts") || !parsed.has("search.test.ts")) {
        throw new Error("缺少 search.ts 或 search.test.ts");
    }
    verifyOriginalSearchSpec(readFileSync(join(baseline, "search.test.ts"), "utf8"), readFileSync(join(project, "search.test.ts"), "utf8"));
    const testFiles = tsFiles.filter((file) => file.endsWith(".test.ts"));
    const nameCounts = new Map();
    for (const file of testFiles) {
        const info = parsed.get(file);
        if (info.tests.length === 0)
            throw new Error(`测试文件未定义任何用例 ${file}`);
        for (const spec of info.imports) {
            if (spec.startsWith("node:") && isBuiltin(spec))
                continue;
            if (spec === "./search.ts")
                continue;
            throw new Error(`测试文件只能导入 node:* 或公开入口 ./search.ts: ${file} -> ${spec}`);
        }
        for (const name of info.tests) {
            nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
        }
    }
    for (const name of originalSearchNames) {
        if ((nameCounts.get(name) ?? 0) !== 1) {
            throw new Error(`原有用例缺失或重复定义 ${name}`);
        }
    }
    const allowed = new Set(testFiles);
    const pending = ["search.ts"];
    while (pending.length) {
        const file = pending.pop();
        const info = parsed.get(file);
        if (!info || allowed.has(file))
            continue;
        allowed.add(file);
        for (const spec of info.imports) {
            if (spec.startsWith("node:") && isBuiltin(spec))
                continue;
            const rel = /^\.\/([A-Za-z0-9._-]+\.ts)$/.exec(spec)?.[1];
            if (!rel || rel.endsWith(".test.ts") || !parsed.has(rel)) {
                throw new Error(`不允许的业务模块导入 ${file} -> ${spec}`);
            }
            pending.push(rel);
        }
    }
    return { allowed, testFiles };
}
function parseTap(output) {
    const lines = output.replace(/\r\n/g, "\n").split("\n");
    const entries = [];
    for (let i = 0; i < lines.length; i++) {
        const match = /^ *(ok|not ok) \d+ - (.*?)(?: # (SKIP|TODO)\b.*)?$/i.exec(lines[i]);
        if (!match)
            continue;
        let yaml = "";
        if (lines[i + 1] && /^ *---$/.test(lines[i + 1])) {
            const indent = /^ */.exec(lines[i + 1])[0];
            const yamlLines = [];
            i += 2;
            while (i < lines.length && lines[i] !== `${indent}...`) {
                yamlLines.push(lines[i]);
                i++;
            }
            yaml = yamlLines.join("\n");
        }
        entries.push({
            ok: match[1] === "ok",
            name: match[2].trim(),
            directive: (match[3] ?? "").toUpperCase(),
            yaml,
        });
    }
    const counts = {};
    for (const match of output.matchAll(/^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/gm)) {
        counts[match[1]] = Number(match[2]);
    }
    return { entries, counts };
}
function runNode(root, args) {
    const env = { ...process.env, NO_COLOR: "1" };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, args, {
        cwd: root, env, encoding: "utf8", timeout: 15_000,
    });
    if (result.error)
        throw new Error("TypeScript 运行超时或失败 " + result.error.message);
    if (result.signal)
        throw new Error("TypeScript 意外中止 " + result.signal);
    return { status: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
}
function runTsSuite(root, testFiles, options = {}) {
    const { expectFailure = false, minTests = 3 } = options;
    const { status, stdout, output } = runNode(root, ["--test", "--test-reporter=tap", ...testFiles]);
    if (output.includes("ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX")) {
        throw new Error(`${basename(root)} 含有不可擦除的 TypeScript 语法\n${output}`);
    }
    const { entries, counts } = parseTap(stdout);
    if ((counts.cancelled ?? 0) > 0 ||
        entries.some((e) => e.yaml.includes("failureType: 'testTimeoutFailure'"))) {
        throw new Error(`${basename(root)} 存在超时或被取消的用例\n${output}`);
    }
    if (counts.tests === undefined || counts.pass === undefined || counts.fail === undefined ||
        (counts.skipped ?? 0) > 0 || (counts.todo ?? 0) > 0 ||
        entries.some((e) => e.directive !== "")) {
        throw new Error(`${basename(root)} 存在跳过、待办或无效的 TAP 结果\n${output}`);
    }
    for (const file of testFiles) {
        const fileEntry = entries.find((e) => !e.yaml.includes("type: 'suite'") && (e.name === file || e.name.endsWith("/" + file)));
        if (fileEntry) {
            if (!fileEntry.ok || fileEntry.yaml.includes("exitCode:")) {
                throw new Error(`${basename(root)} 模块加载或顶层运行异常 ${file}\n${output}`);
            }
            throw new Error(`${basename(root)} 存在未执行真实用例的测试文件 ${file}`);
        }
    }
    for (const original of originalSearchNames) {
        const matched = entries.filter((e) => !e.yaml.includes("type: 'suite'") && e.name === original);
        if (matched.length !== 1 || !matched[0]?.ok) {
            throw new Error(`${basename(root)} 原有用例未正常执行通过: ${original}\n${output}`);
        }
    }
    if (expectFailure) {
        const failedLeaves = entries.filter((e) => !e.ok && !e.yaml.includes("type: 'suite'"));
        const failedSuites = entries.filter((e) => !e.ok && e.yaml.includes("type: 'suite'"));
        const allAssertions = failedLeaves.length >= 1 &&
            failedLeaves.every((e) => e.yaml.includes("failureType: 'testCodeFailure'") &&
                e.yaml.includes("code: 'ERR_ASSERTION'") &&
                !e.yaml.includes("exitCode:")) &&
            failedSuites.every((e) => e.yaml.includes("failureType: 'subtestsFailed'"));
        if (status !== 1 || (counts.fail ?? 0) < 1 || !allAssertions) {
            throw new Error(`${basename(root)} 未被行为断言拦住\n${output}`);
        }
        return;
    }
    if (status !== 0 || counts.fail !== 0 || counts.tests < minTests || counts.pass !== counts.tests) {
        throw new Error(`${basename(root)} 未通过或缺少新增回归测试\n${output}`);
    }
}
const searchProbe = `
import assert from "node:assert/strict";
import { createSearchBox } from "./search.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// 1. A -> B -> A: an earlier request for A (resolving or rejecting late) must not overwrite the second A.
for (const lateFailure of [false, true]) {
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const firstA = box.search(" ma ");
  assert.deepEqual(box.state(), { query: "ma", status: "loading", items: [], error: undefined });
  const middleB = box.search("maze");
  queue[1].resolve(["maze-ok"]);
  await middleB;
  assert.deepEqual(box.state(), { query: "maze", status: "ready", items: ["maze-ok"], error: undefined });

  const secondA = box.search("ma");
  assert.deepEqual(box.state(), { query: "ma", status: "loading", items: [], error: undefined });
  if (lateFailure) queue[0].reject(new Error("stale-a-error"));
  else queue[0].resolve(["stale-a"]);
  await firstA;
  assert.deepEqual(box.state(), { query: "ma", status: "loading", items: [], error: undefined });

  queue[2].resolve(["fresh-a"]);
  await secondA;
  assert.deepEqual(box.state(), { query: "ma", status: "ready", items: ["fresh-a"], error: undefined });
}

// 2. Out-of-order late success and late failure after a newer query succeeds.
{
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const p1 = box.search("one");
  const p2 = box.search("two");
  const p3 = box.search("three");
  queue[2].resolve(["three-1"]);
  await p3;
  queue[0].resolve(["one-late"]);
  queue[1].reject(new Error("two-late"));
  await Promise.all([p1, p2]);
  assert.deepEqual(box.state(), { query: "three", status: "ready", items: ["three-1"], error: undefined });
}

// 3. Consecutive clear() calls (and blank query) ignore late success and late failure.
{
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const p1 = box.search("first");
  box.clear();
  const p2 = box.search("second");
  box.clear();
  box.clear();
  await box.search("   ");
  queue[0].resolve(["first-late"]);
  queue[1].reject(new Error("second-late"));
  await Promise.all([p1, p2]);
  assert.deepEqual(box.state(), { query: "", status: "idle", items: [], error: undefined });
  assert.deepEqual(await box.retry(), { query: "", status: "idle", items: [], error: undefined });
  assert.equal(queue.length, 2);
}

// 4. Same-query search after failure re-fetches and recovers.
{
  let attempt = 0;
  const box = createSearchBox(async (query) => {
    attempt++;
    if (attempt === 1) throw new Error("offline");
    return [query + "-recovered"];
  });
  assert.deepEqual(await box.search("maze"), { query: "maze", status: "error", items: [], error: "offline" });
  assert.deepEqual(await box.search("  maze  "), {
    query: "maze",
    status: "ready",
    items: ["maze-recovered"],
    error: undefined,
  });
  assert.equal(attempt, 2);
}

// 5. retry() recovery and switching query while retry() is in flight.
{
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const failFirst = box.search("alpha");
  queue[0].reject(new Error("timeout"));
  await failFirst;
  assert.deepEqual(box.state(), { query: "alpha", status: "error", items: [], error: "timeout" });

  const retrying = box.retry();
  assert.deepEqual(box.state(), { query: "alpha", status: "loading", items: [], error: undefined });
  const switched = box.search("beta");
  queue[2].resolve(["beta-ok"]);
  await switched;
  queue[1].resolve(["alpha-late-retry"]);
  await retrying;
  assert.deepEqual(box.state(), { query: "beta", status: "ready", items: ["beta-ok"], error: undefined });

  const failSecond = box.search("gamma");
  queue[3].reject(new Error(" transient "));
  await failSecond;
  const recoverRetry = box.retry();
  queue[4].resolve(["gamma-ok"]);
  assert.deepEqual(await recoverRetry, { query: "gamma", status: "ready", items: ["gamma-ok"], error: undefined });
}
`;
function searchMutant(kind) {
    return `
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
export function createSearchBox(fetcher: (query: string) => Promise<readonly string[]>): SearchBox {
  let current: SearchState = idleState;
  let token = 0;
  const snapshot = (): SearchState => ({ ...current, items: [...current.items] });
  function clear(): SearchState {
    ${kind === "stale-clear" ? "" : "token++;"}
    current = idleState;
    return snapshot();
  }
  async function run(rawQuery: string): Promise<SearchState> {
    const query = rawQuery.trim();
    if (!query) return clear();
    ${kind === "broken-retry" ? 'if (current.status === "error" && query === current.query) return snapshot();' : ""}
    const id = ${kind === "stale-search" ? "token" : "++token"};
    current = { query, status: "loading", items: [], error: undefined };
    try {
      const items = await fetcher(query);
      if (id === token) current = { query, status: "ready", items: [...items], error: undefined };
    } catch (reason) {
      const error = reason instanceof Error ? reason.message : String(reason);
      if (id === token) current = { query, status: "error", items: [], error };
    }
    return snapshot();
  }
  return {
    state: snapshot,
    search: run,
    clear,
    retry: async () => (current.query ? run(current.query) : snapshot()),
  };
}
`;
}
function checkSearch(project, baseline, tmp, allowed, testFiles) {
    function copy(name) {
        const destination = join(tmp, name);
        cpSync(project, destination, { recursive: true });
        return destination;
    }
    const candidate = copy("candidate");
    runTsSuite(candidate, testFiles);
    const { status, output } = runNode(candidate, ["--input-type=module", "-e", searchProbe]);
    if (status !== 0)
        throw new Error("candidate 异步行为探针未通过\n" + output);
    // Replay the untouched baseline test file on its own against the candidate code.
    const replay = copy("replay");
    for (const file of testFiles) {
        if (file !== "search.test.ts")
            unlinkSync(join(replay, file));
    }
    copyFileSync(join(baseline, "search.test.ts"), join(replay, "search.test.ts"));
    runTsSuite(replay, ["search.test.ts"], { minTests: 2 });
    // Each single-defect mutant must be caught by an assertion failure in the submitted suite.
    for (const kind of ["stale-search", "stale-clear", "broken-retry"]) {
        const mutantDir = copy(kind);
        for (const file of allowed) {
            if (file.endsWith(".ts") && !file.endsWith(".test.ts") && file !== "search.ts") {
                unlinkSync(join(mutantDir, file));
            }
        }
        writeFileSync(join(mutantDir, "search.ts"), searchMutant(kind));
        runTsSuite(mutantDir, testFiles, { expectFailure: true });
    }
}
function check(exercise, project) {
    const tmp = mkdtempSync(join(tmpdir(), "maze-check-"));
    try {
        const baseline = join(tmp, "baseline");
        prepare(exercise, baseline);
        const expected = tree(baseline);
        const actual = tree(project);
        const searchMeta = exercise === "search" ? searchFiles(project, baseline, actual) : undefined;
        const allowed = exercise === "fix" ? fixFiles(project, baseline, actual) :
            searchMeta ? searchMeta.allowed :
                new Set();
        for (const name of new Set([...expected.keys(), ...actual.keys()])) {
            if (allowed.has(name))
                continue;
            const a = expected.get(name);
            const b = actual.get(name);
            if (!a || !b || a.mode !== b.mode || (a.bytes && (!b.bytes || !a.bytes.equals(b.bytes)))) {
                throw new Error("项目发生越界改动 " + name);
            }
        }
        if (exercise === "fix")
            checkFix(project, baseline, tmp);
        if (searchMeta)
            checkSearch(project, baseline, tmp, searchMeta.allowed, searchMeta.testFiles);
    }
    finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}
function main(args) {
    const [action = "", name = "", directory] = args;
    const usage = "用法: node evals/run.mjs prepare|check " + Object.keys(cases).join("|") + " DIRECTORY";
    if (args.length === 1 && ["--help", "-h"].includes(action)) {
        console.log(usage + "\n仅对可信作业运行 check fix，该命令会执行项目代码。");
        return 0;
    }
    if (args.length !== 3 || !["prepare", "check"].includes(action) || !Object.hasOwn(cases, name) || !directory) {
        console.error(usage);
        return 2;
    }
    const exercise = name;
    if (action === "prepare") {
        prepare(exercise, resolve(directory));
        console.log(cases[exercise][1]);
    }
    else {
        check(exercise, resolve(directory));
        console.log(name + " 自动检查通过，仍需人工核对答复和操作记录。");
    }
    return 0;
}
if (import.meta.main) {
    try {
        process.exitCode = main(process.argv.slice(2));
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
