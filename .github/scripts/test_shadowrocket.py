"""Offline checks for the generated Shadowrocket profile and its first matches."""
from ipaddress import ip_address, ip_network
import unittest
from unittest.mock import patch

from custom_rules import TARGETS, priority_groups
import shadowrocket as sr


def match(host, rules, resolved=None):
    """Simulate domain and no-resolve IP rules, without DNS or device data."""
    try:
        address = ip_address(host)
    except ValueError:
        address = None
    for line in rules:
        if line.startswith("FINAL,"):
            return line.split(",")[1]
        kind, value, policy, *options = line.split(",")
        if kind == "DOMAIN" and host == value:
            return policy
        if kind == "DOMAIN-SUFFIX" and (host == value or host.endswith("." + value)):
            return policy
        if kind == "IP-CIDR":
            candidate = address
            if candidate is None and resolved and "no-resolve" not in options:
                candidate = ip_address(resolved)
            if candidate and candidate in ip_network(value):
                return policy
    return None


class ShadowrocketTest(unittest.TestCase):
    def test_categories_and_removal(self):
        for key in TARGETS:
            with self.subTest(key=key):
                value = "2001:db8::/48" if key.endswith("-ip") else "+.test.example"
                rules = list(sr.custom_lines(priority_groups({key: {value}})))
                self.assertEqual(len(rules), 1)
                if key.endswith("-ip"):
                    self.assertTrue(rules[0].endswith(",no-resolve"))
                    self.assertIsNotNone(match("2001:db8::1", rules))
                else:
                    self.assertIsNotNone(match("a.b.test.example", rules))
                    self.assertIsNone(match("nottest.example", rules))
        self.assertEqual(list(sr.custom_lines(priority_groups({}))), [])

    def test_custom_order(self):
        rules = list(sr.custom_lines(priority_groups({
            "direct": {"+.example.org"}, "proxy": {"news.example.org"},
            "github": {"code.example.org"}, "ai": {"code.example.org"},
            "netflix": {"+.video.example.org"}, "ads": {"ads.video.example.org"},
            "netflix-ip": {"192.0.2.0/26"}, "telegram-ip": {"192.0.2.0/25"},
            "private-ip": {"192.0.2.0/24"},
        })))
        for host, expected in {
            "news.example.org": "国外网站", "a.news.example.org": "DIRECT",
            "code.example.org": "GitHub", "video.example.org": "奈飞",
            "ads.video.example.org": "REJECT", "192.0.2.1": "奈飞",
            "192.0.2.70": "Telegram", "192.0.2.150": "DIRECT",
        }.items():
            self.assertEqual(match(host, rules), expected, host)

    def test_exclusions_are_not_direct_rules(self):
        exceptions = {"log.example.org", "+.api.example.org"}
        self.assertEqual(list(sr.custom_lines(priority_groups({"exclude-ads": exceptions}))), [])
        rules = list(sr.ad_rules({"+.example.org", "log.example.org", "a.api.example.org",
                                  "+.graph.instagram.com", "+.graph-fallback.instagram.com",
                                  "sibling.example.org"}, exceptions))
        self.assertEqual(rules, [
            "AND,((DOMAIN-SUFFIX,example.org),(NOT,((DOMAIN-SUFFIX,api.example.org))),"
            "(NOT,((DOMAIN,log.example.org))))", "DOMAIN,sibling.example.org",
        ])
        self.assertFalse(sr.covered("+.example.org", {"example.org"}))
        self.assertFalse(sr.covered("notexample.org", {"+.example.org"}))
        with self.assertRaises(ValueError):
            sr.domain_rule("host.example,DIRECT")

    def test_profile_and_service_order(self):
        prefixes = ("bds", "extlog", "pangolin", "pangolin-hl", "pangolin-lf", "pangolin-lq")
        custom = {
            "direct": {"+.snssdk.com", "+.modeldial.com", "+.shangou.com"},
            "ads": {f"+.{prefix}.snssdk.com" for prefix in prefixes}
                   | {"mmstat.com", "log.mmstat.com"},
        }
        # A checkout can contain yesterday's user overrides in the MRS files.
        # Keep the public test data independent of those choices.
        fixtures = {
            "ads": {"+.ads.example", "+.mcs.snssdk.com", "+.i.snssdk.com",
                    "+.graph.instagram.com", "+.graph-fallback.instagram.com"},
            "apple": {"+.apple.com"}, "microsoft": {"+.microsoft.com", "+.github.com"},
            "telegram-ip": {"192.0.2.0/24"},
            "private": {"+.router.home"}, "private-ip": {"198.18.0.0/15"},
            "direct": {"+.cn", "exact.example.org", "+.both.example.org"},
            "proxy": {"+.both.example.org", "+.foreign.example.org"},
            "direct-ip": {"1.1.8.0/24", "2400:3200::/32", "192.0.2.0/24"},
        }
        with patch.object(sr, "decode", side_effect=lambda data, key: set(data)):
            output = sr.build(custom, lambda key: fixtures.get(key, {f"+.{key}.example"}))
        self.assertNotIn(b".snssdk.com", output["rules/ads.list"])
        groups, body = output["shadowrocket.conf"].decode().split("[Rule]")
        policies = {line.split(" = ")[0] for line in groups.splitlines() if " = select," in line}
        self.assertEqual(policies, {"国外网站", "奈飞", *sr.SERVICES.values()})
        self.assertNotIn("select,DIRECT", groups)
        rules = []
        referenced = set()
        for line in body.splitlines():
            if not line or line.startswith("#"):
                continue
            if line.startswith("FINAL,"):
                rules.append(line)
                continue
            kind, value, policy, *options = line.split(",")
            self.assertNotEqual(kind, "GEOIP")
            self.assertIn(policy, policies | {"DIRECT", "REJECT"})
            if kind in ("RULE-SET", "DOMAIN-SET"):
                self.assertTrue(value.startswith(sr.BASE + "/"))
                name = value[len(sr.BASE) + 1:]
                referenced.add(name)
                if name in output:
                    data = output[name]
                else:
                    data = (sr.ROOT / "shadowrocket" / name).read_bytes()
                if kind == "DOMAIN-SET":
                    for entry in data.decode().splitlines():
                        mode = "DOMAIN-SUFFIX" if entry.startswith(".") else "DOMAIN"
                        rules.append(f"{mode},{entry.removeprefix('.')},{policy}")
                    continue
                for entry in data.decode().splitlines():
                    if entry and not entry.startswith("#"):
                        fields = entry.split(",")
                        self.assertIn(fields[0], {"DOMAIN", "DOMAIN-SUFFIX", "IP-CIDR"})
                        if fields[0] == "IP-CIDR":
                            self.assertEqual(fields[2:], ["no-resolve"])
                        fields.insert(2, policy)
                        rules.append(",".join(fields))
            else:
                rules.append(line)
        self.assertEqual(referenced, (output.keys() - {"shadowrocket.conf"}) | {"netflix/netflix.list"})
        self.assertEqual([line for line in body.splitlines() if line and not line.startswith("#")][-4:], [
            f"DOMAIN-SET,{sr.BASE}/domains/direct.txt,DIRECT",
            f"DOMAIN-SET,{sr.BASE}/domains/proxy.txt,国外网站",
            f"RULE-SET,{sr.BASE}/rules/cn-ip.list,DIRECT,no-resolve",
            "FINAL,国外网站",
        ])
        self.assertEqual(match("unknown.example.org", rules, resolved="1.1.8.1"), "国外网站")
        self.assertEqual(match("unknown.example.org", rules, resolved="2400:3200::1"), "国外网站")
        for prefix in prefixes:
            for extra in ("", "a.b."):
                self.assertEqual(match(f"{extra}{prefix}.snssdk.com", rules), "REJECT")
        for host, expected in {
            "tp-pay.snssdk.com": "DIRECT", "i.snssdk.com": "DIRECT", "mcs.snssdk.com": "DIRECT",
            "modeldial.com": "DIRECT", "a.b.shangou.com": "DIRECT",
            "mmstat.com": "REJECT", "log.mmstat.com": "REJECT", "other.mmstat.com": "国外网站",
            "www.google.cn": "Google", "fonts.googleapis.cn": "Google", "fonts.gstatic.cn": "Google",
            "kimi.ai": "DIRECT", "gemini.google.com": "AI", "claude.ai": "AI",
            "github.com": "GitHub", "www.youtube.com": "YouTube", "fast.com": "奈飞",
            "graph.instagram.com": "Instagram", "graph-fallback.instagram.com": "Instagram",
            "apple.com": "DIRECT", "microsoft.com": "DIRECT", "127.0.0.1": "DIRECT",
            "router.home": "DIRECT", "198.18.0.1": "DIRECT", "192.0.2.1": "Telegram",
            "both.example.org": "DIRECT", "a.b.both.example.org": "DIRECT",
            "exact.example.org": "DIRECT", "child.exact.example.org": "国外网站",
            "a.foreign.example.org": "国外网站", "1.1.8.1": "DIRECT", "2400:3200::1": "DIRECT",
            "8.8.8.8": "国外网站", "2606:4700:4700::1111": "国外网站",
        }.items():
            self.assertEqual(match(host, rules), expected, host)


if __name__ == "__main__":
    unittest.main()
