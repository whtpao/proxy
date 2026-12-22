"""Exercise priority routing inputs and the release compiler without network access."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from custom_rules import TARGETS, merge, priority_files


class PriorityFilesTest(unittest.TestCase):
    def test_coverage_and_removal(self):
        empty = priority_files({})
        self.assertEqual(len(empty), 21)
        for key in (*TARGETS, "exclude-ads"):
            item = "192.0.2.0/24" if key.endswith("-ip") else "one.example.com"
            outputs = priority_files({key: {item}})
            self.assertEqual(outputs.keys(), empty.keys())
            dest = {"private": "direct", "steam-cn": "direct", "games-cn": "direct",
                    "private-ip": "direct-ip"}.get(key, key)
            self.assertIn(item.encode(), outputs[dest + ".txt"].splitlines())
            self.assertNotIn(item.encode(), empty[dest + ".txt"].splitlines())
            if key in ("ai", "google", "youtube", "telegram", "facebook", "instagram",
                       "twitter", "disney", "tiktok", "proxy"):
                self.assertIn(item.encode(), outputs["overseas.txt"].splitlines())

    def test_exact_host_under_public_suffix(self):
        custom = {"proxy": {"example.org", "video.example.net"}}
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "input.txt").write_text("+.example.org\n+.example.net\n")
            subprocess.run([os.environ.get("MIHOMO", "mihomo"), "convert-ruleset",
                            "domain", "text", "input.txt", "base.mrs"], cwd=folder, check=True)
            original = (folder / "base.mrs").read_bytes()
            merged = merge(original, "proxy", custom)
            self.assertEqual(merge(merged, "proxy", custom), merged)
            self.assertEqual(merge(original, "proxy", {}), original)
        lines = priority_files(custom)["overseas.txt"].splitlines()
        self.assertIn(b"example.org", lines)
        self.assertNotIn(b"+.example.org", lines)
        self.assertIn(b"video.example.net", lines)


if __name__ == "__main__":
    unittest.main()
