"""Check decoded upstream data before mixing in intentional local overrides."""
from ipaddress import ip_network

from shadowrocket import covered, domain_host

# Probe the service lists themselves, not the merged backups. An earlier
# category must not silently capture a service even if its own list is intact.
SERVICES = {
    "netflix": ("netflix.com", "www.netflix.com", "fast.com", "nflxvideo.net"),
    "ai": ("chatgpt.com", "openai.com", "api.openai.com", "claude.ai",
           "anthropic.com", "api.anthropic.com", "gemini.google.com"),
    "youtube": ("youtube.com", "www.youtube.com"),
    "google": ("google.com", "accounts.google.com"),
    "github": ("github.com", "api.github.com", "githubusercontent.com",
               "raw.githubusercontent.com", "githubassets.com"),
    "telegram": ("telegram.org", "t.me"),
    "tiktok": ("tiktok.com",),
    "instagram": ("instagram.com",),
    "facebook": ("facebook.com",),
    "twitter": ("x.com", "twitter.com"),
    "disney": ("disneyplus.com",),
}
DIRECT = {"apple": ("apple.com", "icloud.com"), "microsoft": ("microsoft.com",),
          "direct": ("baidu.com", "qq.com")}
# Legitimate lower-priority overlaps in the public lists.
OVERLAPS = {"microsoft": set(SERVICES["github"]),
            "google": {"gemini.google.com", *SERVICES["youtube"]}}


def check_domains(key, entries, previous):
    for item in entries:
        host = domain_host(item)
        if "." not in host and item not in previous:
            raise ValueError(f"{key}: review new single-label rule {item}")
        if key == "private" and not covered(item, previous):
            raise ValueError(f"private: review additional direct domain {item}")

    # The general foreign list is a fallback. It normally contains many of
    # the same names as the earlier service and domestic routing decisions.
    if key == "proxy":
        return
    for group, probes in {**SERVICES, **DIRECT}.items():
        for host in probes:
            if host in OVERLAPS.get(key, ()):
                continue
            matched = covered(host, entries)
            if group == key and not matched:
                raise ValueError(f"{key}: missing protected domain {host}")
            if group != key and matched:
                raise ValueError(f"{key}: unexpected match for {group} domain {host}")


def check_networks(key, entries, previous):
    old = {ip_network(item) for item in previous}
    nets = {ip_network(item) for item in entries}
    if key == "private-ip":
        # Includes special-use ranges beyond RFC 1918. Do not classify
        # arbitrary new public ranges as LAN even if the count barely moves.
        for net in nets - old:
            if not any(net.version == n.version and net.subnet_of(n) for n in old):
                raise ValueError(f"{key}: review additional direct network {net}")
        return
    minimum = {4: 9, 6: 19} if key == "direct-ip" else {4: 12, 6: 24}
    for net in nets:
        if not net.is_global or net.is_multicast or net.prefixlen < minimum[net.version]:
            raise ValueError(f"{key}: unexpected network {net}")
    for version in (4, 6):
        before = sum(n.num_addresses for n in old if n.version == version)
        after = sum(n.num_addresses for n in nets if n.version == version)
        if not after or after > 2 * before:
            raise ValueError(f"{key}: review IPv{version} coverage {before} -> {after}")


def check_upstream(key, entries, previous):
    if not entries or not len(previous) / 2 <= len(entries) <= 2 * len(previous):
        raise ValueError(f"{key}: review decoded count {len(previous)} -> {len(entries)}")
    if key.endswith("-ip"):
        check_networks(key, entries, previous)
    else:
        check_domains(key, {s.lower() for s in entries}, {s.lower() for s in previous})


def check_netflix(current, previous):
    """The standalone Shadowrocket Netflix feed bypasses the MRS compiler."""
    def split(data):
        domains, networks = set(), set()
        for line in data.decode("ascii").splitlines():
            if not line or line.startswith("#"):
                continue
            kind, value, *options = line.split(",")
            if kind in ("DOMAIN", "DOMAIN-SUFFIX") and not options:
                domains.add(("+." if kind == "DOMAIN-SUFFIX" else "") + value)
            elif kind == "IP-CIDR" and options == ["no-resolve"]:
                networks.add(value)
            else:
                raise ValueError("Unexpected Shadowrocket Netflix rule")
        return domains, networks

    domains, networks = split(current)
    old_domains, old_networks = split(previous)
    check_upstream("netflix", domains, old_domains)
    check_upstream("netflix-ip", networks, old_networks)
