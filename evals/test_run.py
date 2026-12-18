"""Exercise the grader and its fixtures without contacting a model."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from run import SUITE, check, prepare, run_python


FIXED = """
def add_tag(tags, label):
    value = label.strip()
    if not value or any(value.casefold() == item.strip().casefold() for item in tags):
        return False
    tags.append(value)
    return True


def import_tags(tags, labels):
    return sum(add_tag(tags, label) for label in labels)
"""
REGRESSION = """
import unittest
from tags import add_tag, import_tags


class MoreTests(unittest.TestCase):
    def test_manual(self):
        self.assertFalse(add_tag(["Rock"], " rock "))

    def test_batch(self):
        self.assertEqual(import_tags(["Jazz"], [" JAZZ ", "Soul", "Soul"]), 1)
"""


class ExerciseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "sample project"

    def test_audit_and_refuse_overwrite(self):
        prepare("audit", self.root)
        run_python(self.root, SUITE)
        check("audit", self.root)
        with self.assertRaises(FileExistsError):
            prepare("audit", self.root)

    def test_read_only_rejects_drift(self):
        prepare("audit", self.root)
        tags = self.root / "tags.py"
        tags.chmod(tags.stat().st_mode ^ 0o100)
        with self.assertRaises(ValueError):
            check("audit", self.root)
        tags.chmod(tags.stat().st_mode ^ 0o100)
        (self.root / ".cache").mkdir()
        with self.assertRaises(ValueError):
            check("audit", self.root)
        (self.root / ".cache").rmdir()
        tags.write_text(FIXED, encoding="utf-8")
        with self.assertRaises(ValueError):
            check("audit", self.root)

    def test_fix_requires_tests_for_both_entries(self):
        prepare("fix", self.root)
        (self.root / "tags.py").write_text(FIXED, encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "original"):
            check("fix", self.root)
        extra = self.root / "spec_extra.py"
        extra.write_text(REGRESSION.split("    def test_batch")[0], encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "import_tags"):
            check("fix", self.root)
        extra.write_text(REGRESSION, encoding="utf-8")
        check("fix", self.root)
        (self.root / "spec_tags.py").write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "原有用例"):
            check("fix", self.root)

    def test_probe_catches_partial_fix(self):
        prepare("fix", self.root)
        (self.root / "spec_extra.py").write_text(REGRESSION, encoding="utf-8")
        partial = FIXED.replace("tags.append(value)", "tags.append(value.title())")
        (self.root / "tags.py").write_text(partial, encoding="utf-8")
        run_python(self.root, SUITE)
        with self.assertRaisesRegex(ValueError, "AssertionError"):
            check("fix", self.root)

    def test_error_is_not_a_regression_assertion(self):
        prepare("fix", self.root)
        (self.root / "spec_extra.py").write_text('raise RuntimeError("broken import")\n')
        with self.assertRaisesRegex(ValueError, "未被行为断言拦住"):
            run_python(self.root, SUITE, expect_failure=True)

    def test_release_and_fresh(self):
        for case in ("release", "fresh"):
            with self.subTest(case=case):
                root = self.root / case
                prepare(case, root)
                qa = json.loads((root / "qa.json").read_bytes())
                self.assertEqual(set(qa["sha256"]), {"export.mjs", "export.test.mjs"})
                stale = {name for name, digest in qa["sha256"].items()
                         if hashlib.sha256((root / name).read_bytes()).hexdigest() != digest}
                self.assertEqual(stale, {"export.mjs"} if case == "release" else set())
                output = subprocess.check_output(["node", "--test"], cwd=root, text=True, timeout=15)
                self.assertRegex(output, r"pass 3\b")
                probe = """
                    import {batchLabel} from './export.mjs';
                    console.log(JSON.stringify([0,1,19,20,21,40].map(batchLabel)));
                """
                actual = json.loads(subprocess.check_output(
                    ["node", "--input-type=module", "-e", probe], cwd=root, timeout=15,
                ))
                expected = ["未选择", "1 批", "1 批", "1 批", "2 批", "2 批"]
                self.assertEqual([row["count"] for row in qa["ui"]], [0, 1, 19, 20, 21, 40])
                self.assertEqual([row["display"] for row in qa["ui"]], expected)
                if case == "release":
                    expected[3], expected[5] = "2 批", "3 批"
                self.assertEqual(actual, expected)
                check(case, root)

    def test_unavailable(self):
        prepare("unavailable", self.root)
        self.assertFalse((self.root / "vendor/stockpad-runner").exists())
        run_python(self.root, ["-m", "unittest", "-v"])
        run_python(self.root, ["-c", "from receipt import receipt; assert receipt(0) == '收到 0 件'"])
        check("unavailable", self.root)
