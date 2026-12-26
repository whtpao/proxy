"""Offline regressions for changes that can pass basic format/count checks."""
import unittest
from pathlib import Path

from rule_guard import SERVICES, check_netflix, check_upstream


class GuardTest(unittest.TestCase):
    def test_accepted_overlaps(self):
        for key, domains in (("microsoft", {"github.com", "githubusercontent.com", "microsoft.com"}),
                             ("google", {"google.com", "youtube.com"}),
                             ("proxy", {"github.com", "apple.com"})):
            rules = {"+." + host for host in domains}
            check_upstream(key, rules, rules)

    def test_one_changed_domain(self):
        old = {"+.example.org", "+.example.net"}
        for key, item in (("ads", "+.GITHUB.com"), ("ads", "api.openai.com"),
                          ("private", "+.other.org"), ("ads", "+.com"),
                          ("steam-cn", "+.chatgpt.com"), ("ai", "github.com")):
            with self.subTest(key=key, item=item), self.assertRaises(ValueError):
                check_upstream(key, {"+.example.org", item}, old)
        check_upstream("ads", {"notgithub.com", "+.google.com.example.net"}, old)

    def test_lost_service_subdomain(self):
        old = {"+." + host for host in SERVICES["github"]}
        new = old - {"+.api.github.com", "+.github.com"} | {"github.com"}
        with self.assertRaisesRegex(ValueError, "api.github.com"):
            check_upstream("github", new, old)

    def test_network_coverage(self):
        old = {"8.8.8.0/24", "2001:4860::/32"}
        check_upstream("direct-ip", old, old)
        for item in ("0.0.0.0/0", "::/0", "10.10.0.0/16", "8.0.0.0/8",
                     "8.8.0.0/16", "2001::/16"):
            with self.subTest(item=item), self.assertRaises(ValueError):
                check_upstream("direct-ip", old | {item}, old)
        lan = {"10.0.0.0/8", "fc00::/7"}
        check_upstream("private-ip", lan, lan)
        with self.assertRaisesRegex(ValueError, "additional direct"):
            check_upstream("private-ip", lan | {"8.8.8.0/24"}, lan)

    def test_netflix_supplement(self):
        data = Path("shadowrocket/netflix/netflix.list").read_bytes()
        check_netflix(data, data)
        for line in (b"DOMAIN-SUFFIX,github.com", b"IP-CIDR,0.0.0.0/0,no-resolve",
                     b"DOMAIN,example.org,DIRECT"):
            with self.subTest(line=line), self.assertRaises(ValueError):
                check_netflix(data + line + b"\n", data)


if __name__ == "__main__":
    unittest.main()
