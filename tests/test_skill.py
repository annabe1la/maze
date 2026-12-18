"""Offline smoke tests for the distributed skill and its snapshot CLI."""

import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest


SKILL = Path(__file__).resolve().parents[1] / "skills" / "maze"
SNAPSHOT = SKILL / "scripts" / "snapshot.py"


class SkillTests(unittest.TestCase):
    def test_invocation_matches_skill_directory(self):
        doc = (SKILL / "SKILL.md").read_text(encoding="utf-8")
        metadata = (SKILL / "agents" / "openai.yaml").read_text(encoding="utf-8")
        name = re.escape(SKILL.name)
        self.assertTrue(doc.startswith("---\n"))
        self.assertRegex(doc.split("---\n", 2)[1], rf'(?m)^name: *"?{name}"? *$')
        self.assertRegex(metadata, rf'(?m)^ +display_name: *"{name}" *$')
        self.assertRegex(metadata, rf'(?m)^ +default_prompt: .*?\${name}(?![a-zA-Z0-9_-])')

    def test_relative_links_resolve_inside_skill(self):
        text = (SKILL / "SKILL.md").read_text(encoding="utf-8")
        links = re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", text)
        self.assertIn("scripts/snapshot.py", links)
        for link in links:
            if "://" in link:
                continue
            with self.subTest(link=link):
                target = (SKILL / link).resolve()
                self.assertIn(SKILL.resolve(), target.parents)
                self.assertTrue(target.is_file(), link)


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.root / "main.py"
        self.source.write_bytes(b"print(1)\n")
        (self.root / "测试 sample").write_bytes(b"one")

    def invoke(self, *args, code=0):
        result = subprocess.run(
            [sys.executable, "-B", str(SNAPSHOT), *args],
            cwd=self.root,
            capture_output=True,
            timeout=10,
        )
        self.assertEqual(result.returncode, code, result.stderr)
        if code == 2:
            self.assertTrue(result.stderr)
            self.assertFalse(result.stdout)
            return
        return json.loads(result.stdout)

    def test_same_inputs_match_regardless_of_order(self):
        record = self.invoke("main.py", "测试 sample")
        self.assertEqual(record["status"], "recorded")
        expected = hashlib.sha256(self.source.read_bytes()).hexdigest()
        self.assertEqual(record["files"]["main.py"]["sha256"], expected)
        check = self.invoke("--expect", record["digest"], "测试 sample", "./main.py")
        self.assertEqual(check["status"], "match")
        self.assertEqual(check["digest"], record["digest"])
        self.assertEqual({p.name for p in self.root.iterdir()}, {"main.py", "测试 sample"})

    def test_edit_invalidates_previous_evidence(self):
        digest = self.invoke("main.py")["digest"]
        self.source.write_bytes(b"print(2)\n")
        result = self.invoke("--expect", digest, "main.py", code=1)
        self.assertEqual(result["status"], "changed")
        self.assertNotEqual(result["digest"], digest)

    def test_renaming_same_content_changes_digest(self):
        digest = self.invoke("main.py")["digest"]
        self.source.rename(self.root / "moved.py")
        result = self.invoke("--expect", digest, "moved.py", code=1)
        self.assertEqual(result["status"], "changed")

    def test_invalid_arguments_do_not_emit_evidence(self):
        (self.root / "folder").mkdir()
        for args in (
            (), ("missing",), ("folder",), (str(self.source),),
            ("folder/../main.py",), ("main.py", "./main.py"),
            ("--expect", "invalid", "main.py"),
        ):
            with self.subTest(args=args):
                self.invoke(*args, code=2)

    def test_symlink_rejected(self):
        link = self.root / "alias"
        try:
            link.symlink_to(self.source)
        except (OSError, NotImplementedError) as error:
            self.skipTest(str(error))
        self.invoke("alias", code=2)


if __name__ == "__main__":
    unittest.main()
