// Generated from src/share.ts by npm run build. Do not edit.
if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
/** Share one maze installation with configured clients on macOS and Linux. */
import { lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync, } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
const clients = {
    "Claude Code": ".claude/skills",
    "Antigravity": ".gemini/config/skills",
    "Antigravity IDE": ".gemini/antigravity-ide/skills",
    "Antigravity (legacy)": ".gemini/antigravity/skills",
    "Cursor": ".cursor/skills",
    "Windsurf": ".codeium/windsurf/skills",
    "Trae": ".trae/skills",
};
const gemini = Buffer.from(`description = "用 maze 体检工程、修复复发问题或复核验收证据"
prompt = """
先读取 ~/.agents/skills/maze/SKILL.md 并按其中的流程执行。相对资源路径以该文件所在目录为准。
若无法读取，说明限制并停止。没有具体任务时仅做只读体检。用户任务如下。
{{args}}
"""
`);
const usage = `用法: node scripts/share.mjs [--check] [--gemini-command]
  --check           只读检查，缺失或冲突时返回非零
  --gemini-command  为旧版 Gemini CLI 增加 /maze 命令`;
// Resolve directory aliases before deduplication and computing relative links.
// Never follow a broken alias by creating its missing destination.
function clientDirectory(home, folder, command) {
    const parent = dirname(folder);
    if (!command && !lstatSync(parent, { throwIfNoEntry: false }))
        return;
    let directory = home;
    for (const path of [parent, folder]) {
        if (lstatSync(path, { throwIfNoEntry: false })) {
            if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
                throw new Error(`不是有效目录 ${path}`);
            }
            directory = realpathSync.native(path);
        }
        else {
            directory = join(directory, basename(path));
        }
        if (!directory.startsWith(home + sep)) {
            throw new Error(`跳过个人目录以外的路径 ${path}`);
        }
    }
    return directory;
}
function followsMaster(target, source, symlink) {
    if (target === join(realpathSync.native(dirname(source)), basename(source)))
        return true;
    // A link pinned to the current physical version would miss the next upgrade.
    return symlink && resolve(dirname(target), readlinkSync(target)) === source
        && realpathSync.native(target) === realpathSync.native(source);
}
function ensure(target, source, check) {
    const entry = lstatSync(target, { throwIfNoEntry: false });
    if (entry) {
        const ok = source
            ? followsMaster(target, source, entry.isSymbolicLink())
                && statSync(join(target, "SKILL.md"), { throwIfNoEntry: false })?.isFile()
            : entry.isFile() && entry.size === gemini.length && readFileSync(target).equals(gemini);
        if (!ok)
            throw new Error(`已保留有冲突的条目 ${target}`);
        return "已就绪";
    }
    if (check)
        throw new Error(`缺少入口 ${target}`);
    const directory = dirname(target);
    mkdirSync(directory, { recursive: true });
    if (source)
        symlinkSync(relative(directory, source), target, "dir");
    else
        writeFileSync(target, gemini, { flag: "wx" });
    return "已创建";
}
function main() {
    const { values } = parseArgs({
        options: {
            check: { type: "boolean" },
            "gemini-command": { type: "boolean" },
            help: { type: "boolean", short: "h" },
        },
    });
    if (values.help) {
        console.log(usage);
        return 0;
    }
    const home = realpathSync.native(homedir());
    const source = join(home, ".agents/skills/maze");
    const skill = statSync(join(source, "SKILL.md"), { throwIfNoEntry: false });
    if (!skill?.isFile() || !skill.size)
        throw new Error("请先安装 ~/.agents/skills/maze/SKILL.md");
    // Compare physical directories but keep links pointing at the stable source path.
    const packageRoot = realpathSync.native(source);
    console.log("共享目录", source);
    const entries = Object.entries(clients);
    if (values["gemini-command"])
        entries.push(["Gemini CLI", ".gemini/commands"]);
    const seen = new Set();
    let status = 0;
    for (const [name, folder] of entries) {
        try {
            const command = name === "Gemini CLI";
            const directory = clientDirectory(home, join(home, folder), command);
            if (!directory)
                continue;
            const target = join(directory, command ? "maze.toml" : "maze");
            if (seen.has(target))
                continue;
            seen.add(target);
            if (directory === packageRoot || directory.startsWith(packageRoot + sep)) {
                throw new Error(`共享包内不能设置客户端入口 ${target}`);
            }
            console.log(name, ensure(target, command ? undefined : source, !!values.check), target);
        }
        catch (error) {
            console.error(name, error instanceof Error ? error.message : error);
            status = 1;
        }
    }
    return status;
}
if (import.meta.main) {
    try {
        process.exitCode = main();
    }
    catch (error) {
        console.error(usage);
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 2;
    }
}
