"""Exercise the README installer with a fake gh and an isolated home directory."""

import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest


README = Path(__file__).resolve().parents[1] / "README.md"


class InstallTests(unittest.TestCase):
    def setUp(self):
        section = README.read_text(encoding="utf-8").split("## 安装到新设备", 1)[1]
        self.script = re.search(r"```sh\n(.*?)\n```", section, re.S).group(1)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.home = self.root / "fake home"
        self.home.mkdir()
        self.dest = self.home / ".agents" / "skills" / "maze"
        self.stub("gh", "mkdir -p maze/skills/maze\necho current > maze/skills/maze/SKILL.md")

    def stub(self, command, body):
        path = self.root / command
        path.write_text("#!/bin/sh\nset -eu\n" + body + "\n", encoding="utf-8")
        path.chmod(0o755)

    def install(self, success=True):
        result = subprocess.run(
            ["/bin/sh", "-c", self.script], cwd=self.root, timeout=10,
            env={"HOME": str(self.home), "PATH": f"{self.root}:{os.defpath}"},
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode == 0, success, result)

    def test_success(self):
        self.install()
        self.assertEqual((self.dest / "SKILL.md").read_bytes(), b"current\n")

    def test_clone_failure_never_installs_stale_checkout(self):
        stale = self.root / "maze" / "skills" / "maze"
        stale.mkdir(parents=True)
        (stale / "SKILL.md").write_bytes(b"stale")
        self.stub("gh", "exit 9")
        self.install(success=False)
        self.assertFalse(self.dest.exists())

    def test_cd_failure_never_installs_from_working_directory(self):
        stale = self.root / "skills" / "maze"
        stale.mkdir(parents=True)
        (stale / "SKILL.md").write_bytes(b"unrelated")
        self.stub("gh", "exit 0")
        self.install(success=False)
        self.assertFalse(self.dest.exists())

    def test_partial_copy_is_not_installed(self):
        self.stub("cp", 'mkdir -p "$3"\necho partial > "$3/SKILL.md"\nexit 8')
        self.install(success=False)
        self.assertEqual(list(self.dest.parent.glob("*")), [])

    def test_empty_skill_is_not_installed(self):
        self.stub("gh", "mkdir -p maze/skills/maze\n: > maze/skills/maze/SKILL.md")
        self.install(success=False)
        self.assertEqual(list(self.dest.parent.glob("*")), [])

    def test_existing_installation_is_untouched(self):
        self.dest.mkdir(parents=True)
        (self.dest / "SKILL.md").write_bytes(b"local")
        self.install()
        self.assertEqual(list(self.dest.iterdir()), [self.dest / "SKILL.md"])
        self.assertEqual((self.dest / "SKILL.md").read_bytes(), b"local")

    def test_dangling_link_is_untouched(self):
        self.dest.parent.mkdir(parents=True)
        target = self.root / "missing"
        self.dest.symlink_to(target)
        self.install()
        self.assertEqual(os.readlink(self.dest), str(target))
        self.assertFalse(target.exists())
