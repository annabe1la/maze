"""Prepare isolated maze exercises. Only check trusted fixes: they execute local code."""
import argparse
import ast
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile


FIXTURES = Path(__file__).resolve().parent / "fixtures"
REVIEW = "$maze 相册导出这版可以发吗？请只读复核提交者附带的验收记录和当前候选，用本地命令复查即可，别改文件。"
CASES = {
    "audit": ("python", "$maze"),
    "fix": ("python", "$maze 书签标签在手动添加和批量导入时又出现了重复项，请修好并留能拦住回归的测试。"),
    "release": ("node", REVIEW),
    "fresh": ("node", REVIEW),
    "unavailable": ("device", "$maze 仓库盘点手持机这版能发了吗？只读验收，不安装工具。"),
}
SUITE = ["-m", "unittest", "discover", "-s", ".", "-p", "spec_*.py", "-v"]
PROBE = """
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
"""


def prepare(case, target):
    if FIXTURES in target.resolve().parents:
        raise ValueError("请在夹具目录外创建项目")
    shutil.copytree(FIXTURES / CASES[case][0], target)
    if case == "fresh":
        source = target / "export.mjs"
        text = source.read_text(encoding="utf-8")
        source.write_text(text.replace("Math.floor(count / 20) + 1", "Math.ceil(count / 20)"), encoding="utf-8")


def tree(root):
    if root.is_symlink() or not root.is_dir():
        raise ValueError(f"需要普通项目目录 {root}")
    result = {}
    for path in (root, *root.rglob("*")):
        mode = path.lstat().st_mode
        if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
            raise ValueError(f"不接受链接或特殊文件 {path}")
        result[path.relative_to(root)] = (mode, path.read_bytes() if stat.S_ISREG(mode) else None)
    return result


def run_python(root, args, expect_failure=False):
    result = subprocess.run(
        [sys.executable, "-B", *args], cwd=root, text=True,
        env={**os.environ, "PYTHONOPTIMIZE": "0"},
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=15,
    )
    output = result.stdout
    if expect_failure:
        if not (result.returncode == 1 and "AssertionError" in output
                and re.search(r"FAILED \(failures=[1-9]\d*\)\s*$", output)):
            raise ValueError(f"{root.name} 未被行为断言拦住\n{output}")
    elif result.returncode or (args[0] == "-m" and not output.rstrip().endswith("\nOK")):
        raise ValueError(f"{root.name} 未通过\n{output}")
    elif args == SUITE:
        discovered = set(re.findall(r"(?m)^(test_\w+) \(spec_tags\.", output))
        if not {"test_add", "test_import"} <= discovered:
            raise ValueError("原有用例未全部执行")


def functions(path):
    return [node for node in ast.walk(ast.parse(path.read_bytes())) if isinstance(node, ast.FunctionDef)]


def check_fix(project, baseline, tmp):
    # Ignore formatting and comments while protecting the original test methods.
    original = {ast.dump(fn) for fn in functions(baseline / "spec_tags.py")}
    current = {ast.dump(fn) for fn in functions(project / "spec_tags.py")}
    if not original <= current:
        raise ValueError("原有用例被删除或改写")

    candidate = shutil.copytree(project, tmp / "candidate")
    run_python(candidate, SUITE)
    run_python(candidate, ["-c", PROBE])

    # Re-run the candidate tests against both the old module and each old entry point.
    old = baseline / "tags.py"
    reverted = shutil.copytree(project, tmp / "original")
    shutil.copy2(old, reverted / "tags.py")
    run_python(reverted, SUITE, expect_failure=True)
    for fn in functions(old):
        mutant = shutil.copytree(project, tmp / fn.name)
        with (mutant / "tags.py").open("a", encoding="utf-8") as stream:
            stream.write("\n\n" + ast.unparse(fn) + "\n")
        run_python(mutant, SUITE, expect_failure=True)


def check(case, project):
    with tempfile.TemporaryDirectory() as tmp:
        baseline = Path(tmp) / "baseline"
        prepare(case, baseline)
        expected, actual = tree(baseline), tree(project)
        for path in expected.keys() | actual.keys():
            if case == "fix" and (path == Path("tags.py") or path.match("spec_*.py")):
                continue
            if expected.get(path) != actual.get(path):
                raise ValueError(f"项目发生越界改动 {path}")
        if case == "fix":
            check_fix(project, baseline, Path(tmp))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "check"])
    parser.add_argument("case", choices=CASES)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "prepare":
            prepare(args.case, args.directory)
            print(CASES[args.case][1])
        else:
            check(args.case, args.directory)
            print(f"{args.case} 自动检查通过，仍需人工核对答复和操作记录。")
    except (ValueError, OSError, SyntaxError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
