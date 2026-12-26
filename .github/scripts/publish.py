"""Stage only existing generated files, without extracting or running an artifact."""
from pathlib import Path
import re
import stat
import subprocess
import sys
from zipfile import ZipFile

CLASH = {"clash/override.js", "clash/rule-scheme.yaml"}
RULES = re.compile(
    r"clash/(?:priority/[\w-]+\.txt|mrs/(?:geosite|geoip)/[\w@!-]+\.mrs)"
    r"|shadowrocket/(?:shadowrocket\.conf|rules/[\w-]+\.list"
    r"|domains/(?:direct|proxy)\.txt|netflix/netflix\.list)"
)
BASE = "https://raw.githubusercontent.com/whtpao/proxy-config/main/"


def allowed(kind):
    if kind == "clash":
        return CLASH
    if kind != "rules":
        raise ValueError("Unknown publication type")
    tracked = subprocess.check_output(["git", "ls-files"], text=True).splitlines()
    return {path for path in tracked if RULES.fullmatch(path)}


def check_config(name, data, paths):
    if name == "clash/override.js":
        # Compare bytes with the trusted checkout without running the artifact.
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from build_clash import render
        expected_js = render(Path("clash/template.js").read_text(encoding="utf-8"),
                             Path("clash/settings.json").read_text(encoding="utf-8"))
        if data != expected_js.encode("utf-8"):
            raise ValueError("Clash override does not match the template and settings")
    if name == "shadowrocket/shadowrocket.conf":
        text = data.decode("utf-8")
        sections = [s.strip() for s in text.splitlines() if s.strip().startswith("[")]
        if sections != ["[Proxy Group]", "[Rule]"]:
            raise ValueError("Unexpected Shadowrocket sections")
        expected = {BASE + p for p in paths if p.startswith("shadowrocket/") and p != name}
        urls = re.findall(r"(?i)[a-z][a-z0-9+.-]*://[^,\s]+", text)
        if set(urls) != expected or len(urls) != len(expected):
            raise ValueError("Unexpected Shadowrocket source URLs")
    if name == "clash/rule-scheme.yaml":
        for url in re.findall(r'(?i)[a-z][a-z0-9+.-]*://[^"\s]+', data.decode("utf-8")):
            if url == "https://www.gstatic.com/generate_204":
                continue
            if not (url.startswith(BASE + "clash/") and RULES.fullmatch(url[len(BASE):])
                    and Path(url[len(BASE):]).is_file()):
                raise ValueError("Unexpected Clash rule source")


def read_bundle(archive, kind, paths):
    # Upload-artifact strips the common parent (clash/ for the two build outputs).
    prefix = "clash/" if kind == "clash" else ""
    files = {}
    with ZipFile(archive) as bundle:
        if sum(info.file_size for info in bundle.infolist()) > 64 * 1024 * 1024:
            raise ValueError("Oversized release")
        for info in bundle.infolist():
            name = prefix + info.filename
            mode = stat.S_IFMT(info.external_attr >> 16)
            if (name not in paths or name in files or mode not in (0, stat.S_IFREG)
                    or not 0 < info.file_size <= 16 * 1024 * 1024):
                raise ValueError(f"Unexpected release entry {name!r}")
            data = bundle.read(info)
            check_config(name, data, paths)
            files[name] = data
    if files.keys() != paths:
        raise ValueError(f"Incomplete release: {sorted(paths - files.keys())}")
    return files


def stage(kind, folder):
    paths = allowed(kind)
    archive, = folder.iterdir()
    files = read_bundle(archive, kind, paths)
    for path, data in files.items():
        target = Path(path)
        if not target.is_file() or target.resolve() != Path.cwd() / path:
            raise ValueError(f"Invalid publication target {path}")
        if target.read_bytes() != data:
            target.write_bytes(data)
    subprocess.run(["git", "add", "--", *sorted(paths)], check=True)
    staged = subprocess.check_output(["git", "diff", "--cached", "--name-only", "-z"])
    if not set(staged.decode().split("\0")[:-1]) <= paths:
        raise ValueError("Unexpected staged changes")


if __name__ == "__main__":
    stage(sys.argv[1], Path(sys.argv[2]))
