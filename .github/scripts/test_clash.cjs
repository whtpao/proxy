// No real subscription, credentials or network requests.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "../../clash", file), "utf8");
const script = read("override.js");
const settings = JSON.parse(read("settings.json"));
const template = read("template.js");
const group = (name, ...proxies) => ({ name, type: "select", proxies });
const sample = {
  ipv6: true, dns: { enable: false, ipv6: false }, tun: { enable: false },
  proxies: [{ name: "Demo", type: "socks5" }],
  "proxy-groups": [
    group("Proxy", "Demo"), group("Media", "Demo"), group("油管", "Demo"),
    group("Local", "DIRECT"), group("Block", "REJECT")
  ],
  "rule-providers": { sites: { type: "inline", behavior: "domain", payload: ["example.org"] } },
  "sub-rules": { child: ["DOMAIN,example.org,油管", "MATCH,Media"] },
  rules: [
    "SUB-RULE,(NETWORK,tcp),child", "RULE-SET,sites,Media",
    "DOMAIN,local.example,Local", "DOMAIN,ad.example,Block",
    "IP-CIDR,192.0.2.0/24,Media,no-resolve", "MATCH,DIRECT"
  ]
};

function run(code, input, flags = {}) {
  const before = JSON.stringify(input);
  const out = vm.runInNewContext(code + "\nmain(input)", { input, ...flags }, { timeout: 3000 });
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(out.proxies, input.proxies);
  return JSON.parse(JSON.stringify(out));
}

// Compare the actual artifact against the template evaluated with the selected settings.
assert.deepEqual(run(script, sample), run(template, sample, settings));
const bool = [true, false];
let count = 0;
for (const keepRules of bool) for (const keepGroups of bool) for (const follow of bool)
for (const ads of bool) for (const custom of bool) for (const ipv6 of [true, false, null]) {
  const out = run(template, sample, {
    ...settings, KEEP_SUBSCRIPTION_RULES: keepRules, KEEP_SUBSCRIPTION_GROUPS: keepGroups,
    FOLLOW_SUBSCRIPTION_MATCH: follow, ENABLE_AD_BLOCK: ads,
    ENABLE_CUSTOM_RULES: custom, ENABLE_IPV6: ipv6
  });
  const groups = out["proxy-groups"];
  const sets = out["rule-providers"];
  const main = groups[0].name;
  assert.equal(out.ipv6, ipv6 ?? true);
  assert.deepEqual(out.dns, { enable: false, ipv6: ipv6 ?? false });
  assert.deepEqual(out.tun, sample.tun);
  assert.equal(groups.some(g => g.name === "Media"), keepGroups);
  assert.equal(Boolean(sets.sites), keepRules);
  assert.equal(Boolean(sets.cv_route_ads), ads);
  assert.equal(Boolean(sets["cv_route_cn-ip"]), custom);
  const serviceIndex = out.rules.findIndex(r => r.endsWith(",cv_services"));
  const serviceRules = out["sub-rules"].cv_services;
  assert(serviceIndex >= 0 && !out.rules[serviceIndex].includes("cv_route_cn-domain"));
  const pos = key => out.rules.indexOf("RULE-SET,cv_route_" + key + ",DIRECT");
  for (const suffix of ["google.cn", "googleapis.cn", "gstatic.cn"]) {
    const condition = "DOMAIN-SUFFIX," + suffix;
    assert(out.rules[serviceIndex].includes(condition + ")"));
    assert(serviceRules.includes(condition + ",🔎 Google"));
  }
  if (custom) {
    const local = pos("private-domain");
    const adIndex = out.rules.findIndex(r => r.includes("cv_route_ads"));
    assert(local > 0 && (!ads || (adIndex > 0 && adIndex < local)));
    for (const suffix of ["kimi.ai", "moonshot.ai", "qwen.ai", "qwenlm.ai", "minimax.io", "deepseek.com", "qoder.com"]) {
      const i = out.rules.indexOf("DOMAIN-SUFFIX," + suffix + ",DIRECT");
      assert(local < i && i < serviceIndex);
    }
    const foreign = out.rules.findIndex(r => r.startsWith("RULE-SET,cv_route_foreign,"));
    assert(serviceIndex < pos("apple") && pos("apple") < pos("microsoft"));
    assert(pos("microsoft") < pos("cn-domain") && pos("cn-domain") < foreign && foreign < pos("cn-ip"));
  } else {
    assert(!out.rules.includes("DOMAIN-SUFFIX,kimi.ai,DIRECT"));
    assert(!sets["cv_route_private-domain"]);
  }
  assert.equal(Boolean(out["sub-rules"].child), keepRules);
  assert.equal(out.rules.includes("SUB-RULE,(NETWORK,tcp),child"), keepRules);
  if (keepRules && !keepGroups) {
    assert(out.rules.includes("RULE-SET,sites," + main));
    assert(out.rules.includes("IP-CIDR,192.0.2.0/24," + main + ",no-resolve"));
    assert(out.rules.includes("DOMAIN,local.example,DIRECT"));
    assert(out.rules.includes("DOMAIN,ad.example,REJECT"));
    assert(out["sub-rules"].child.includes("DOMAIN,example.org,📺 YouTube"));
  }
  const fallback = groups.find(g => g.name === "🐟 漏网之鱼");
  assert.equal(fallback.proxies[0], follow ? "DIRECT" : main);
  assert.equal(groups.filter(g => g["default-selected"] === main).length, follow ? 12 : 13);
  count++;
}

const chain = {
  ...sample, proxies: [...sample.proxies, { name: "Via", type: "http", "dialer-proxy": "Media" }],
  dns: { "nameserver-policy": { "rule-set:sites": "system" } }
};
const isolated = run(template, chain, {
  ...settings, KEEP_SUBSCRIPTION_RULES: false, KEEP_SUBSCRIPTION_GROUPS: false
});
assert(isolated["proxy-groups"].some(g => g.name === "Media" && g.hidden));
assert(isolated["rule-providers"].sites);
for (const threshold of [0, 2]) {
  const input = { ...sample, rules: ["DOMAIN,a.example,DIRECT", "DOMAIN,b.example,DIRECT"] };
  const out = run(template, input, { ...settings, KEEP_SUBSCRIPTION_RULES: true, DOMAIN_PACK_MIN: threshold });
  assert.equal(Boolean(out["rule-providers"].cv_domains_1), threshold === 2);
}
console.log("Generated script, %d switch combinations, dependencies and domain packing passed.", count);
