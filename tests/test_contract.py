"""Offline checks for maze's fixed metadata layout and essential instructions.

The package uses one-line JSON strings for quoted YAML values. This deliberately
checks that convention, not general YAML or the behaviour of a language model.
"""
import json
from pathlib import Path
import re
import shutil
import tempfile
import unittest


SKILL = Path(__file__).resolve().parents[1] / "skills" / "maze"
RESOURCES = {
    "scripts/snapshot.py", "references/verification.md", "assets/correction.md",
    "assets/feature-map.md", "assets/AGENTS.example.md", "assets/pull_request_template.md",
}
MODES = {
    "体检": "只给了 Skill 名时，先做只读检查。",
    "纠错或实现": "在指定范围内做到可验证的改动。",
    "建立验证路径": "先覆盖一条真实的用户路径和一个能暴露缺陷的边界。",
    "验收": "仅评估，不自动合并或发布。",
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def quoted(value, field):
    try:
        text = json.loads(value)
    except ValueError as error:
        raise ValueError(field) from error
    require(isinstance(text, str) and text.strip() and value.startswith('"'), field)
    return text


def validate(skill):
    require(skill.name == "maze", "directory")
    doc = (skill / "SKILL.md").read_text(encoding="utf-8")
    header = re.match(
        r'---\nname: maze\ndescription: (.+)\nmetadata:\n  version: "\d+\.\d+"\n---\n',
        doc,
    )
    require(header, "frontmatter")
    description = quoted(header[1], "description")
    require(len(description) <= 1024 and not set("<>") & set(description), "description")
    interface = (skill / "agents/openai.yaml").read_text(encoding="utf-8")
    fields = re.fullmatch(
        r'interface:\n  display_name: "maze"\n  short_description: (.+)\n  default_prompt: (.+)\n?',
        interface,
    )
    require(fields, "interface")
    require(25 <= len(quoted(fields[1], "short_description")) <= 64, "short_description")
    prompt = quoted(fields[2], "default_prompt")
    require(re.search(r"\$maze(?![A-Za-z0-9_-])", prompt), "default_prompt")

    body = doc[header.end():]
    for name, rule in MODES.items():
        rows = [line for line in body.splitlines() if line.startswith(f"- **{name}**。")]
        require(len(rows) == 1 and rule in rows[0], name)
    links = set(re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", body))
    require(RESOURCES <= links, f"missing links {RESOURCES - links}")
    for link in links:
        if "://" not in link:
            target = skill / link
            require(not Path(link).is_absolute() and skill.resolve() in target.resolve().parents, link)
            require(target.is_file() and target.stat().st_size, link)
    for path in skill.rglob("*"):
        require(not path.is_symlink(), f"symlink {path}")


class ContractTests(unittest.TestCase):
    def test_distributed_skill(self):
        validate(SKILL)

    def test_reject_damaged_copies(self):
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "maze"
            shutil.copytree(SKILL, copy)
            validate(copy)
            doc = copy / "SKILL.md"
            text = doc.read_text(encoding="utf-8")
            mutations = [
                ("frontmatter", re.sub(r"(?m)^description: .*\n", "", text)),
                ("description", re.sub(r"(?m)^description: .*", 'description: " "', text)),
                ("description", text.replace('description: "', 'description: ["')),
                ("体检", re.sub(r"(?m)^- \*\*.*$", "", text)),
                ("体检", text.replace("先做只读检查", "先直接改写文件")),
                ("验收", text.replace("不自动合并或发布", "自动合并或发布")),
                ("missing links", text.replace("assets/correction.md", "assets/feature-map.md")),
            ]
            for reason, mutated in mutations:
                with self.subTest(reason=reason):
                    self.assertNotEqual(text, mutated)
                    doc.write_text(mutated, encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, reason):
                        validate(copy)
            doc.write_text(text, encoding="utf-8")
            ui = copy / "agents/openai.yaml"
            ui.write_text(ui.read_text(encoding="utf-8").replace("$maze", "$maze-old"), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "default_prompt"):
                validate(copy)
