"""Refresh all public rule data. Run from a clean checkout with Python 3.9+ and zstd."""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
META = "https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo"
LOYAL = "https://raw.githubusercontent.com/Loyalsoldier/surge-rules/release"
MRS = {
    "geosite": (
        "netflix", "private", "apple", "microsoft", "steam@cn", "category-games@cn", "cn",
        "category-ai-!cn", "youtube", "google", "github", "telegram", "tiktok", "instagram",
        "facebook", "twitter", "disney", "category-ads-all", "geolocation-!cn",
    ),
    "geoip": ("netflix", "private", "cn", "telegram"),
}
DOMAINS = {"direct": {".cn", ".baidu.com", ".qq.com"}, "proxy": {".github.com", ".google.com"}}


def fetch(url):
    return subprocess.check_output([
        "curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
        "--retry", "3", "--max-time", "45", "--max-filesize", "16777216", url,
    ])


def mrs_count(data, kind):
    raw = subprocess.run(["zstd", "-qdc"], input=data, stdout=subprocess.PIPE, check=True).stdout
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


def sync():
    pending = {}

    def collect(path, url, count):
        data = fetch(url)
        size = count(data)
        previous = count(path.read_bytes()) if path.exists() else size
        if not size or not previous / 2 <= size <= previous * 2:
            raise ValueError(f"Review rule count for {path.name}: {previous} -> {size}")
        pending[path] = data
        print(f"{path.relative_to(ROOT)}: {size}", flush=True)

    for kind, names in MRS.items():
        for name in names:
            key = f"{kind}/{name}.mrs"
            collect(ROOT / "clash/mrs" / key, f"{META}/{key}", lambda data: mrs_count(data, kind))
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
    sync()
