"""Share a single installed maze skill with other local clients on macOS/Linux."""
import argparse
import os
from pathlib import Path
import sys


# Only link clients with an existing configuration directory. Clients that
# already use ~/.agents/skills need no additional setup.
CLIENTS = {
    "Claude Code": ".claude/skills",
    "Antigravity": ".gemini/config/skills",
    "Antigravity IDE": ".gemini/antigravity-ide/skills",
    "Antigravity (legacy)": ".gemini/antigravity/skills",
    "Cursor": ".cursor/skills",
    "Windsurf": ".codeium/windsurf/skills",
    "Trae": ".trae/skills",
}
GEMINI = '''description = "用 maze 体检工程、修复复发问题或复核验收证据"
prompt = """
先读取 ~/.agents/skills/maze/SKILL.md 并按其中的流程执行。相对资源路径以该文件所在目录为准。
若无法读取，说明限制并停止。没有具体任务时仅做只读体检。用户任务如下。
{{args}}
"""
'''


def follows_master(target, source):
    # A client may already use the shared skills directory itself.
    if target == source.parent.resolve() / source.name:
        return True
    if not target.is_symlink():
        return False
    # A direct link to today's version would break on the next master switch.
    destination = Path(os.path.abspath(target.parent / os.readlink(target)))
    return destination == source and target.resolve() == source.resolve()


def ensure(target, source, check):
    if target.is_symlink() or target.exists():
        if source is None:
            ok = not target.is_symlink() and target.is_file() and target.read_bytes() == GEMINI.encode()
        else:
            ok = follows_master(target, source) and (target / "SKILL.md").is_file()
        if not ok:
            raise ValueError(f"已保留有冲突的条目 {target}")
        return "已就绪"
    if check:
        raise ValueError(f"缺少入口 {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    if source is None:
        with target.open("x", encoding="utf-8") as file:
            file.write(GEMINI)
    else:
        target.symlink_to(os.path.relpath(source, target.parent), target_is_directory=True)
    return "已创建"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="只读检查，缺失或冲突时返回非零")
    parser.add_argument("--gemini-command", action="store_true", help="为旧版 Gemini CLI 增加 /maze 命令")
    args = parser.parse_args()
    home = Path.home().resolve()
    source = home / ".agents/skills/maze"
    if not (source / "SKILL.md").is_file() or not (source / "SKILL.md").stat().st_size:
        parser.error("请先安装 ~/.agents/skills/maze/SKILL.md")
    print("共享目录", source)
    seen = set()
    errors = 0
    entries = [(name, home / folder, source) for name, folder in CLIENTS.items()]
    if args.gemini_command:
        entries.append(("Gemini CLI", home / ".gemini/commands", None))
    for name, folder, origin in entries:
        try:
            if origin and not os.path.lexists(folder.parent):
                continue
            for path in (folder.parent, folder):
                if os.path.lexists(path) and not path.is_dir():
                    raise ValueError(f"不是有效目录 {path}")
            directory = folder.resolve()
            if home not in directory.parents:
                raise ValueError(f"跳过个人目录以外的路径 {folder}")
            target = directory / ("maze" if origin else "maze.toml")
            if target in seen:
                continue
            seen.add(target)
            print(name, ensure(target, origin, args.check), target)
        except (OSError, RuntimeError, ValueError) as error:
            print(name, error, file=sys.stderr)
            errors += 1
    return int(errors > 0)


if __name__ == "__main__":
    sys.exit(main())
