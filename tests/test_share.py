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
