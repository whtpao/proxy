"""Refresh all public rule data. Run from a clean checkout with Python 3.9+, PyYAML, zstandard and Mihomo."""
import re
import subprocess
import sys
from pathlib import Path

import zstandard

import shadowrocket
from custom_rules import TARGETS, merge, priority_files, read_custom

ROOT = Path(__file__).resolve().parents[2]
META = "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo"
LOYAL = "https://raw.githubusercontent.com/Loyalsoldier/surge-rules/release"
DOMAINS = {"direct": {".cn", ".baidu.com", ".qq.com"}, "proxy": {".github.com", ".google.com"}}


def fetch(url):
    return subprocess.check_output([
        "curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
        "--retry", "3", "--max-time", "45", "--max-filesize", "16777216", url,
    ])


def mrs_count(data, kind):
    with zstandard.ZstdDecompressor().stream_reader(data) as reader:
        raw = reader.read(32 * 1024 * 1024 + 1)
    if len(raw) > 32 * 1024 * 1024:
        raise ValueError("Unexpected MRS size")
    header = b"MRS\x01" + (b"\x01" if kind == "geoip" else b"\x00")
    if len(raw) < 30 or not raw.startswith(header):
        raise ValueError(f"Unexpected MRS header for {kind}")
    return int.from_bytes(raw[5:13], "big")


def domain_count(data, name):
    lines = data.decode("ascii").splitlines()
    if not DOMAINS[name].issubset(lines) or any(
        not re.fullmatch(r"\.?[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*", line) for line in lines
    ):
        raise ValueError(f"Invalid or incomplete {name} domain list")
    return len(lines)


def sync(skip_independent=False):
    custom = read_custom(ROOT / "clash/custom.yaml")
    pending = {ROOT / "clash/priority" / name: data
               for name, data in priority_files(custom).items()}

    def collect(path, url, count, category=None):
        data = fetch(url)
        size = count(data)
        previous = count(path.read_bytes()) if path.exists() else size
        if not size or not previous / 2 <= size <= previous * 2:
            raise ValueError(f"Review rule count for {path.name}: {previous} -> {size}")
        if category:
            data = merge(data, category, custom)
            size = count(data)
            if not size:
                raise ValueError(f"Empty result for {category}")
        pending[path] = data
        print(f"{path.relative_to(ROOT)}: {size}", flush=True)

    for category, target in TARGETS.items():
        kind = target.split("/")[0]
        key = target + ".mrs"
        collect(ROOT / "clash/mrs" / key, f"{META}/{key}",
                lambda data: mrs_count(data, kind), category)
    # Even on a custom-only push both clients must use the same new priorities.
    def current_mrs(key):
        return pending[ROOT / "clash/mrs" / (TARGETS[key] + ".mrs")]

    for name, data in shadowrocket.build(custom, current_mrs).items():
        pending[ROOT / "shadowrocket" / name] = data
        print(f"shadowrocket/{name}: {len(data.splitlines())} lines", flush=True)

    if not skip_independent:
        for name in DOMAINS:
            collect(ROOT / f"shadowrocket/domains/{name}.txt", f"{LOYAL}/{name}.txt",
                    lambda data: domain_count(data, name))

        # Keep the existing Netflix-specific domain and network checks.
        subprocess.run([sys.executable, str(ROOT / "shadowrocket/netflix/sync.py")], check=True)
    for path, data in pending.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)


if __name__ == "__main__":
    sync(skip_independent=sys.argv[1:] == ["--skip-independent"])
