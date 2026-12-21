"""Build the standalone Clash override from public, typed settings only."""
import json
import subprocess
from pathlib import Path

CLASH = Path(__file__).resolve().parents[2] / "clash"
MARKER = "// @generated-settings"
KEYS = (
    "ENABLE_IPV6", "ENABLE_CUSTOM_RULES", "ENABLE_AD_BLOCK",
    "KEEP_SUBSCRIPTION_RULES", "KEEP_SUBSCRIPTION_GROUPS",
    "FOLLOW_SUBSCRIPTION_MATCH", "DOMAIN_PACK_MIN",
)


def unique_keys(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f"Duplicate setting: {key}")
        result[key] = value
    return result


def render(template, raw):
    settings = json.loads(raw, object_pairs_hook=unique_keys)
    # The independent entry selector is used only by the Project Clash scheme.
    if isinstance(settings, dict) and "AUTO_TEST_INTERVAL_MINUTES" in settings:
        minutes = settings.pop("AUTO_TEST_INTERVAL_MINUTES")
        if type(minutes) is not int or not 0 <= minutes <= (2**31 - 1) // 60:
            raise ValueError("Invalid AUTO_TEST_INTERVAL_MINUTES")
    if not isinstance(settings, dict) or set(settings) != set(KEYS):
        raise ValueError("Expected exactly these settings: " + ", ".join(KEYS))
    for key in KEYS:
        value = settings[key]
        if key == "DOMAIN_PACK_MIN":
            if type(value) is not int or not (value == 0 or 2 <= value <= 2**53 - 1):
                raise ValueError("DOMAIN_PACK_MIN must be 0 or a safe integer >= 2")
        elif key == "ENABLE_IPV6" and value is None:
            continue
        elif type(value) is not bool:
            raise ValueError(f"{key} must be true or false" + (" or null" if key == "ENABLE_IPV6" else ""))

    if template.splitlines().count(MARKER) != 1 or template.count(MARKER) != 1:
        raise ValueError("Expected one settings marker in template.js")
    lines = ["// 自动生成，请修改 clash/settings.json 或 clash/template.js。"]
    lines.extend(f"const {k} = {json.dumps(settings[k])};" for k in KEYS)
    return template.replace(MARKER, "\n".join(lines))


def main():
    script = render((CLASH / "template.js").read_text(encoding="utf-8"),
                    (CLASH / "settings.json").read_text(encoding="utf-8"))
    data = script.encode("utf-8")
    subprocess.run(["node", "--check", "-"], input=data, check=True)
    output = CLASH / "override.js"
    if not output.exists() or output.read_bytes() != data:
        output.write_bytes(data)


if __name__ == "__main__":
    main()
