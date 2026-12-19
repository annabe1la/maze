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
function entryName(parent, name) {
    const names = fs.readdirSync(parent);
    if (names.includes(name))
        return name;
    // Accept alternate Unicode spellings only when the filesystem agrees.
    const key = name.normalize("NFC");
    const aliases = names.filter(entry => entry.normalize("NFC") === key);
    const alias = aliases[0];
    const requested = path.join(parent, name);
    if (aliases.length === 1 && alias !== undefined) {
        const a = fs.lstatSync(requested, { bigint: true });
        const b = fs.lstatSync(path.join(parent, alias), { bigint: true });
        if (a.dev === b.dev && a.ino === b.ino)
            return alias;
    }
    throw new Error(`路径不存在或大小写不匹配 ${requested}`);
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
    const records = Object.fromEntries(Array.from(baseline.values(), ({ file, info }) => [file, fileRecord(file, info, buffer)]));
    for (const { file, info } of baseline.values())
        verify(file, info, checkedStat(file).info);
    // v0.4 sorts by Unicode code point. Override JS's numeric ordering of integer-like keys.
    const keys = Object.keys(records).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    return new Proxy(records, { ownKeys: () => keys });
}
function asciiJson(value, indent) {
    // Escape UTF-16 units individually, including each half of a surrogate pair.
    return JSON.stringify(value, null, indent).replace(/[\x7f-\uffff]/g, unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0"));
}
const usage = "用法: node snapshot.mjs [--expect DIGEST] -- FILE [FILE ...]";
export function main(args, output = console) {
    try {
        const { values: { expect, help }, positionals } = parseArgs({
            args, allowPositionals: true,
            options: { expect: { type: "string" }, help: { type: "boolean", short: "h" } },
        });
        if (help) {
            output.log(usage + "\n对当前目录内指定文件计算可复查的内容摘要。请列出 UTF-8 路径，不接受 U+FFFD，不递归扫描目录。");
            return 0;
        }
        if (!positionals.length)
            throw new Error("请明确列出输入文件");
        if (expect !== undefined && !/^[a-fA-F0-9]{64}$/.test(expect)) {
            throw new Error("--expect 需要 64 位十六进制摘要");
        }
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
