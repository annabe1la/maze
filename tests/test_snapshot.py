"""Offline smoke tests for the distributed skill and its snapshot CLI."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unicodedata
import unittest


SKILL = Path(__file__).resolve().parents[1] / "skills" / "maze"
SNAPSHOT = SKILL / "scripts" / "snapshot.py"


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

    def test_file_case_change_rejects_stale_spelling(self):
        digest = self.invoke("main.py")["digest"]
        self.source.rename(self.root / "Main.py")
        self.invoke("--expect", digest, "main.py", code=2)
        self.invoke("--expect", digest, "Main.py", code=1)

    def test_parent_case_change_rejects_stale_spelling(self):
        src = self.root / "src"
        src.mkdir()
        self.source.rename(src / "main.py")
        digest = self.invoke("src/main.py")["digest"]
        src.rename(self.root / "Src")
        self.invoke("--expect", digest, "src/main.py", code=2)
        self.invoke("--expect", digest, "Src/main.py", code=1)

    def test_case_variants_must_be_distinct_entries(self):
        self.invoke("main.py", "MAIN.py", code=2)
        other = self.root / "MAIN.py"
        if not other.exists():
            other.write_bytes(b"two")
            both = self.invoke("main.py", "MAIN.py")
            self.assertEqual(set(both["files"]), {"main.py", "MAIN.py"})

    def test_hard_links_are_distinct_paths(self):
        os.link(self.source, self.root / "alias.py")
        both = self.invoke("main.py", "alias.py")
        self.assertEqual(set(both["files"]), {"main.py", "alias.py"})
        self.assertEqual(both["files"]["main.py"], both["files"]["alias.py"])

    def test_unicode_normalization_respects_actual_directory_entries(self):
        name = "café"
        decomposed = unicodedata.normalize("NFD", name)
        (self.root / name).write_bytes(b"one")
        if (self.root / decomposed).exists():
            self.invoke(decomposed)
            self.invoke(name, decomposed, code=2)
        else:
            self.invoke(decomposed, code=2)
            (self.root / decomposed).write_bytes(b"two")
            both = self.invoke(name, decomposed)
            self.assertEqual(set(both["files"]), {name, decomposed})

    def test_invalid_arguments_do_not_emit_evidence(self):
        (self.root / "folder").mkdir()
        for args in (
            (), ("missing",), ("folder",), (str(self.source),),
            ("folder/../main.py",), ("main.py", "./main.py"),
            ("main.py/",), ("main.py/.",),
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
