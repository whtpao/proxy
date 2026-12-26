"""Refresh all public rule data. Run from a clean checkout with Python 3.9+, PyYAML, zstandard and Mihomo."""
import subprocess
import sys
from pathlib import Path

import zstandard

import shadowrocket
from custom_rules import TARGETS, merge, priority_files, read_custom
from rule_guard import check_netflix, check_upstream

ROOT = Path(__file__).resolve().parents[2]
META = "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo"


def fetch(url):
    return subprocess.check_output([
        "curl", "--fail", "--silent", "--show-error", "--location", "--max-redirs", "0",
        "--proto", "=https",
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


def sync(skip_netflix=False):
    custom = read_custom(ROOT / "clash/custom.yaml")
    pending = {ROOT / "clash/priority" / name: data
               for name, data in priority_files(custom).items()}

    def path_for(category):
        return ROOT / "clash/mrs" / (TARGETS[category] + ".mrs")

    for category, target in TARGETS.items():
        kind = target.split("/")[0]
        path = path_for(category)
        data = fetch(f"{META}/{target}.mrs")
        size = mrs_count(data, kind)
        old = path.read_bytes()
        previous = mrs_count(old, kind)
        if not size or not previous / 2 <= size <= previous * 2:
            raise ValueError(f"Review rule count for {path.name}: {previous} -> {size}")
        check_upstream(category, shadowrocket.decode(data, category),
                       shadowrocket.decode(old, category))
        data = merge(data, category, custom)
        size = mrs_count(data, kind)
        if not size:
            raise ValueError(f"Empty result for {category}")
        pending[path] = data
        print(f"{path.relative_to(ROOT)}: {size}", flush=True)

    # Use the just-merged bytes even when a custom-only push skips Netflix.
    def current_mrs(key):
        return pending[path_for(key)]

    for name, data in shadowrocket.build(custom, current_mrs).items():
        pending[ROOT / "shadowrocket" / name] = data
        print(f"shadowrocket/{name}: {len(data.splitlines())} lines", flush=True)

    if not skip_netflix:
        netflix = ROOT / "shadowrocket/netflix/netflix.list"
        data = subprocess.check_output([sys.executable, str(netflix.with_name("sync.py")), "--stdout"])
        check_netflix(data, netflix.read_bytes())
        pending[netflix] = data
    for path, data in pending.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)


if __name__ == "__main__":
    sync(skip_netflix=sys.argv[1:] == ["--skip-netflix"])
