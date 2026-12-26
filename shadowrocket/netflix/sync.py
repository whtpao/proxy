"""Build Shadowrocket rules from the MetaCubeX Netflix lists, without third-party packages."""
import ipaddress
from pathlib import Path
import re
import sys
from urllib.request import build_opener, HTTPRedirectHandler

BASE = "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo"
TARGET = Path(__file__).with_name("netflix.list")
EXTRA = (
    "DOMAIN-SUFFIX,netflix.com.au",
    "DOMAIN-SUFFIX,netflixstudios.com",
    "DOMAIN-SUFFIX,nflxso.com",
    "DOMAIN,h-netflix.online-metrix.net",
)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("Unexpected redirect for Netflix rules")


def fetch(category):
    url = f"{BASE}/{category}/netflix.list"
    with build_opener(NoRedirect).open(url, timeout=30) as response:
        data = response.read(524289)
    if not data or len(data) > 524288:
        raise ValueError(f"Unexpected {category} download size")
    return data.decode("ascii").splitlines()


def build(domains, addresses):
    rules = {}
    for entry in domains:
        domain = entry.removeprefix("+.").lower()
        if not re.fullmatch(r"(?:[a-z0-9-]{1,63}\.)+[a-z]{2,63}", domain):
            raise ValueError(f"Invalid domain entry: {entry!r}")
        if domain.endswith(("amazonaws.com", "onetrust.com", "cookielaw.org")):
            raise ValueError("Review shared service domains before adding them")
        kind = "DOMAIN-SUFFIX" if entry.startswith("+.") else "DOMAIN"
        rules[f"{kind},{domain}"] = None
    for name in ("netflix.com", "fast.com", "nflxvideo.net", "nflximg.net"):
        if f"DOMAIN-SUFFIX,{name}" not in rules:
            raise ValueError(f"Missing Netflix domain: {name}")
    rules.update(dict.fromkeys(EXTRA))

    networks = {}
    for entry in addresses:
        net = ipaddress.ip_network(entry)
        if not net.is_global or net.is_multicast or net.prefixlen < (12 if net.version == 4 else 24):
            raise ValueError(f"Unexpected network: {entry!r}")
        networks[net] = None
    if {net.version for net in networks} != {4, 6}:
        raise ValueError("Both IPv4 and IPv6 must be present")
    for net in networks:
        rules[f"IP-CIDR,{net},no-resolve"] = None
    return list(rules)


def render():
    new = build(fetch("geosite"), fetch("geoip"))
    old = [s for s in TARGET.read_text(encoding="utf-8").splitlines() if s and not s.startswith("#")]
    if set(new) == set(old):
        return TARGET.read_bytes()
    for kind in ("DOMAIN", "IP-CIDR"):
        count = sum(s.startswith(kind) for s in old)
        updated = sum(s.startswith(kind) for s in new)
        if not count / 2 <= updated <= count * 2:
            raise ValueError(f"Review unexpected {kind} count change: {count} -> {updated}")
    header = "# Netflix / Fast.com\n# https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo\n"
    return (header + "\n".join(new) + "\n").encode("utf-8")


if __name__ == "__main__":
    result = render()
    if sys.argv[1:] == ["--stdout"]:
        sys.stdout.buffer.write(result)
    elif result != TARGET.read_bytes():
        TARGET.write_bytes(result)
        print("Updated Netflix rules.")
    else:
        print("Netflix rules are up to date.")
