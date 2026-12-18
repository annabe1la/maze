"""Deterministic changes between snapshot reads, with no timing assumptions."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "skills" / "maze" / "scripts" / "snapshot.py"
snapshot = runpy.run_path(str(SCRIPT))["main"]


class SnapshotConsistencyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(temp.name)
        self.first, self.second = Path("first"), Path("second")
        self.first.write_bytes(b"one")
        self.second.write_bytes(b"two")

    def invoke(self, *options, code=0):
        out, err = StringIO(), StringIO()
        argv = [str(SCRIPT), *options, "--", str(self.first), str(self.second)]
        with patch.object(sys, "argv", argv), redirect_stdout(out), redirect_stderr(err):
            try:
                actual = snapshot()
            except SystemExit as error:
                actual = error.code
        self.assertEqual(actual, code, err.getvalue())
        if code == 2:
            self.assertEqual(out.getvalue(), "")
            self.assertTrue(err.getvalue())
            return
        return json.loads(out.getvalue())

    def assert_mutation_rejected(self, trigger, mutate):
        baseline = self.invoke()["digest"]
        original = Path.open

        def open_file(path, mode="r", *args, **kwargs):
            if path == trigger and mode == "rb":
                mutate()
            return original(path, mode, *args, **kwargs)

        with patch.object(Path, "open", open_file):
            self.invoke("--expect", baseline, code=2)

    def test_earlier_file_changed_while_opening_second(self):
        self.assert_mutation_rejected(self.second, lambda: self.first.write_bytes(b"edited"))

    def test_earlier_file_removed_while_opening_second(self):
        self.assert_mutation_rejected(self.second, self.first.unlink)

    def test_earlier_parent_case_changed_while_opening_second(self):
        parent = Path("src")
        parent.mkdir()
        self.first = self.first.rename(parent / "first")
        self.assert_mutation_rejected(self.second, lambda: parent.rename("Src"))

    def test_later_file_changed_while_opening_first(self):
        self.assert_mutation_rejected(self.first, lambda: self.second.write_bytes(b"edited"))

    def test_unchanged_files_match(self):
        baseline = self.invoke()
        check = self.invoke("--expect", baseline["digest"])
        self.assertEqual(check["status"], "match")
        self.assertEqual(check["files"], baseline["files"])

    @unittest.skipUnless(os.name == "posix", "requires POSIX execute bits")
    def test_execute_bits_are_distinct(self):
        self.first.chmod(0o755)
        baseline = self.invoke()
        for mode, mask, owner in ((0o655, "011", False), (0o745, "101", True), (0o754, "110", True)):
            with self.subTest(mode=oct(mode)):
                self.first.chmod(mode)
                changed = self.invoke("--expect", baseline["digest"], code=1)
                self.assertNotEqual(changed["digest"], baseline["digest"])
                record = changed["files"]["first"]
                self.assertEqual(record["sha256"], baseline["files"]["first"]["sha256"])
                self.assertEqual(record["exec_mask"], mask)
                self.assertIs(record["executable"], owner)
