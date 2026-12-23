"""Render Shadowrocket from the same normalized priorities and MRS as Clash."""
from ipaddress import ip_network
import os
from pathlib import Path
import re
from string import Template
import subprocess
from tempfile import TemporaryDirectory

import yaml

from custom_rules import TARGETS, priority_groups

ROOT = Path(__file__).resolve().parents[2]
BASE = "https://raw.githubusercontent.com/whtpao/proxy-config/main/shadowrocket"
FILTER = ("policy-regex-filter=^(?!.*(?:剩余流量|剩餘流量|距离下次重置|距離下次重置|"
          "套餐到期|订阅到期|訂閱到期|到期时间|到期時間|流量重置|官网地址|官網地址|"
          "Traffic Remaining|Expire Date)).+")
# The public service order differs from the custom one, where GitHub comes first.
SERVICES = {
    "ai": "AI", "youtube": "YouTube", "google": "Google", "github": "GitHub",
    "telegram": "Telegram", "tiktok": "TikTok", "instagram": "Instagram",
    "facebook": "Facebook", "twitter": "X", "disney": "Disney+",
}
DIRECT = ("apple", "microsoft", "steam-cn", "games-cn")
PRIORITY = {
    "ads": "REJECT", "netflix": "奈飞", "github": SERVICES["github"],
    **{key: name for key, name in SERVICES.items() if key != "github"},
    "proxy": "国外网站", "apple": "DIRECT", "microsoft": "DIRECT", "direct": "DIRECT",
    "netflix-ip": "奈飞", "telegram-ip": SERVICES["telegram"], "direct-ip": "DIRECT",
}


def domain_host(item):
    host = item.removeprefix("+.")
    # GeoSite also contains single-label suffixes such as +.google.
    if not re.fullmatch(r"[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*", host):
        raise ValueError(f"Unsupported domain rule: {item!r}")
    return host


def domain_rule(item):
    return ("DOMAIN-SUFFIX," if item.startswith("+.") else "DOMAIN,") + domain_host(item)


def domain_set(entries):
    """In a Shadowrocket DOMAIN-SET a leading dot includes the apex and children."""
    exact, suffixes = [], []
    for item in entries:
        host = domain_host(item)
        if item.startswith("+."):
            suffixes.append("." + host)
        else:
            exact.append(host)
    return ("\n".join(sorted(exact) + sorted(suffixes)) + "\n").encode("ascii")


def ip_rules(entries):
    networks = sorted(map(ip_network, entries), key=lambda net: (net.version, net))
    return [f"IP-CIDR,{net},no-resolve" for net in networks]


def custom_lines(groups):
    for key, policy in PRIORITY.items():
        for item in sorted(groups[key]):
            if key.endswith("-ip"):
                yield f"IP-CIDR,{ip_network(item)},{policy},no-resolve"
            else:
                yield f"{domain_rule(item)},{policy}"


def covered(item, entries):
    """A suffix covers a whole subtree. An exact host never covers a suffix."""
    return item in entries or any("+." + name in entries
                                  for name in parents(item.removeprefix("+.")))


def ad_rules(entries, exclusions):
    """Skip public ads only. An excluded child must not unblock its siblings."""
    exceptions = exclusions | {"+.graph.instagram.com", "+.graph-fallback.instagram.com"}
    for item in sorted(entries):
        host = item.removeprefix("+.")
        if covered(item, exceptions):
            continue
        if not item.startswith("+."):
            yield domain_rule(item)
            continue
        narrower = [domain_rule(e) for e in sorted(exceptions)
                    if e == host or e.removeprefix("+.").endswith("." + host)]
        if narrower:
            guards = ",".join(f"(NOT,(({rule})))" for rule in narrower)
            yield f"AND,(({domain_rule(item)}),{guards})"
        else:
            yield domain_rule(item)


def parents(host):
    parts = host.split(".")
    for i in range(len(parts)):
        yield ".".join(parts[i:])


def decode(data, key):
    kind = "ipcidr" if key.endswith("-ip") else "domain"
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        (folder / "source.mrs").write_bytes(data)
        subprocess.run([os.environ.get("MIHOMO", "mihomo"), "convert-ruleset",
                        kind, "mrs", "source.mrs", "output.txt"],
                       cwd=folder, check=True, timeout=60, stdout=subprocess.DEVNULL)
        entries = set((folder / "output.txt").read_text(encoding="ascii").splitlines())
    if not entries:
        raise ValueError(f"Empty MRS for {key}")
    return entries


def build(custom, mrs):
    """mrs(key) supplies this run's data, never a previous custom merge."""
    groups = priority_groups(custom)
    scheme = yaml.safe_load((ROOT / "clash/rule-scheme.yaml").read_text(encoding="utf8"))
    template = Template((ROOT / "shadowrocket/template.conf").read_text(encoding="utf8"))
    selectors = [f"{name} = select,{FILTER}" for name in ("国外网站", "奈飞")]
    selectors.extend(f"{name} = select,国外网站,{FILTER}" for name in SERVICES.values())
    output = {}

    def publish(key, rules):
        lines = list(rules)
        if not lines:
            raise ValueError(f"Empty Shadowrocket list for {key}")
        header = "# Generated from Clash rules. Edit clash/custom.yaml for overrides.\n"
        output[f"rules/{key}.list"] = (header + "\n".join(lines) + "\n").encode("ascii")

    def public(key):
        entries = decode(mrs(key), key)
        backup = scheme["rule-providers"].get(f"cv_route_{key}-backup")
        if backup:
            entries.update(backup["payload"])
        return entries

    # These are the exact merged sets from this run, including custom additions.
    for key in ("direct", "proxy"):
        output[f"domains/{key}.txt"] = domain_set(public(key))
    publish("cn-ip", ip_rules(public("direct-ip")))
    publish("private", [domain_rule(item) for item in sorted(public("private"))]
            + ip_rules(public("private-ip")))

    # Don't emit a second, more specific public ad rule below a custom decision.
    # In particular i.snssdk.com and mcs.snssdk.com must stay DIRECT.
    decided = set().union(*(groups[key] for key in PRIORITY if not key.endswith("-ip")))
    ads = [item for item in public("ads") if not covered(item, decided)]
    rules = list(ad_rules(ads, groups["exclude-ads"]))
    # Keep logical conditions in [Rule] so remote lists stay plain rule sets.
    guarded = [rule + ",REJECT" for rule in rules if rule.startswith("AND,")]
    publish("ads", (rule for rule in rules if not rule.startswith("AND,")))
    publish("direct", map(domain_rule, sorted(set().union(*(public(key) for key in DIRECT)))))

    # Keep the explicit domestic AI and Google CN exceptions from the Clash scheme.
    fixed = [rule for rule in scheme["rules"] if rule.startswith("DOMAIN-SUFFIX,")]
    services = [rule for rule in fixed if rule.endswith(",DIRECT")
                and rule.split(",")[1] not in {"local", "lan", "home.arpa"}]
    for key, group in SERVICES.items():
        if key == "google":
            services.extend(rule.rsplit(",", 1)[0] + ",Google"
                            for rule in fixed if rule.endswith(" Google"))
        services.append(f"RULE-SET,{BASE}/rules/{key}.list,{group}")
        lines = [domain_rule(item) for item in sorted(public(key))]
        if key == "telegram":
            lines.extend(ip_rules(public("telegram-ip")))
        publish(key, lines)

    guarded.append(f"RULE-SET,{BASE}/rules/ads.list,REJECT")
    config = template.substitute(base=BASE, groups="\n".join(selectors), ads="\n".join(guarded),
                                 priority="\n".join(custom_lines(groups)),
                                 services="\n".join(services))
    output["shadowrocket.conf"] = config.encode("utf8")
    return output


if __name__ == "__main__":
    # Offline rebuild using an already synced checkout.
    from custom_rules import read_custom

    def local(key):
        return (ROOT / "clash/mrs" / (TARGETS[key] + ".mrs")).read_bytes()

    for name, data in build(read_custom(ROOT / "clash/custom.yaml"), local).items():
        path = ROOT / "shadowrocket" / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(data)
