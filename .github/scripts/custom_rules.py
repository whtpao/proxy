"""Merge public additions into fresh upstream MRS, never into yesterday's output."""
from ipaddress import collapse_addresses, ip_network
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

import yaml

TARGETS = {
    "direct": "geosite/cn", "ads": "geosite/category-ads-all",
    "proxy": "geosite/geolocation-!cn", "ai": "geosite/category-ai-!cn",
    "steam-cn": "geosite/steam@cn", "games-cn": "geosite/category-games@cn",
    **{key: "geosite/" + key for key in (
        "github", "netflix", "apple", "microsoft", "google", "youtube", "telegram",
        "tiktok", "instagram", "facebook", "twitter", "disney", "private",
    )},
    "direct-ip": "geoip/cn", "netflix-ip": "geoip/netflix",
    "telegram-ip": "geoip/telegram", "private-ip": "geoip/private",
}


def normalize(key, item):
    if not isinstance(item, str):
        raise ValueError(f"{key}: expected a string")
    value = item.strip().lower()
    if key.endswith("-ip"):
        if "/" not in value:
            raise ValueError(f"{key}: expected CIDR")
        return str(ip_network(value, strict=True))
    host = value.removeprefix("+.")
    if (len(host) > 253 or "." not in host or host.rsplit(".", 1)[1].isdigit()
            or not all(re.fullmatch(r"[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?", label)
                       for label in host.split("."))):
        raise ValueError(f"{key}: expected example.com or +.example.com")
    return value


def read_custom(path):
    # Read the top-level pairs before constructing a dict so duplicate keys fail.
    node = yaml.compose(path.read_text(encoding="utf8"), Loader=yaml.SafeLoader)
    if not isinstance(node, yaml.MappingNode):
        raise ValueError("custom.yaml must be a mapping")
    result = {}
    for field, items in node.value:
        key = field.value
        if not isinstance(key, str) or (key not in TARGETS and key != "exclude-ads") or key in result:
            raise ValueError(f"Unknown or duplicate category at {field.start_mark}")
        if not isinstance(items, yaml.SequenceNode):
            raise ValueError(f"{key}: expected a list, use [] for an empty category")
        result[key] = set()
        for item in items.value:
            if not isinstance(item, yaml.ScalarNode) or item.tag != "tag:yaml.org,2002:str":
                raise ValueError(f"{key}: expected a string")
            result[key].add(normalize(key, item.value))
    if result.get("ads", set()) & result.get("exclude-ads", set()):
        raise ValueError("The same rule occurs in ads and exclude-ads")
    return result


def merge(data, category, custom):
    additions = custom.get(category, set())
    exclusions = custom.get("exclude-ads", set()) if category == "ads" else set()
    if not additions and not exclusions:
        return data
    behavior = "ipcidr" if category.endswith("-ip") else "domain"
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)

        def convert(fmt, src, dst):
            subprocess.run([os.environ.get("MIHOMO", "mihomo"), "convert-ruleset",
                            behavior, fmt, folder / src, folder / dst],
                           check=True, timeout=60, cwd=folder)

        (folder / "source.mrs").write_bytes(data)
        convert("mrs", "source.mrs", "source.txt")
        original = set((folder / "source.txt").read_text().splitlines())
        combined = (original - exclusions) | additions
        if behavior == "domain":
            # Mihomo stores +.host together with the exact host. Canonicalize
            # only the merged copy. The priority file retains the user's scope.
            combined -= {rule[2:] for rule in combined if rule.startswith("+.")}
        if not original or not combined:
            raise ValueError(f"{category}: empty rule set")
        if combined == original:
            return data
        (folder / "rules.txt").write_text("\n".join(sorted(combined)) + "\n")
        convert("text", "rules.txt", "output.mrs")
        convert("mrs", "output.mrs", "check.txt")
        restored = set((folder / "check.txt").read_text().splitlines())
        if behavior == "domain":
            if restored != combined:
                raise ValueError(f"{category}: domain round trip failed")
        else:
            # The compiler coalesces adjacent or overlapping IP ranges.
            def ranges(items):
                networks = [ip_network(line) for line in items]
                return [list(collapse_addresses(n for n in networks if n.version == v)) for v in (4, 6)]
            if ranges(restored) != ranges(combined):
                raise ValueError(f"{category}: IP round trip failed")
        return (folder / "output.mrs").read_bytes()


def priority_groups(custom):
    """Keep custom provenance separate. The merged MRS alone cannot express priority."""
    groups = {key: set(custom.get(key, ())) for key in (*TARGETS, "exclude-ads")}
    # These categories share DIRECT in both profiles.
    for key in ("private", "games-cn", "steam-cn"):
        groups["direct"].update(groups.pop(key))
    groups["direct-ip"].update(groups.pop("private-ip"))
    # The compact profiles have a single overseas selector instead of service groups.
    groups["overseas"] = set().union(*(groups[key] for key in (
        "proxy", "ai", "youtube", "google", "telegram", "tiktok", "instagram",
        "facebook", "twitter", "disney",
    )))
    return groups


def priority_files(custom):
    # Always publish the complete set of paths, even after deleting the last entry.
    return {
        name + ".txt": ("# Generated from clash/custom.yaml\n"
                       + "".join(value + "\n" for value in sorted(values))).encode("ascii")
        for name, values in priority_groups(custom).items()
    }
