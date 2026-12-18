"""Share maze without touching any installed agent or relying on an account."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


class ShareTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve() / "fake home"
        self.source = self.home / ".agents/skills/maze"
        shutil.copytree(ROOT / "skills/maze", self.source)
        self.claude = self.home / ".claude/skills/maze"
        self.claude.parent.parent.mkdir()
        self.command = self.home / ".gemini/commands/maze.toml"

    def share(self, *args, success=True):
        result = subprocess.run(
            [sys.executable, "-B", str(ROOT / "scripts/share.py"), *args],
            env={"HOME": str(self.home), "PATH": os.defpath}, cwd=self.home,
            capture_output=True, text=True, timeout=10,
        )
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return result.stderr

    def test_shared_source_and_aliases(self):
        folders = [".gemini/config", ".gemini/antigravity-ide", ".cursor", ".trae", ".codeium/windsurf"]
        for folder in folders:
            (self.home / folder).mkdir(parents=True)
        old = self.home / ".gemini/antigravity/skills"
        old.parent.mkdir()
        old.symlink_to("../config/skills", target_is_directory=True)
        self.share("--check", success=False)
        self.assertFalse(self.claude.parent.exists())
        self.share()
        self.share()
        self.share("--check")
        self.assertFalse(self.command.exists())
        for path in [self.claude, old / "maze", *(self.home / f / "skills/maze" for f in folders)]:
            self.assertTrue(path.is_symlink())
            for resource in ("SKILL.md", "references/verification.md", "scripts/snapshot.py"):
                self.assertTrue((path / resource).samefile(self.source / resource))

    def test_missing_source(self):
        (self.source / "SKILL.md").unlink()
        self.share(success=False)
        self.assertFalse(self.claude.parent.exists())

    def test_client_follows_master_across_upgrades(self):
        first = self.home.parent / "version 1"
        second = self.home.parent / "version 2"
        self.source.rename(first)
        shutil.copytree(first, second)
        self.source.symlink_to(first, target_is_directory=True)
        self.share()
        self.share("--check")
        self.assertTrue(self.claude.samefile(first))
        self.source.unlink()
        self.source.symlink_to(second, target_is_directory=True)
        self.assertTrue(self.claude.samefile(second))
        self.share("--check")
        self.source.unlink()
        shutil.copytree(second, self.source)
        self.assertTrue(self.claude.samefile(self.source))
        self.share("--check")

    def test_pinned_client_link_is_reported_and_preserved(self):
        version = self.home.parent / "version 1"
        self.source.rename(version)
        self.source.symlink_to(version, target_is_directory=True)
        self.claude.parent.mkdir()
        self.claude.symlink_to(version, target_is_directory=True)
        for args in (("--check",), ()):
            self.assertIn("冲突", self.share(*args, success=False))
            self.assertEqual(os.readlink(self.claude), str(version))

    def test_clients_sharing_the_master_folder(self):
        self.claude.parent.symlink_to(self.source.parent, target_is_directory=True)
        self.share("--check")
        self.share()
        self.assertFalse(self.source.is_symlink())

    def test_command_and_skill_in_same_directory(self):
        self.share()
        self.command.parent.parent.mkdir()
        self.command.parent.symlink_to(self.claude.parent, target_is_directory=True)
        self.share("--gemini-command", "--check", success=False)
        self.assertFalse(self.command.exists())
        self.share("--gemini-command")
        self.assertTrue(self.command.is_file())
        self.assertTrue(self.claude.samefile(self.source))
        self.share("--gemini-command", "--check")

    def test_client_folder_outside_home(self):
        outside = self.home.parent / "other skills"
        outside.mkdir()
        self.claude.parent.symlink_to(outside, target_is_directory=True)
        for args in (("--check",), ()):
            self.assertIn("个人目录以外", self.share(*args, success=False))
            self.assertEqual(list(outside.iterdir()), [])

    def test_client_folder_is_file(self):
        self.claude.parent.write_bytes(b"personal")
        cursor = self.home / ".cursor"
        cursor.write_bytes(b"client config")
        for args in (("--check",), ()):
            error = self.share(*args, success=False)
            self.assertIn(f"目录 {self.claude.parent}", error)
            self.assertIn(f"目录 {cursor}", error)
            self.assertEqual(self.claude.parent.read_bytes(), b"personal")
            self.assertEqual(cursor.read_bytes(), b"client config")

    def test_dangling_client_folder_is_preserved(self):
        missing = self.home / "missing"
        self.claude.parent.symlink_to(missing, target_is_directory=True)
        for args in (("--check",), ()):
            self.share(*args, success=False)
            self.assertFalse(missing.exists())
            self.assertEqual(os.readlink(self.claude.parent), str(missing))

    def test_no_clobber(self):
        self.claude.parent.mkdir()
        self.claude.symlink_to("missing")
        self.share(success=False)
        self.assertEqual(os.readlink(self.claude), "missing")
        self.claude.unlink()
        self.claude.mkdir()
        (self.claude / "SKILL.md").write_bytes(b"private")
        self.share(success=False)
        self.assertEqual((self.claude / "SKILL.md").read_bytes(), b"private")

    def test_legacy_command_opt_in(self):
        self.share("--gemini-command")
        self.share("--gemini-command", "--check")
        text = self.command.read_text(encoding="utf-8")
        self.assertIn("~/.agents/skills/maze/SKILL.md", text)
        self.assertEqual(text.count("{{args}}"), 1)
        self.assertNotIn("!{", text)
        self.command.write_bytes(b"personal")
        self.share("--gemini-command", success=False)
        self.assertEqual(self.command.read_bytes(), b"personal")
