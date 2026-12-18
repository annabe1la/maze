"""Compare explicit project inputs without writing files or executing project code."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys


def checked_stat(path):
    current = Path(".")
    for part in path.parts:
        current = current / part
        if current.is_symlink() or getattr(current, "is_junction", lambda: False)():
            raise ValueError(f"不接受链接路径 {path}")
    info = path.stat()
    if not stat.S_ISREG(info.st_mode):
        raise ValueError(f"只支持普通文件 {path}")
    return info


def identity(s):
    return s.st_dev, s.st_ino, s.st_mode, s.st_size, s.st_mtime_ns, s.st_ctime_ns


def verify(path, expected, info):
    if identity(info) != expected:
        raise ValueError(f"读取期间文件有变化，请重试 {path}")


def file_record(path, expected):
    before = checked_stat(path)
    verify(path, expected, before)
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
        verify(path, expected, os.fstat(stream.fileno()))
    verify(path, expected, checked_stat(path))
    return {
        "sha256": sha.hexdigest(),
        "exec_mask": f"{before.st_mode & 0o111:03o}",
        "executable": bool(before.st_mode & stat.S_IXUSR),
    }


def collect(paths):
    # Check the whole set on both sides of the content reads.
    baseline = {}
    for raw in paths:
        path = Path(raw)
        if path.anchor or not path.parts or ".." in path.parts:
            raise ValueError(f"请提供工作目录内的相对文件路径 {raw!r}")
        if path in baseline:
            raise ValueError(f"重复输入 {path}")
        baseline[path] = identity(checked_stat(path))
    records = {path.as_posix(): file_record(path, expected) for path, expected in baseline.items()}
    for path, expected in baseline.items():
        verify(path, expected, checked_stat(path))
    return records


def main():
    parser = argparse.ArgumentParser(description="对当前目录内指定文件计算可复查的内容摘要。")
    parser.add_argument("--expect", help="上次输出的整体 digest，64 位十六进制")
    parser.add_argument("paths", nargs="+", help="明确列出输入文件，不递归扫描目录")
    args = parser.parse_args()
    if args.expect is not None and not re.fullmatch(r"[a-fA-F0-9]{64}", args.expect):
        parser.error("--expect 需要 64 位十六进制摘要")
    try:
        records = collect(args.paths)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    data = json.dumps(records, sort_keys=True, separators=(",", ":")).encode("ascii")
    digest = hashlib.sha256(data).hexdigest()
    status = "recorded" if args.expect is None else ("match" if digest == args.expect.lower() else "changed")
    print(json.dumps({"status": status, "digest": digest, "files": records}, sort_keys=True, indent=2))
    return int(status == "changed")


if __name__ == "__main__":
    sys.exit(main())
