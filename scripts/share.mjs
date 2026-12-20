// Generated from src/share.ts by npm run build. Do not edit.
if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
/** Share one maze installation with configured clients on macOS and Linux. */
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync, } from "node:fs";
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
const requiredResources = [
    "SKILL.md",
    "agents/openai.yaml",
    "scripts/snapshot.mjs",
    "references/verification.md",
    "assets/AGENTS.example.md",
    "assets/correction.md",
    "assets/feature-map.md",
    "assets/pull_request_template.md",
];
const sharedReleaseAssets = {
    "agents/openai.yaml": "42d92ae72275864d8ffac5d20b127f790c80225095fe7f108753dde736fb57e7",
    "assets/AGENTS.example.md": "e195ceb638c856da2f2f45f2f7ad4364187119bae5d8be21df3293143a0c7134",
    "assets/correction.md": "977889c27396d63574f8b764282949432cf0042ca57e545d13fb2eaa4f76959e",
    "assets/feature-map.md": "e1a324188bb9fd757d9b05bc1ffd80bda5e9d6dedf2c58ffb957d0b6a3cfb59a",
    "assets/pull_request_template.md": "d39a973ac9b91494a658c8c3946b711ae744e37fd9554fdad2bff86e15f06aef",
};
// Exact file hashes of every historical official Skill release (v0.1 through v0.7).
const knownReleases = {
    "0.1": {
        ...sharedReleaseAssets,
        "SKILL.md": "cdc22542079731965ae5764112f287afac9475f2459e98b277fa6ebf62910d03",
        "references/verification.md": "f77e54b5a0c654b3da961b57ecc5f0ede6793ed326c77c67ec8509b8fbc1c15b",
        "scripts/snapshot.py": "1b8f1f017638b23b296ebcfea9fa2f2bf4bd2fb924950a7b45ce59792bb38b3e",
    },
    "0.2": {
        ...sharedReleaseAssets,
        "SKILL.md": "5039e776d8c61e6fdd224dfc2dfdfac9a4867668d395c284f467d3a9867fae0b",
        "references/verification.md": "8dd4c5c86d9973c6019e385dec9730df7fbfbef919c54e9cbb9304cd9eab031b",
        "scripts/snapshot.py": "2070697e926371f9e4fea3bd5a5c3dcc1594b1d1d7075f7f151cad33f4bc2e90",
    },
    "0.3": {
        ...sharedReleaseAssets,
        "SKILL.md": "d41e93cfec658381adfc949b09b0c25ef27efd0be449e6c0256f518bdad17f6f",
        "references/verification.md": "8dd4c5c86d9973c6019e385dec9730df7fbfbef919c54e9cbb9304cd9eab031b",
        "scripts/snapshot.py": "2070697e926371f9e4fea3bd5a5c3dcc1594b1d1d7075f7f151cad33f4bc2e90",
    },
    "0.4": {
        ...sharedReleaseAssets,
        "SKILL.md": "2926a03e0fed0f355931cfc5eb86c66d96740e4d530228d759b3fffade6e3a77",
        "references/verification.md": "fc3e4e9ebf5dfe151e7f54011ae0e85b5a47b2206c008bf4b158cc3a5cc8aab9",
        "scripts/snapshot.py": "d566b62d6e08df099854a45ea05eb62bfb2124a00a52d032b64f4964fd506a72",
    },
    "0.5": {
        ...sharedReleaseAssets,
        "SKILL.md": "ce5e135e4af8f363e147b8dbe69df69eff58c30c3314564a097acd5449b84bfd",
        "references/verification.md": "901918f25cbc1094f22d49b4bc0a00c563c275266cd3cfc56c441f046e6a5850",
        "scripts/snapshot.mjs": "305585f38add3a028133241bae754fdb924c1b85d1910a4e79a6db084c600a75",
    },
    "0.6": {
        ...sharedReleaseAssets,
        "SKILL.md": "a202135c02369af165ef972b24ee5c8a6ac3d7e54f616a534d4b912731be0a39",
        "references/verification.md": "07d3172461d468f08e79ee2bd817cfd1683948fff5b5b5d61c559ef1edfe3262",
        "scripts/snapshot.mjs": "5b23e4c75b313e34eea5bf01a5039d4fd28d07b3c26a56bd70f3902187e69d05",
    },
    "0.7": {
        ...sharedReleaseAssets,
        "SKILL.md": "719f678aef68264a2154a0c30f322e3e45ee7c3b4cd6060a2911b8eb3c220bb9",
        "references/verification.md": "dc087da2396a1e2c784ccf0cbf38e96d9bc8377d175ee759f60fe64932b4c5cc",
        "scripts/snapshot.mjs": "5b23e4c75b313e34eea5bf01a5039d4fd28d07b3c26a56bd70f3902187e69d05",
    },
};
const gemini = Buffer.from(`description = "用 maze 体检工程、修复复发问题或复核验收证据"
prompt = """
先读取 ~/.agents/skills/maze/SKILL.md 并按其中的流程执行。相对资源路径以该文件所在目录为准。
若无法读取，说明限制并停止。没有具体任务时仅做只读体检。用户任务如下。
{{args}}
"""
`);
const cliVersion = "1.0.0";
const usage = `用法: node scripts/share.mjs [--sync [--backup]] [--check] [--gemini-command] [--version]
  --sync            从当前仓库可恢复地同步 ~/.agents/skills/maze 并更新客户端链接
  --backup          配合 --sync，将含本地改动或来源不明的旧目录移至可恢复备份后更新
  --check           只读检查共享包完整性、版本状态与客户端路径，缺失或冲突时返回非零
  --gemini-command  为旧版 Gemini CLI 增加 /maze 命令
  --version, -v     显示版本号
退出码: 0 全部就绪, 1 客户端冲突/缺失或同步保留现有内容, 2 参数无效或前置共享包不可用`;
export function parseVersion(raw) {
    const match = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(raw.trim());
    if (!match)
        return undefined;
    return [Number(match[1]), Number(match[2]), Number(match[3] ?? "0")];
}
export function compareVersion(a, b) {
    for (let i = 0; i < 3; i++) {
        if (a[i] < b[i])
            return -1;
        if (a[i] > b[i])
            return 1;
    }
    return 0;
}
export function formatVersion(ver) {
    return ver[2] === 0 ? `v${ver[0]}.${ver[1]}` : `v${ver[0]}.${ver[1]}.${ver[2]}`;
}
function versionKey(ver) {
    return ver[2] === 0 ? `${ver[0]}.${ver[1]}` : `${ver[0]}.${ver[1]}.${ver[2]}`;
}
function readSkillVersion(root) {
    const skillPath = join(root, "SKILL.md");
    const info = lstatSync(skillPath, { throwIfNoEntry: false });
    if (!info?.isFile() || !info.size)
        return undefined;
    const text = readFileSync(skillPath, "utf8");
    const header = /^---\nname: maze\ndescription: .+\nmetadata:\n  version: "([^"]+)"\n---\n/.exec(text);
    return header?.[1] ? parseVersion(header[1]) : undefined;
}
function scanPackage(root) {
    const files = new Map();
    const dirs = new Set();
    const irregular = [];
    function walk(relDir) {
        const current = relDir ? join(root, relDir) : root;
        for (const name of readdirSync(current).sort()) {
            const rel = relDir ? `${relDir}/${name}` : name;
            const full = join(root, rel);
            const stat = lstatSync(full);
            if (stat.isSymbolicLink()) {
                irregular.push(rel);
            }
            else if (stat.isDirectory()) {
                dirs.add(rel);
                walk(rel);
            }
            else if (stat.isFile()) {
                const bytes = readFileSync(full);
                const hash = createHash("sha256").update(bytes).digest("hex");
                files.set(rel, (stat.mode & 0o100 ? "x:" : "") + (bytes.length === 0 ? "empty:" : "") + hash);
            }
            else {
                irregular.push(rel);
            }
        }
    }
    walk("");
    return { files, dirs, irregular, version: readSkillVersion(root) };
}
function expectedDirsFor(releaseFiles) {
    const expected = new Set();
    for (const rel of Object.keys(releaseFiles)) {
        let parent = dirname(rel);
        while (parent && parent !== ".") {
            expected.add(parent.replace(/\\/g, "/"));
            parent = dirname(parent);
        }
    }
    return expected;
}
function matchesRelease(scan, releaseFiles) {
    if (scan.irregular.length > 0)
        return false;
    const keys = Object.keys(releaseFiles);
    if (scan.files.size !== keys.length)
        return false;
    for (const [rel, hash] of Object.entries(releaseFiles)) {
        if (scan.files.get(rel) !== hash)
            return false;
    }
    const expectedDirs = expectedDirsFor(releaseFiles);
    if (scan.dirs.size !== expectedDirs.size)
        return false;
    for (const dir of scan.dirs) {
        if (!expectedDirs.has(dir))
            return false;
    }
    return true;
}
function missingRequiredFromScan(scan) {
    const missing = [];
    for (const rel of requiredResources) {
        const hash = scan.files.get(rel);
        if (!hash || hash.startsWith("empty:") || hash.startsWith("x:empty:")) {
            missing.push(rel);
        }
    }
    return missing;
}
function loadRepoRelease() {
    const candidate = resolve(import.meta.dirname, "../skills/maze");
    const entry = lstatSync(candidate, { throwIfNoEntry: false });
    if (!entry?.isDirectory() || entry.isSymbolicLink())
        return undefined;
    const scan = scanPackage(candidate);
    if (!scan.version || scan.irregular.length > 0 || missingRequiredFromScan(scan).length > 0)
        return undefined;
    for (const file of scan.files.keys()) {
        if (/\.py[co]?$/i.test(file))
            return undefined;
    }
    return { root: candidate, version: scan.version, files: Object.fromEntries(scan.files) };
}
function classifyDirectory(dir, repo) {
    const scan = scanPackage(dir);
    if (repo && matchesRelease(scan, repo.files)) {
        return { kind: "current", version: repo.version };
    }
    for (const [verStr, releaseFiles] of Object.entries(knownReleases)) {
        if (matchesRelease(scan, releaseFiles)) {
            return { kind: "known-old", version: parseVersion(verStr) };
        }
    }
    if (!scan.version) {
        return { kind: "unknown", reason: "缺少有效的 maze SKILL.md 元数据" };
    }
    const key = versionKey(scan.version);
    const baseline = repo && compareVersion(scan.version, repo.version) === 0
        ? repo.files
        : knownReleases[key];
    if (!baseline) {
        return { kind: "unknown", reason: `未知版本 ${formatVersion(scan.version)}，无法判定官方基线` };
    }
    const modified = [];
    const missing = [];
    for (const [rel, expectedHash] of Object.entries(baseline)) {
        const actualHash = scan.files.get(rel);
        if (actualHash === undefined)
            missing.push(rel);
        else if (actualHash !== expectedHash)
            modified.push(rel);
    }
    const added = [...scan.irregular];
    for (const rel of scan.files.keys()) {
        if (!Object.hasOwn(baseline, rel))
            added.push(rel);
    }
    const expectedDirs = expectedDirsFor(baseline);
    for (const relDir of scan.dirs) {
        if (!expectedDirs.has(relDir) && ![...scan.files.keys()].some((f) => f.startsWith(relDir + "/"))) {
            added.push(relDir + "/");
        }
    }
    return {
        kind: "user-modified",
        version: scan.version,
        modified: modified.sort(),
        added: added.sort(),
        missing: missing.sort(),
    };
}
// Resolve directory aliases before deduplication and computing relative links.
// Never follow a broken alias by creating its missing destination.
function clientDirectory(home, folder, createMissingParent) {
    const parent = dirname(folder);
    if (!createMissingParent && !lstatSync(parent, { throwIfNoEntry: false }))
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
function isPidAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        return error.code === "EPERM";
    }
}
function acquireSyncLock(skillsDir) {
    const lockPath = join(skillsDir, ".maze.sync.lock");
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            writeFileSync(lockPath, `${process.pid}\n`, { flag: "wx" });
            return () => {
                try {
                    const content = readFileSync(lockPath, "utf8").trim();
                    if (Number(content) === process.pid)
                        unlinkSync(lockPath);
                }
                catch {
                    // Ignore lock cleanup errors if already removed.
                }
            };
        }
        catch (error) {
            if (error.code !== "EEXIST")
                throw error;
            let holder = NaN;
            try {
                holder = Number(readFileSync(lockPath, "utf8").trim());
            }
            catch {
                // Unreadable lock treated as stale on second check.
            }
            if (isPidAlive(holder)) {
                throw new Error(`另一个同步进程正在运行 (PID ${holder}): ${lockPath}`);
            }
            if (attempt === 0) {
                try {
                    unlinkSync(lockPath);
                }
                catch {
                    // Another process may have cleaned it up; retry once.
                }
            }
        }
    }
    throw new Error(`无法获取同步互斥锁 ${lockPath}`);
}
function buildVerifiedStage(skillsDir, repo) {
    const stage = join(skillsDir, ".maze.sync.stage");
    rmSync(stage, { recursive: true, force: true });
    mkdirSync(stage);
    for (const name of readdirSync(repo.root)) {
        cpSync(join(repo.root, name), join(stage, name), { recursive: true, force: false, errorOnExist: true });
    }
    const check = scanPackage(stage);
    if (!matchesRelease(check, repo.files)) {
        rmSync(stage, { recursive: true, force: true });
        throw new Error("同步暂存目录完整性校验失败");
    }
    return stage;
}
function uniqueSavedBackupPath(skillsDir) {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
    const base = join(skillsDir, `maze.backup-${stamp}`);
    if (!lstatSync(base, { throwIfNoEntry: false }))
        return base;
    let seq = 1;
    while (lstatSync(`${base}-${seq}`, { throwIfNoEntry: false }))
        seq++;
    return `${base}-${seq}`;
}
function replaceRecoverably(source, stage, txBackup, savedBackup) {
    const fault = process.env.MAZE_TEST_SYNC_FAULT;
    renameSync(source, txBackup);
    if (fault === "interrupt-after-move") {
        // Simulate an abrupt crash between the two renames while leaving stage/txBackup on disk.
        process.exit(99);
    }
    try {
        if (fault === "fail-replace") {
            throw new Error("模拟替换阶段写入失败");
        }
        renameSync(stage, source);
    }
    catch (error) {
        renameSync(txBackup, source);
        rmSync(stage, { recursive: true, force: true });
        throw error;
    }
    if (savedBackup) {
        renameSync(txBackup, savedBackup);
    }
    else {
        rmSync(txBackup, { recursive: true, force: true });
    }
}
function syncSharedSkill(home, repo, allowBackup) {
    const skillsDir = clientDirectory(home, join(home, ".agents/skills"), true);
    const repoPhysical = realpathSync.native(repo.root);
    if (skillsDir === repoPhysical || skillsDir.startsWith(repoPhysical + sep)) {
        throw new Error(`技能目录不能指向仓库源包内部 ${skillsDir}`);
    }
    const source = join(skillsDir, "maze");
    // Protect symlinks and non-directory entries before creating directories or locks.
    const preEntry = lstatSync(source, { throwIfNoEntry: false });
    if (preEntry) {
        if (preEntry.isSymbolicLink()) {
            const resolved = statSync(source, { throwIfNoEntry: false }) ? realpathSync.native(source) : undefined;
            if (resolved === repoPhysical) {
                return `${formatVersion(repo.version)}, 同源符号链接已同步`;
            }
            throw new Error(`已保留符号链接 ${source}`);
        }
        if (!preEntry.isDirectory()) {
            throw new Error(`已保留非目录条目 ${source}`);
        }
        if (realpathSync.native(source) === repoPhysical) {
            return `${formatVersion(repo.version)}, 同源目录已同步`;
        }
    }
    mkdirSync(skillsDir, { recursive: true });
    const releaseLock = acquireSyncLock(skillsDir);
    try {
        const txBackup = join(skillsDir, ".maze.sync.backup");
        const stageTrash = join(skillsDir, ".maze.sync.stage");
        if (lstatSync(stageTrash, { throwIfNoEntry: false })) {
            rmSync(stageTrash, { recursive: true, force: true });
        }
        let recovered = false;
        const hasSource = Boolean(lstatSync(source, { throwIfNoEntry: false }));
        const hasTxBackup = Boolean(lstatSync(txBackup, { throwIfNoEntry: false }));
        if (!hasSource && hasTxBackup) {
            renameSync(txBackup, source);
            recovered = true;
        }
        else if (hasSource && hasTxBackup) {
            const backupEntry = lstatSync(txBackup);
            if (backupEntry.isDirectory() && !backupEntry.isSymbolicLink()) {
                const backupState = classifyDirectory(txBackup, repo);
                if (backupState.kind === "current" || backupState.kind === "known-old") {
                    rmSync(txBackup, { recursive: true, force: true });
                }
                else {
                    const rescued = uniqueSavedBackupPath(skillsDir);
                    renameSync(txBackup, rescued);
                    console.log("已将上次未归档的备份移至", rescued);
                }
            }
            else {
                throw new Error(`检测到未清理的备份条目 ${txBackup}，请核对后再同步`);
            }
        }
        const entry = lstatSync(source, { throwIfNoEntry: false });
        if (!entry) {
            const stage = buildVerifiedStage(skillsDir, repo);
            renameSync(stage, source);
            return `已安装 ${formatVersion(repo.version)}`;
        }
        if (entry.isSymbolicLink()) {
            const resolved = statSync(source, { throwIfNoEntry: false }) ? realpathSync.native(source) : undefined;
            if (resolved === repoPhysical)
                return `${formatVersion(repo.version)}, 同源符号链接已同步`;
            throw new Error(`已保留符号链接 ${source}`);
        }
        if (!entry.isDirectory()) {
            throw new Error(`已保留非目录条目 ${source}`);
        }
        const state = classifyDirectory(source, repo);
        const prefix = recovered ? "已恢复上次中断的安装; " : "";
        if (state.kind === "current") {
            return `${prefix}${formatVersion(repo.version)}, 已是最新`;
        }
        if (state.kind === "known-old") {
            const stage = buildVerifiedStage(skillsDir, repo);
            replaceRecoverably(source, stage, txBackup);
            return `${prefix}已从 ${formatVersion(state.version)} 更新至 ${formatVersion(repo.version)}`;
        }
        if (!allowBackup) {
            if (state.kind === "user-modified") {
                const details = [
                    state.modified.length ? `修改: ${state.modified.join(", ")}` : "",
                    state.added.length ? `新增: ${state.added.join(", ")}` : "",
                    state.missing.length ? `缺失: ${state.missing.join(", ")}` : "",
                ].filter(Boolean).join("; ");
                throw new Error(`${prefix}已保留含用户改动的目录 ${source} (${details})。如需保留可恢复备份并更新，请运行 node scripts/share.mjs --sync --backup`);
            }
            throw new Error(`${prefix}拒绝覆盖来源不明的目录 ${source} (${state.reason})。如需保留可恢复备份并更新，请运行 node scripts/share.mjs --sync --backup`);
        }
        const savedBackup = uniqueSavedBackupPath(skillsDir);
        const stage = buildVerifiedStage(skillsDir, repo);
        replaceRecoverably(source, stage, txBackup, savedBackup);
        return `${prefix}已更新至 ${formatVersion(repo.version)}，原目录已备份至 ${savedBackup}（如需恢复，移开 ${source} 后将备份移回原路径）`;
    }
    finally {
        releaseLock();
    }
}
function diagnoseSharedSkill(home, source, repo) {
    let artifactNote = "";
    const skillsEntry = lstatSync(join(home, ".agents/skills"), { throwIfNoEntry: false });
    if (skillsEntry && statSync(join(home, ".agents/skills"), { throwIfNoEntry: false })?.isDirectory()) {
        const skillsPhysical = realpathSync.native(join(home, ".agents/skills"));
        const txBackup = join(skillsPhysical, ".maze.sync.backup");
        const hasTxBackup = Boolean(lstatSync(txBackup, { throwIfNoEntry: false }));
        if (!lstatSync(source, { throwIfNoEntry: false }) && hasTxBackup) {
            throw new Error(`上次同步未完成，可恢复备份位于 ${txBackup}，请运行 node scripts/share.mjs --sync 恢复`);
        }
        if (hasTxBackup) {
            const backupEntry = lstatSync(txBackup);
            const isCleanOfficial = backupEntry.isDirectory() &&
                !backupEntry.isSymbolicLink() &&
                ["current", "known-old"].includes(classifyDirectory(txBackup, repo).kind);
            artifactNote = isCleanOfficial
                ? "，存在未清理的同步暂存项"
                : `，存在未归档的用户备份 ${txBackup}（运行 node scripts/share.mjs --sync 可自动转存）`;
        }
        else if (lstatSync(join(skillsPhysical, ".maze.sync.stage"), { throwIfNoEntry: false })) {
            artifactNote = "，存在未清理的同步暂存项";
        }
    }
    const hint = repo ? "（可在仓库根目录运行 node scripts/share.mjs --sync 一键安装并共享）" : "";
    const sourceDir = statSync(source, { throwIfNoEntry: false });
    if (!sourceDir?.isDirectory()) {
        throw new Error("请先安装 ~/.agents/skills/maze/SKILL.md" + hint);
    }
    const physicalSource = realpathSync.native(source);
    const skillEntry = lstatSync(join(physicalSource, "SKILL.md"), { throwIfNoEntry: false });
    if (skillEntry?.isSymbolicLink()) {
        throw new Error(`共享包内包含非法链接或特殊文件 (SKILL.md): ${source}`);
    }
    if (!skillEntry?.isFile() || !skillEntry.size) {
        throw new Error("请先安装 ~/.agents/skills/maze/SKILL.md" + hint);
    }
    const scan = scanPackage(physicalSource);
    if (scan.irregular.length > 0) {
        throw new Error(`共享包内包含非法链接或特殊文件 (${scan.irregular.join(", ")}): ${source}`);
    }
    const legacyPython = [...scan.files.keys()].filter((f) => /\.py[co]?$/i.test(f));
    if (legacyPython.length > 0) {
        throw new Error(`共享包内残留旧版 Python 文件 (${legacyPython.join(", ")}): ${source}（可运行 node scripts/share.mjs --sync --backup 清理更新）`);
    }
    const missing = missingRequiredFromScan(scan);
    if (missing.length > 0) {
        throw new Error(`共享包资源缺失 (${missing.join(", ")}): ${source}`);
    }
    const state = classifyDirectory(physicalSource, repo);
    const runtime = `Node ${process.versions.node}${artifactNote}`;
    if (!repo) {
        const ver = readSkillVersion(physicalSource);
        return ver ? `(${formatVersion(ver)}, ${runtime})` : `(${runtime})`;
    }
    if (state.kind === "current") {
        return `(${formatVersion(state.version)}, ${runtime}, 与当前仓库一致)`;
    }
    const installedVer = state.kind === "unknown" ? readSkillVersion(physicalSource) : state.version;
    if (installedVer) {
        const cmp = compareVersion(installedVer, repo.version);
        if (cmp < 0) {
            const modNote = state.kind === "user-modified" ? "，且含本地改动" : "";
            return `(版本落后: 当前 ${formatVersion(installedVer)}, 仓库 ${formatVersion(repo.version)}${modNote}; ${runtime})`;
        }
        if (cmp === 0) {
            return `(${formatVersion(installedVer)}, 同版本内容差异; ${runtime})`;
        }
        return `(当前 ${formatVersion(installedVer)}, 仓库 ${formatVersion(repo.version)}; ${runtime})`;
    }
    return `(内容来源不明; ${runtime})`;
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
class UsageError extends Error {
}
class SetupError extends Error {
}
function main(argv = process.argv.slice(2)) {
    let values;
    try {
        ({ values } = parseArgs({
            args: argv,
            options: {
                backup: { type: "boolean" },
                check: { type: "boolean" },
                "gemini-command": { type: "boolean" },
                help: { type: "boolean", short: "h" },
                sync: { type: "boolean" },
                version: { type: "boolean", short: "v" },
            },
        }));
    }
    catch (error) {
        throw new UsageError(error instanceof Error ? error.message : String(error));
    }
    if (values.version) {
        if (values.help || values.sync || values.backup || values.check || values["gemini-command"]) {
            throw new UsageError("--version 不能与其他选项同时使用");
        }
        console.log(`maze ${cliVersion}`);
        return 0;
    }
    if (values.help) {
        console.log(usage);
        return 0;
    }
    if (values.sync && values.check) {
        throw new UsageError("--sync 与 --check 不能同时使用");
    }
    if (values.backup && !values.sync) {
        throw new UsageError("--backup 需要配合 --sync 使用");
    }
    const home = realpathSync.native(homedir());
    const repo = loadRepoRelease();
    if (values.sync) {
        if (!repo)
            throw new SetupError("未找到完整的仓库源目录 skills/maze，请在完整的 maze 仓库中运行 --sync");
        try {
            const syncDetail = syncSharedSkill(home, repo, Boolean(values.backup));
            const skillsPhysical = clientDirectory(home, join(home, ".agents/skills"), false);
            const source = join(skillsPhysical, "maze");
            console.log("共享目录", source, `(${syncDetail}; Node ${process.versions.node})`);
        }
        catch (error) {
            console.error("共享目录", error instanceof Error ? error.message : error);
            return 1;
        }
    }
    let skillsDir;
    try {
        skillsDir = lstatSync(join(home, ".agents"), { throwIfNoEntry: false })
            ? clientDirectory(home, join(home, ".agents/skills"), false)
            : undefined;
    }
    catch (error) {
        throw new SetupError(error instanceof Error ? error.message : String(error));
    }
    const source = skillsDir ? join(skillsDir, "maze") : join(home, ".agents/skills/maze");
    let diagnosis;
    try {
        diagnosis = diagnoseSharedSkill(home, source, repo);
    }
    catch (error) {
        throw new SetupError(error instanceof Error ? error.message : String(error));
    }
    if (!values.sync) {
        console.log("共享目录", source, diagnosis);
    }
    // Compare physical directories but keep links pointing at the stable canonical home path.
    const canonicalSource = join(home, ".agents/skills/maze");
    const packageRoot = realpathSync.native(source);
    const entries = Object.entries(clients);
    if (values["gemini-command"])
        entries.push(["Gemini CLI", ".gemini/commands"]);
    const seen = new Set();
    let matchedClients = 0;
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
            matchedClients++;
            if (directory === packageRoot || directory.startsWith(packageRoot + sep)) {
                throw new Error(`共享包内不能设置客户端入口 ${target}`);
            }
            console.log(name, ensure(target, command ? undefined : canonicalSource, Boolean(values.check)), target);
        }
        catch (error) {
            matchedClients++;
            console.error(name, error instanceof Error ? error.message : error);
            status = 1;
        }
    }
    if (matchedClients === 0) {
        console.log("客户端 未检测到其他已配置的客户端目录（原生支持 ~/.agents/skills 的客户端可直接使用）");
    }
    return status;
}
if (import.meta.main) {
    try {
        process.exitCode = main();
    }
    catch (error) {
        if (error instanceof UsageError) {
            console.error(usage);
        }
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 2;
    }
}
