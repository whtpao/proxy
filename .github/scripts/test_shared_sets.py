"""Check the files staged for publication, independently of the renderer."""
from ipaddress import ip_network
import unittest

from custom_rules import TARGETS
from shadowrocket import ROOT, decode


def clash(key):
    return decode((ROOT / "clash/mrs" / (TARGETS[key] + ".mrs")).read_bytes(), key)


def rocket(path):
    return (ROOT / "shadowrocket" / path).read_text(encoding="ascii").splitlines()


class SharedSetsTest(unittest.TestCase):
    def test_general_domains(self):
        for key, required in (
            ("direct", {".cn", ".baidu.com", ".qq.com"}),
            ("proxy", {".google.com", ".github.com"}),
        ):
            with self.subTest(key=key):
                lines = rocket(f"domains/{key}.txt")
                self.assertTrue(required.issubset(lines))
                # A bare name is exact. A leading dot must round-trip to +.
                actual = {"+" + line if line.startswith(".") else line for line in lines}
                self.assertEqual(len(lines), len(actual))
                self.assertEqual(actual, clash(key))

    def test_private_and_cn_ip(self):
        for name, key in (("private", "private-ip"), ("cn-ip", "direct-ip")):
            with self.subTest(name=name):
                domains, nets = set(), set()
                for line in rocket(f"rules/{name}.list"):
                    if line.startswith("#"):
                        continue
                    kind, value, *options = line.split(",")
                    if kind == "IP-CIDR":
                        self.assertEqual(options, ["no-resolve"])
                        nets.add(ip_network(value))
                    else:
                        self.assertIn(kind, {"DOMAIN", "DOMAIN-SUFFIX"})
                        self.assertFalse(options)
                        domains.add(("+." if kind == "DOMAIN-SUFFIX" else "") + value)
                self.assertEqual(domains, clash("private") if name == "private" else set())
                self.assertEqual({net.version for net in nets}, {4, 6})
                self.assertEqual(nets, {ip_network(value) for value in clash(key)})


if __name__ == "__main__":
    unittest.main()
