// Generated from src/snapshot.ts by npm run build. Do not edit.
if (import.meta.main === undefined) {
    console.error("maze requires Node.js 24.2+");
    process.exit(2);
}
/** Compare explicit project inputs without writing files or executing project code. */
import { createHash } from "node:crypto";
import fs, {} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
function relativeFile(raw) {
    // Node has already decoded argv. A literal U+FFFD and invalid UTF-8 can look identical.
    if (raw.includes("\ufffd")) {
        throw new Error("路径含替换字符 U+FFFD，无法确认原始文件名。请检查 UTF-8 编码或重命名文件。");
    }
    const parts = raw.split(path.sep === "\\" ? /[\\/]/ : "/");
    if (path.parse(raw).root || parts.includes("..") || !parts.at(-1) || parts.at(-1) === ".") {
        throw new Error(`请提供工作目录内的相对文件路径 ${JSON.stringify(raw)}`);
    }
    return parts.filter(part => part && part !== ".").join("/");
}
function tryEntryName(parent, name) {
    // Let permission/IO errors from readdirSync bubble up as exit code 2 instead of masking them as missing.
    const names = fs.readdirSync(parent);
    if (names.includes(name))
        return name;
    // Accept alternate Unicode spellings only when the filesystem agrees.
    const key = name.normalize("NFC");
    const aliases = names.filter(entry => entry.normalize("NFC") === key);
    const alias = aliases[0];
    const requested = path.join(parent, name);
    if (aliases.length === 1 && alias !== undefined) {
        // On NFC/NFD-distinct filesystems (e.g. Linux ext4), requested may not exist on disk.
        const a = fs.lstatSync(requested, { bigint: true, throwIfNoEntry: false });
        if (!a)
            return undefined;
        const b = fs.lstatSync(path.join(parent, alias), { bigint: true });
        if (a.dev === b.dev && a.ino === b.ino)
            return alias;
    }
    return undefined;
}
function entryName(parent, name) {
    const found = tryEntryName(parent, name);
    if (found !== undefined)
        return found;
    throw new Error(`路径不存在或大小写不匹配 ${path.join(parent, name)}`);
}
function checkedStat(file) {
    let entry = ".";
    for (const part of file.split("/")) {
        entry = path.join(entry, entryName(entry, part));
        if (fs.lstatSync(entry).isSymbolicLink())
            throw new Error(`不接受链接路径 ${file}`);
    }
    const info = fs.lstatSync(file, { bigint: true });
    if (!info.isFile())
        throw new Error(`只支持普通文件 ${file}`);
    return { entry, info };
}
function verify(file, expected, actual) {
    for (const key of ["dev", "ino", "mode", "size", "mtimeNs", "ctimeNs"]) {
        if (expected[key] !== actual[key])
            throw new Error(`读取期间文件有变化，请重试 ${file}`);
    }
}
function fileRecord(file, expected, buffer) {
    verify(file, expected, checkedStat(file).info);
    const hash = createHash("sha256");
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
    const fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
        verify(file, expected, fs.fstatSync(fd, { bigint: true }));
        for (;;) {
            const count = fs.readSync(fd, buffer, 0, buffer.length, null);
            if (!count)
                break;
            hash.update(buffer.subarray(0, count));
        }
        verify(file, expected, fs.fstatSync(fd, { bigint: true }));
    }
    finally {
        fs.closeSync(fd);
    }
    verify(file, expected, checkedStat(file).info);
    return {
        exec_mask: (expected.mode & 73n).toString(8).padStart(3, "0"),
        executable: Boolean(expected.mode & 64n),
        sha256: hash.digest("hex"),
    };
}
function orderedRecords(entries) {
    const records = Object.create(null);
    for (const [key, val] of entries) {
        Object.defineProperty(records, key, { value: val, enumerable: true, configurable: true, writable: true });
    }
    // v0.4 sorts by Unicode code point. Override JS's numeric ordering of integer-like keys.
    const keys = Object.keys(records).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    return new Proxy(records, { ownKeys: () => keys });
}
function existingBaselineTargets(paths) {
    const present = [];
    for (const file of paths) {
        const segments = file.split("/");
        let current = ".";
        let missing = false;
        for (let idx = 0; idx < segments.length; idx++) {
            const part = segments[idx];
            const resolvedPart = tryEntryName(current, part);
            if (resolvedPart === undefined) {
                missing = true;
                break;
            }
            current = path.join(current, resolvedPart);
            const stat = fs.lstatSync(current);
            if (stat.isSymbolicLink())
                throw new Error(`不接受链接路径 ${file}`);
            if (idx < segments.length - 1 && !stat.isDirectory()) {
                // Parent directory was replaced by a regular file; the tracked child path no longer exists.
                missing = true;
                break;
            }
        }
        if (!missing) {
            if (!fs.lstatSync(file).isFile())
                throw new Error(`只支持普通文件 ${file}`);
            present.push(file);
        }
    }
    return present;
}
function collect(paths) {
    // Deduplicate directory entries, but hash the caller's spelling. Hard links count separately.
    const baseline = new Map();
    for (const raw of paths) {
        const file = relativeFile(raw);
        const { entry, info } = checkedStat(file);
        if (baseline.has(entry))
            throw new Error(`重复输入 ${file}`);
        baseline.set(entry, { file, info });
    }
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    const measured = Array.from(baseline.values(), ({ file, info }) => [file, fileRecord(file, info, buffer)]);
    for (const { file, info } of baseline.values())
        verify(file, info, checkedStat(file).info);
    return orderedRecords(measured);
}
function parseBaselineFile(baselinePath) {
    const info = fs.statSync(baselinePath, { throwIfNoEntry: false });
    if (!info?.isFile())
        throw new Error(`找不到有效的基线快照文件 ${baselinePath}`);
    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
    }
    catch {
        throw new Error(`基线快照不是有效的 JSON: ${baselinePath}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`基线快照格式无效: ${baselinePath}`);
    }
    const { digest, files: rawFiles } = parsed;
    if (typeof digest !== "string" || !/^[a-fA-F0-9]{64}$/.test(digest)) {
        throw new Error(`基线快照缺少 64 位十六进制 digest: ${baselinePath}`);
    }
    if (!rawFiles || typeof rawFiles !== "object" || Array.isArray(rawFiles)) {
        throw new Error(`基线快照缺少 files 映射: ${baselinePath}`);
    }
    const entries = new Map();
    for (const key of Object.keys(rawFiles)) {
        const normalized = relativeFile(key);
        if (normalized !== key)
            throw new Error(`基线快照包含未规范化的路径 ${JSON.stringify(key)}`);
        const record = rawFiles[key];
        if (!record || typeof record !== "object" || Array.isArray(record)) {
            throw new Error(`基线快照文件记录无效 ${key}`);
        }
        const { sha256, exec_mask, executable } = record;
        if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256) ||
            typeof exec_mask !== "string" || !/^[01]{3}$/.test(exec_mask) ||
            typeof executable !== "boolean" || executable !== (exec_mask[0] === "1")) {
            throw new Error(`基线快照文件字段无效 ${key}`);
        }
        entries.set(key, { exec_mask, executable, sha256 });
    }
    if (entries.size === 0)
        throw new Error(`基线快照未包含任何文件: ${baselinePath}`);
    const expectedDigest = createHash("sha256").update(asciiJson(orderedRecords(entries))).digest("hex");
    if (expectedDigest !== digest.toLowerCase()) {
        throw new Error(`基线快照摘要自检不一致，文件可能已损坏或内容不匹配: ${baselinePath}`);
    }
    return { digest: digest.toLowerCase(), files: entries };
}
function asciiJson(value, indent) {
    // Escape UTF-16 units individually, including each half of a surrogate pair.
    return JSON.stringify(value, null, indent).replace(/[\x7f-\uffff]/g, unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0"));
}
const cliVersion = "1.0.0";
const usage = "用法: node snapshot.mjs [--expect DIGEST | --baseline SNAPSHOT.json] [--version] [--] [FILE ...]";
export function main(args, output = console) {
    try {
        const { values: { baseline, expect, help, version }, positionals } = parseArgs({
            args, allowPositionals: true,
            options: {
                baseline: { type: "string" },
                expect: { type: "string" },
                help: { type: "boolean", short: "h" },
                version: { type: "boolean", short: "v" },
            },
        });
        if (version) {
            if (help || baseline !== undefined || expect !== undefined || positionals.length > 0) {
                throw new Error("--version 不能与其他参数同时使用");
            }
            output.log(`maze ${cliVersion}`);
            return 0;
        }
        if (help) {
            output.log(usage +
                "\n对当前目录内指定文件计算可复查的内容摘要，或对照已有快照文件逐项核对变更。请列出 UTF-8 路径，不接受 U+FFFD，不递归扫描目录。\n退出码: 0 已记录或一致, 1 内容/权限/文件集变化, 2 参数或输入无法比较（不输出摘要）。");
            return 0;
        }
        if (baseline !== undefined && expect !== undefined) {
            throw new Error("--baseline 与 --expect 不能同时使用");
        }
        if (expect !== undefined && !/^[a-fA-F0-9]{64}$/.test(expect)) {
            throw new Error("--expect 需要 64 位十六进制摘要");
        }
        if (baseline !== undefined) {
            const base = parseBaselineFile(baseline);
            const targets = positionals.length > 0 ? positionals : existingBaselineTargets([...base.files.keys()]);
            const files = targets.length > 0 ? collect(targets) : orderedRecords([]);
            const digest = createHash("sha256").update(asciiJson(files)).digest("hex");
            const currentKeys = Object.keys(files);
            const currentSet = new Set(currentKeys);
            const added = currentKeys.filter((k) => !base.files.has(k)).sort();
            const removed = [...base.files.keys()].filter((k) => !currentSet.has(k)).sort();
            const modified = [];
            const mode_changed = [];
            for (const key of currentKeys) {
                const prev = base.files.get(key);
                const curr = files[key];
                if (!prev || !curr)
                    continue;
                if (prev.sha256 !== curr.sha256)
                    modified.push(key);
                if (prev.exec_mask !== curr.exec_mask)
                    mode_changed.push(key);
            }
            modified.sort();
            mode_changed.sort();
            const match = added.length === 0 && removed.length === 0 && modified.length === 0 && mode_changed.length === 0 &&
                digest === base.digest;
            const status = match ? "match" : "changed";
            output.log(asciiJson({ changes: { added, mode_changed, modified, removed }, digest, files, status }, 2));
            return status === "changed" ? 1 : 0;
        }
        if (!positionals.length)
            throw new Error("请明确列出输入文件");
        const files = collect(positionals);
        const digest = createHash("sha256").update(asciiJson(files)).digest("hex");
        const status = expect === undefined ? "recorded" : digest === expect.toLowerCase() ? "match" : "changed";
        output.log(asciiJson({ digest, files, status }, 2));
        return status === "changed" ? 1 : 0;
    }
    catch (error) {
        output.error(usage, "\n", error instanceof Error ? error.message : String(error));
        return 2;
    }
}
if (import.meta.main)
    process.exitCode = main(process.argv.slice(2));
