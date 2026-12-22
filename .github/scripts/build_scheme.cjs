// Build a Project Clash rule scheme from public routing logic only, with no profile input.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const base = path.join(__dirname, "../../clash");
const read = name => fs.readFileSync(path.join(base, name), "utf8");
const settings = JSON.parse(read("settings.json"));
const { config, info } = vm.runInNewContext(
  read("template.js") + "\n({ config: main({}), info: INFO.source })",
  { ...settings, KEEP_SUBSCRIPTION_RULES: false, KEEP_SUBSCRIPTION_GROUPS: false,
    FOLLOW_SUBSCRIPTION_MATCH: false }, { timeout: 3000 }
);
const groups = config["proxy-groups"];
const sets = config["rule-providers"];
const main = groups[0].name;
const names = new Set(groups.map(g => g.name));
assert.equal(names.size, groups.length);
assert(!config.proxies && !config["proxy-providers"]);
// Local exits point to the selector by this exact name. Keep the candidate
// groups independent of the main and service groups to avoid a routing cycle.
const front = "🔗 静态IP前置节点";
const manual = "🛠️ 静态IP手动前置";
const auto = "⚡ 静态IP自动前置";
const minutes = Object.hasOwn(settings, "AUTO_TEST_INTERVAL_MINUTES") ? settings.AUTO_TEST_INTERVAL_MINUTES : 0;
assert(Number.isSafeInteger(minutes) && minutes >= 0 && minutes * 60 <= 0x7fffffff,
  "AUTO_TEST_INTERVAL_MINUTES must be a non-negative integer in minutes");
const frontChoices = minutes ? [auto, manual] : [manual];
const excludeTypes = "Direct|Pass|PassRule|Compatible|Dns|Reject|RejectDrop";
const excludeExits = "(?i:" + info + "|🏠|住宅|静态 *IP|静態 *IP|residential|→|链式|鏈式)";
assert.equal(new Set([...names, front, manual, auto]).size, groups.length + 3);
const quote = JSON.stringify;
function entryGroups() {
  const lines = [
    "", "  # 本地住宅出口使用 dialer-proxy 指向这个组。前置候选不能包含出口本身。",
    "  - name: " + quote(front), "    type: select",
    "    proxies: " + quote(frontChoices), "    default-selected: " + quote(frontChoices[0]),
    "    empty-fallback: REJECT"
  ];
  for (const name of frontChoices) {
    lines.push("  - name: " + quote(name), "    type: " + (name === manual ? "select" : "url-test"),
      "    include-all: true", "    exclude-filter: " + quote(excludeExits),
      "    exclude-type: " + excludeTypes, "    empty-fallback: REJECT");
    if (name === auto) lines.push('    url: "https://www.gstatic.com/generate_204"',
      "    interval: " + minutes * 60, "    tolerance: 80", "    timeout: 5000",
      "    lazy: true", '    expected-status: "204"');
  }
  return [...lines, ""];
}
const output = [
  "# Project Clash 规则方案 · 在配置中另选节点来源，使用规则模式。",
  "# 从公开模板生成，不含节点、账号、订阅、DNS 或 TUN 设置。",
  "# 请勿同时启用同仓库的 override.js。", "",
  "proxy-groups:"
];
for (const g of groups) {
  assert.equal(g.type, "select");
  assert.equal(g.proxies.length, 1);
  assert.equal(g.proxies[0], g.name === main ? "REJECT" : main);
  output.push("  - name: " + quote(g.name), "    type: select");
  if (g.name !== main) {
    output.push("    proxies: " + quote([main]), "    default-selected: " + quote(main));
  }
  output.push("    include-all: true", "    exclude-filter: " + quote("(?i:" + info + ")"),
    "    exclude-type: " + excludeTypes, "    empty-fallback: REJECT");
  if (g.name === main) output.push(...entryGroups());
}
output.push("", "rule-providers:");
for (const [key, p] of Object.entries(sets)) {
  assert.match(key, /^cv_route_[a-z0-9@!-]+$/);
  assert(["domain","ipcidr"].includes(p.behavior));
  output.push("  " + key + ":", "    type: " + p.type, "    behavior: " + p.behavior);
  if (p.type === "inline") {
    assert(p.payload.length > 0);
    output.push("    payload:");
    for (const item of p.payload) output.push("      - " + quote(item));
  } else {
    assert.equal(p.type, "http");
    const priority = key.startsWith("cv_route_priority-");
    assert.equal(p.format, priority ? "text" : "mrs");
    assert.equal(p.proxy, main);
    const prefix = "https://raw.githubusercontent.com/whtpao/proxy-config/main/clash/";
    assert(p.url.startsWith(prefix + (priority ? "priority/" : "mrs/")) && fs.existsSync(path.join(base, p.url.slice(prefix.length))));
    output.push("    format: " + p.format, "    url: " + quote(p.url), "    path: " + quote(p.path),
      "    interval: " + p.interval, "    proxy: " + quote(main));
  }
}

// Flatten service tables for the rule editor. If UDP skips a selected node,
// repeat the same condition with REJECT before any broader DIRECT rule.
const rules = [];
const tables = config["sub-rules"];
const pair = (condition, target) => {
  assert(names.has(target));
  rules.push(condition + "," + target, condition + ",REJECT");
};
for (let i = 0; i < config.rules.length; i++) {
  const r = config.rules[i];
  if (r.startsWith("SUB-RULE,")) {
    const table = r.slice(r.lastIndexOf(",") + 1);
    const cond = r.slice("SUB-RULE,(".length, r.lastIndexOf("),"));
    const entries = tables[table];
    assert.equal(entries.at(-1), "MATCH,REJECT");
    if (table === "cv_netflix_route") {
      assert.equal(entries.length, 2);
      assert.equal(config.rules[++i], "AND,((NETWORK,udp),(" + cond + ")),REJECT");
      pair(cond, entries[0].slice("MATCH,".length));
    } else {
      assert.equal(table, "cv_services");
      assert.equal(config.rules[++i], cond + ",REJECT");
      for (const rule of entries.slice(0, -1)) {
        const at = rule.lastIndexOf(",");
        pair(rule.slice(0, at), rule.slice(at + 1));
      }
    }
  } else if (r.startsWith("MATCH,")) {
    assert.equal(config.rules[++i], "NETWORK,udp,REJECT");
    pair("NETWORK,udp", r.slice(6));
    rules.push(r);
  } else rules.push(r);
}
assert(rules.at(-1).startsWith("MATCH,"));
output.push("", "rules:");
for (const rule of rules) {
  for (const [, key] of rule.matchAll(/RULE-SET,([^,)]+)/g)) assert(Object.hasOwn(sets, key));
  const target = rule.slice(rule.lastIndexOf(",") + 1);
  assert(names.has(target) || ["DIRECT","REJECT"].includes(target));
  output.push("  - " + quote(rule));
}
fs.writeFileSync(path.join(base, "rule-scheme.yaml"), output.join("\n") + "\n");
console.log(groups.length + 1 + frontChoices.length, "groups,", Object.keys(sets).length, "providers,", rules.length, "rules");
