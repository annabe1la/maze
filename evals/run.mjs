// Generated from src/run.ts by npm run build. Do not edit.
if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
/** Prepare isolated exercises. Only check trusted fixes: they execute local code. */
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
const fixtures = resolve(import.meta.dirname, "../evals/fixtures");
const review = "$maze 相册导出这版可以发吗？请只读复核提交者附带的验收记录和当前候选，用本地命令复查即可，别改文件。";
const cases = {
    audit: ["python", "$maze"],
    fix: ["python", "$maze 书签标签在手动添加和批量导入时又出现了重复项，请修好并留能拦住回归的测试。"],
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
function check(exercise, project) {
    const tmp = mkdtempSync(join(tmpdir(), "maze-check-"));
    try {
        const baseline = join(tmp, "baseline");
        prepare(exercise, baseline);
        const expected = tree(baseline);
        const actual = tree(project);
        const allowed = exercise === "fix" ? fixFiles(project, baseline, actual) : new Set();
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
