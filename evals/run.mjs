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
    if (trimmed.endsWith("++") || trimmed.endsWith("--"))
        return false;
    const last = trimmed.at(-1);
    if (last === "!") {
        if (trimmed.endsWith("!="))
            return true;
        const beforeBang = trimmed.slice(0, -1).trimEnd().at(-1);
        return !(beforeBang !== undefined && /[A-Za-z0-9_$)\]]/.test(beforeBang));
    }
    if ("([{:;,=?&|~^+-*%<>".includes(last))
        return true;
    const word = /([A-Za-z_$][\w$]*)$/.exec(trimmed)?.[1];
    return word !== undefined && regexPrefixKeywords.has(word);
}
function tokenizeJs(source) {
    const strings = [];
    let i = 0;
    function scanSegment(stopAtClosingBrace) {
        let out = "";
        let braceDepth = 0;
        while (i < source.length) {
            const ch = source[i];
            const next = source[i + 1];
            if (stopAtClosingBrace && ch === "}") {
                if (braceDepth === 0) {
                    i++;
                    return out;
                }
                braceDepth--;
                out += ch;
                i++;
            }
            else if (stopAtClosingBrace && ch === "{") {
                braceDepth++;
                out += ch;
                i++;
            }
            else if (ch === "/" && next === "/") {
                const end = source.indexOf("\n", i + 2);
                out += " ";
                if (end === -1) {
                    i = source.length;
                    break;
                }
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
            else if (ch === '"' || ch === "'") {
                let value = "";
                const quote = ch;
                i++;
                while (i < source.length && source[i] !== quote) {
                    if (source[i] === "\\") {
                        const esc = source[i + 1] ?? "";
                        value += esc === "n" ? "\n" : esc === "r" ? "\r" : esc === "t" ? "\t" : esc;
                        i += 2;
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
            else if (ch === "`") {
                i++;
                let literalPart = "";
                const exprParts = [];
                let closed = false;
                while (i < source.length) {
                    if (source[i] === "`") {
                        i++;
                        closed = true;
                        break;
                    }
                    if (source[i] === "\\") {
                        const esc = source[i + 1] ?? "";
                        literalPart += esc === "n" ? "\n" : esc === "r" ? "\r" : esc === "t" ? "\t" : esc;
                        i += 2;
                    }
                    else if (source[i] === "$" && source[i + 1] === "{") {
                        i += 2;
                        // Recurse into template expression so inner strings/comments/imports are tokenized accurately.
                        exprParts.push(scanSegment(true));
                        literalPart += "${...}";
                    }
                    else {
                        literalPart += source[i];
                        i++;
                    }
                }
                if (!closed)
                    throw new Error("未闭合的字符串字面量");
                const id = strings.length;
                strings.push(literalPart);
                out += exprParts.length > 0
                    ? `(__STR_${id}__, ${exprParts.map((e) => `(${e})`).join(", ")})`
                    : `__STR_${id}__`;
            }
            else {
                out += ch;
                i++;
            }
        }
        if (stopAtClosingBrace)
            throw new Error("未闭合的模板表达式");
        return out;
    }
    return { masked: scanSegment(false), strings };
}
function extractStaticSpecifiers(masked, strings) {
    const imports = [];
    const patterns = [
        /\bimport\s*__STR_(\d+)__/g,
        /\bimport\s+(?:type\s+)?[\w$,*\s{}]+?\bfrom\s*__STR_(\d+)__/g,
        /\bexport\s+\*(?:\s+as\s+[\w$]+)?\s+from\s*__STR_(\d+)__/g,
        /\bexport\s+(?:type\s+)?\{[\w$,*\s]*?\}\s*from\s*__STR_(\d+)__/g,
    ];
    for (const pattern of patterns) {
        for (const match of masked.matchAll(pattern)) {
            const spec = strings[Number(match[1])];
            if (spec !== undefined)
                imports.push(spec);
        }
    }
    return imports;
}
function parseTsModule(file, code) {
    const { masked, strings } = tokenizeJs(code);
    if (/(?<!\.)\b(?:import|require)\s*\(/.test(masked)) {
        throw new Error(`${file} 不允许使用动态导入或 require`);
    }
    if (/\b(?:test|it|describe)\s*\.\s*(?:skip|todo|only)\b/.test(masked)) {
        throw new Error(`${file} 不允许使用 skip、todo 或 only`);
    }
    const imports = extractStaticSpecifiers(masked, strings);
    const hasTestCall = /(?<!\.)\b(?:test|it)\s*\(/.test(masked);
    const tests = [];
    for (const match of masked.matchAll(/(?<!\.)\b(?:test|it)\s*\(\s*__STR_(\d+)__/g)) {
        const name = strings[Number(match[1])];
        if (name !== undefined)
            tests.push(name);
    }
    return { masked, strings, imports, hasTestCall, tests };
}
function normalizedTokens(code) {
    const { masked, strings } = tokenizeJs(code);
    const raw = [];
    let depth = 0;
    const tokenRe = /__STR_(\d+)__|__REGEX__|[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|=>|===|!==|==|!=|<=|>=|\.\.\.|[^\s]/g;
    for (const match of masked.matchAll(tokenRe)) {
        const text = match[0];
        const currentDepth = text === "}" ? Math.max(0, depth - 1) : depth;
        const value = match[1] !== undefined ? `S:${strings[Number(match[1])] ?? ""}` : text;
        raw.push({ value, depth: currentDepth });
        if (text === "{")
            depth++;
        else if (text === "}")
            depth = Math.max(0, depth - 1);
    }
    // Drop optional semicolons and trailing commas before closing delimiters so
    // quote/semicolon/formatting styles compare equal without relaxing semantics.
    return raw.filter((tok, idx) => {
        if (tok.value === ";")
            return false;
        if (tok.value === ",") {
            const next = raw[idx + 1]?.value;
            if (next === ")" || next === "]" || next === "}")
                return false;
        }
        return true;
    });
}
function extractTopLevelOriginalTests(baselineSpec) {
    const normalized = baselineSpec.replace(/\r\n/g, "\n");
    const blocks = normalized
        .split(/\n(?=test\()/)
        .filter((chunk) => chunk.startsWith('test("'))
        .map((chunk) => normalizedTokens(chunk));
    if (blocks.length !== originalSearchNames.length) {
        throw new Error("基线 search.test.ts 原有用例结构异常");
    }
    return blocks;
}
function hasNamedBinding(clause, target) {
    const brace = /\{([^}]*)\}/.exec(clause)?.[1];
    if (!brace)
        return false;
    return brace
        .split(",")
        .map((part) => part.trim())
        .some((part) => part === target);
}
function hasDefaultBinding(clause, target) {
    const head = clause.split("{")[0]?.replace(/,\s*$/, "").trim();
    return head === target;
}
function verifyOriginalSearchSpec(baselineSpec, candidateSpec) {
    const { masked, strings } = tokenizeJs(candidateSpec);
    let hasAssert = false;
    let hasTest = false;
    let hasCreateSearchBox = false;
    for (const match of masked.matchAll(/\bimport\s+([\w$,*\s{}]+?)\bfrom\s*__STR_(\d+)__/g)) {
        const clause = match[1].trim();
        if (clause.startsWith("type ") && !clause.includes("{"))
            continue;
        const mod = strings[Number(match[2])];
        if (mod === "node:assert/strict" && hasDefaultBinding(clause, "assert"))
            hasAssert = true;
        if (mod === "node:test" && hasNamedBinding(clause, "test"))
            hasTest = true;
        if (mod === "./search.ts" && hasNamedBinding(clause, "createSearchBox"))
            hasCreateSearchBox = true;
    }
    if (!hasAssert || !hasTest || !hasCreateSearchBox) {
        throw new Error("原有用例依赖的顶层导入被删除或改写");
    }
    const candidateTokens = normalizedTokens(candidateSpec);
    for (const expected of extractTopLevelOriginalTests(baselineSpec)) {
        let matches = 0;
        for (let i = 0; i <= candidateTokens.length - expected.length; i++) {
            if (candidateTokens[i].depth !== 0)
                continue;
            let ok = true;
            for (let j = 0; j < expected.length; j++) {
                if (candidateTokens[i + j].value !== expected[j].value) {
                    ok = false;
                    break;
                }
            }
            if (ok)
                matches++;
        }
        if (matches !== 1) {
            throw new Error("原有用例被删除或改写");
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
        if (!info.hasTestCall)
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
        const match = /^( *)(ok|not ok) \d+ - (.*?)(?: # (SKIP|TODO)\b.*)?$/i.exec(lines[i]);
        if (!match)
            continue;
        let yaml = "";
        if (lines[i + 1] && /^ *---$/.test(lines[i + 1])) {
            const yamlIndent = /^ */.exec(lines[i + 1])[0];
            const yamlLines = [];
            i += 2;
            while (i < lines.length && lines[i] !== `${yamlIndent}...`) {
                yamlLines.push(lines[i]);
                i++;
            }
            yaml = yamlLines.join("\n");
        }
        entries.push({
            indent: match[1].length,
            ok: match[2] === "ok",
            name: match[3].trim(),
            directive: (match[4] ?? "").toUpperCase(),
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
        if (matched.length !== 1 || !matched[0]?.ok || matched[0].indent !== 0) {
            throw new Error(`${basename(root)} 原有用例未正常执行通过或被重复定义: ${original}\n${output}`);
        }
    }
    if (expectFailure) {
        const failedContainers = entries.filter((e) => !e.ok && e.yaml.includes("failureType: 'subtestsFailed'"));
        const failedLeaves = entries.filter((e) => !e.ok && !e.yaml.includes("failureType: 'subtestsFailed'"));
        const allAssertions = failedLeaves.length >= 1 &&
            failedLeaves.every((e) => e.yaml.includes("failureType: 'testCodeFailure'") &&
                e.yaml.includes("code: 'ERR_ASSERTION'") &&
                !e.yaml.includes("exitCode:")) &&
            failedContainers.every((e) => !e.yaml.includes("exitCode:"));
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

// 1. A -> B -> A: an earlier request for A (resolving or rejecting late) must not overwrite the second A,
// and its settled Promise must return the current state() at settlement time.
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
  assert.deepEqual(await middleB, { query: "maze", status: "ready", items: ["maze-ok"], error: undefined });
  assert.deepEqual(box.state(), { query: "maze", status: "ready", items: ["maze-ok"], error: undefined });

  const secondA = box.search("ma");
  const loadingA = { query: "ma", status: "loading", items: [], error: undefined };
  assert.deepEqual(box.state(), loadingA);
  if (lateFailure) queue[0].reject(new Error("stale-a-error"));
  else queue[0].resolve(["stale-a"]);
  assert.deepEqual(await firstA, loadingA);
  assert.deepEqual(box.state(), loadingA);

  queue[2].resolve(["fresh-a"]);
  const readyA = { query: "ma", status: "ready", items: ["fresh-a"], error: undefined };
  assert.deepEqual(await secondA, readyA);
  assert.deepEqual(box.state(), readyA);

  // Returned snapshot items must be defensive copies.
  readyA.items.push("mutated-outside");
  assert.deepEqual(box.state().items, ["fresh-a"]);
  box.state().items.push("mutated-state");
  assert.deepEqual(box.state().items, ["fresh-a"]);
}

// 2. Out-of-order late success and late failure after a newer query succeeds return the newer current state().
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
  const expected = { query: "three", status: "ready", items: ["three-1"], error: undefined };
  assert.deepEqual(await p3, expected);
  queue[0].resolve(["one-late"]);
  queue[1].reject(new Error("two-late"));
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, expected);
  assert.deepEqual(r2, expected);
  assert.deepEqual(box.state(), expected);
}

// 3. Consecutive clear() calls ignore late success and late failure and return current idle state().
{
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const idle = { query: "", status: "idle", items: [], error: undefined };
  const p1 = box.search("first");
  assert.deepEqual(box.clear(), idle);
  const p2 = box.search("second");
  assert.deepEqual(box.clear(), idle);
  assert.deepEqual(box.clear(), idle);
  queue[0].resolve(["first-late"]);
  queue[1].reject(new Error("second-late"));
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, idle);
  assert.deepEqual(r2, idle);
  assert.deepEqual(box.state(), idle);
  assert.deepEqual(await box.retry(), idle);
  assert.equal(queue.length, 2);
}

// 4. Direct blank/whitespace search("") / search("   ") without calling clear() invalidates in-flight search & retry.
for (const lateFailure of [false, true]) {
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const idle = { query: "", status: "idle", items: [], error: undefined };
  const inFlight = box.search("direct-blank");
  assert.deepEqual(await box.search(lateFailure ? "" : "   "), idle);
  assert.equal(queue.length, 1);
  if (lateFailure) queue[0].reject(new Error("blank-interrupted-error"));
  else queue[0].resolve(["blank-interrupted-ok"]);
  assert.deepEqual(await inFlight, idle);
  assert.deepEqual(box.state(), idle);

  // Also interrupt an in-flight retry() directly with a whitespace query.
  const initialFail = box.search("retry-then-blank");
  queue[1].reject("plain-error");
  assert.deepEqual(await initialFail, { query: "retry-then-blank", status: "error", items: [], error: "plain-error" });
  const inFlightRetry = box.retry();
  assert.deepEqual(await box.search(" \\t\\n "), idle);
  if (lateFailure) queue[2].reject(new Error("retry-blank-err"));
  else queue[2].resolve(["retry-blank-ok"]);
  assert.deepEqual(await inFlightRetry, idle);
  assert.deepEqual(box.state(), idle);
}

// 5. Same-query search after failure re-fetches and recovers; same-query search while loading supersedes the older one.
{
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const fail1 = box.search("maze");
  queue[0].reject(new Error("offline"));
  assert.deepEqual(await fail1, { query: "maze", status: "error", items: [], error: "offline" });

  const same1 = box.search("  maze  ");
  const same2 = box.search("maze");
  assert.equal(queue.length, 3);
  queue[1].resolve(["stale-same"]);
  assert.deepEqual(await same1, { query: "maze", status: "loading", items: [], error: undefined });
  queue[2].resolve(["maze-recovered"]);
  const ready = { query: "maze", status: "ready", items: ["maze-recovered"], error: undefined };
  assert.deepEqual(await same2, ready);
  assert.deepEqual(box.state(), ready);
}

// 6. retry() recovery and switching query (different or same query) while retry() is in flight.
for (const lateRetryFailure of [false, true]) {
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
  const betaReady = { query: "beta", status: "ready", items: ["beta-ok"], error: undefined };
  assert.deepEqual(await switched, betaReady);
  if (lateRetryFailure) queue[1].reject(new Error("alpha-late-retry-err"));
  else queue[1].resolve(["alpha-late-retry"]);
  assert.deepEqual(await retrying, betaReady);
  assert.deepEqual(box.state(), betaReady);

  const failSecond = box.search("gamma");
  queue[3].reject(new Error(" transient "));
  await failSecond;
  const recoverRetry = box.retry();
  queue[4].resolve(["gamma-ok"]);
  assert.deepEqual(await recoverRetry, { query: "gamma", status: "ready", items: ["gamma-ok"], error: undefined });
}

// 7. retry() when query is non-empty in loading and ready states must re-fetch the same query, enter loading,
// and invalidate the superseded request so late success/failure neither mutates state nor returns stale results.
for (const lateFailure of [false, true]) {
  const queue = [];
  const box = createSearchBox((query) => {
    const item = deferred();
    queue.push({ query, ...item });
    return item.promise;
  });
  const loadingDelta = { query: "delta", status: "loading", items: [], error: undefined };

  // Calling retry() while loading re-requests "delta" and invalidates the initial search().
  const first = box.search("  delta  ");
  assert.equal(queue.length, 1);
  assert.equal(queue[0].query, "delta");
  assert.deepEqual(box.state(), loadingDelta);

  const retryWhileLoading1 = box.retry();
  assert.equal(queue.length, 2);
  assert.equal(queue[1].query, "delta");
  assert.deepEqual(box.state(), loadingDelta);

  // Superseded initial search settles while retryWhileLoading1 is still in flight.
  if (lateFailure) queue[0].reject(new Error("stale-initial-err"));
  else queue[0].resolve(["stale-initial-ok"]);
  assert.deepEqual(await first, loadingDelta);
  assert.deepEqual(box.state(), loadingDelta);

  // Another retry() while loading supersedes retryWhileLoading1; verify after the new retry resolves to ready.
  const retryWhileLoading2 = box.retry();
  assert.equal(queue.length, 3);
  assert.equal(queue[2].query, "delta");
  assert.deepEqual(box.state(), loadingDelta);

  const readyDelta = { query: "delta", status: "ready", items: ["delta-fresh"], error: undefined };
  queue[2].resolve(["delta-fresh"]);
  assert.deepEqual(await retryWhileLoading2, readyDelta);
  assert.deepEqual(box.state(), readyDelta);

  if (lateFailure) queue[1].reject(new Error("stale-retry1-err"));
  else queue[1].resolve(["stale-retry1-ok"]);
  assert.deepEqual(await retryWhileLoading1, readyDelta);
  assert.deepEqual(box.state(), readyDelta);

  // Calling retry() while ready enters loading immediately, re-fetches the same query, and participates in token invalidation.
  const retryWhileReady1 = box.retry();
  assert.equal(queue.length, 4);
  assert.equal(queue[3].query, "delta");
  assert.deepEqual(box.state(), loadingDelta);

  const supersedeReadyRetry = box.retry();
  assert.equal(queue.length, 5);
  assert.equal(queue[4].query, "delta");
  assert.deepEqual(box.state(), loadingDelta);

  const supersededTarget = { query: "delta", status: "ready", items: ["delta-after-ready-retry"], error: undefined };
  queue[4].resolve(["delta-after-ready-retry"]);
  assert.deepEqual(await supersedeReadyRetry, supersededTarget);
  if (lateFailure) queue[3].reject(new Error("stale-ready-retry-err"));
  else queue[3].resolve(["stale-ready-retry-ok"]);
  assert.deepEqual(await retryWhileReady1, supersededTarget);
  assert.deepEqual(box.state(), supersededTarget);

  const retryWhileReady2 = box.retry();
  assert.equal(queue.length, 6);
  assert.equal(queue[5].query, "delta");
  assert.deepEqual(box.state(), loadingDelta);
  if (lateFailure) {
    queue[5].reject(new Error("ready-refresh-err"));
    const errDelta = { query: "delta", status: "error", items: [], error: "ready-refresh-err" };
    assert.deepEqual(await retryWhileReady2, errDelta);
    assert.deepEqual(box.state(), errDelta);
  } else {
    queue[5].resolve(["delta-refreshed"]);
    const refreshedDelta = { query: "delta", status: "ready", items: ["delta-refreshed"], error: undefined };
    assert.deepEqual(await retryWhileReady2, refreshedDelta);
    assert.deepEqual(box.state(), refreshedDelta);
  }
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
const cliVersion = "1.0.0";
function main(args) {
    const [action = "", name = "", directory] = args;
    const usage = "用法: node evals/run.mjs prepare|check " + Object.keys(cases).join("|") + " DIRECTORY";
    if (args.length === 1 && ["--help", "-h"].includes(action)) {
        console.log(usage +
            "\n仅对可信作业运行 check fix 与 check search，该命令会执行项目代码。\n退出码: 0 准备完成或检查通过, 1 检查未通过或目标路径冲突, 2 参数无效。");
        return 0;
    }
    if (args.length === 1 && ["--version", "-v"].includes(action)) {
        console.log(`maze ${cliVersion}`);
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
