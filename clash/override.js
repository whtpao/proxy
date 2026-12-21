// Clash Verge Rev / Mihomo 分流覆写。只使用当前配置提供的节点。
// 自动生成，请修改 clash/settings.json 或 clash/template.js。
const ENABLE_IPV6 = null;
const ENABLE_CUSTOM_RULES = true;
const ENABLE_AD_BLOCK = true;
const KEEP_SUBSCRIPTION_RULES = false;
const KEEP_SUBSCRIPTION_GROUPS = false;
const FOLLOW_SUBSCRIPTION_MATCH = false;
const DOMAIN_PACK_MIN = 16;
const APPLIED = "x-routing-only-applied";

const BUILTINS = ["DIRECT", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE", "COMPATIBLE", "GLOBAL"];
const BYPASS_TYPES = ["direct", "pass", "pass-rule", "compatible", "dns"];
const NON_PROXY = [...BYPASS_TYPES, "reject", "reject-drop"];
const INFO =
  /剩余流量|剩餘流量|距离下次重置|距離下次重置|套餐到期|订阅到期|訂閱到期|到期时间|到期時間|流量重置|导航页|導航頁|官网地址|官網地址|(?:全红|全紅|全部超时|全部超時).{0,6}(?:更新|刷新)(?:订阅|訂閱)|Traffic Remaining|Expire Date/i;
const BASE = "https://raw.githubusercontent.com/whtpao/proxy/main/clash/mrs/";


const list = value => (Array.isArray(value) ? value : []);
const names = items => items.map(item => item.name);
const byName = items => new Map(items.map(item => [item.name, item]));
const unique = items => [...new Set(items)];
const allNodes = group => group["include-all"] || group["include-all-proxies"];
const allProviders = group => group["include-all"] || group["include-all-providers"];
const dynamic = group => allNodes(group) || allProviders(group) || group.use?.length;
const EMPTY = "empty-fallback",
  DEFAULT = "default-selected";
const pointsTo = (groups, name) => groups.some(g => g[EMPTY] === name || list(g.proxies).includes(name));
const select = (name, proxies, extra) => ({ name, type: "select", proxies, ...extra });
function freeName(base, used, numbered = false) {
  let name = base;
  for (let n = 2; used.has(name); n++) name = numbered ? base + "_" + n : name + "·";
  used.add(name);
  return name;
}

// 建立反向引用，再从目标向上查找所有依赖它的组。集合本身代表 include-all 的入口。
function upstream(
  groups,
  nodes,
  providers,
  seeds,
  { blocked = [], allow = () => true } = {}
) {
  const found = new Set(seeds);
  const seedCount = found.size;
  const parents = new Map();
  function link(child, parent) {
    if (!child || found.has(parent)) return;
    if (found.has(child)) {
      found.add(parent);
    } else if (parents.has(child)) {
      parents.get(child).push(parent);
    } else {
      parents.set(child, [parent]);
    }
  }

  for (const node of nodes) {
    found.add(node.name);
    link(node.name, nodes);
  }
  for (const provider of Object.values(providers)) {
    if (!allow(provider)) continue;
    found.add(provider);
    link(provider, providers);
  }
  if (found.size === seedCount && !seeds.some(name => pointsTo(groups, name))) return found;

  for (const group of groups) {
    const name = group.name;
    if (blocked.includes(name) || found.has(name)) continue;
    link(group[EMPTY], name);
    if (allNodes(group)) link(nodes, name);
    if (allProviders(group)) link(providers, name);
    else for (const key of list(group.use)) link(providers[key], name);
    for (const child of list(group.proxies)) {
      if (found.has(name)) break;
      link(child, name);
    }
  }
  for (const child of found) {
    for (const parent of parents.get(child) || []) found.add(parent);
  }
  return found;
}

// 统一入口和兜底都排除直连。只为需要过滤的下级组创建副本。
function restrictFallback(groups, proxies, used, root, shared) {
  if (FOLLOW_SUBSCRIPTION_MATCH) return;
  const index = byName(groups);
  const targets = new Map([
    ["REJECT", "REJECT"],
    ["REJECT-DROP", "REJECT-DROP"]
  ]);
  for (const p of proxies) if (!BYPASS_TYPES.includes(p.type.toLowerCase())) targets.set(p.name, p.name);
  if (shared) targets.set(shared.name, shared.name);
  function resolve(n) {
    if (!targets.has(n) && index.has(n)) {
      targets.set(n, null); // 循环引用到此为止，其他分支照常参与。
      targets.set(n, project(index.get(n)));
    }
    return targets.get(n) || null;
  }
  function project(g) {
    const old = list(g.proxies),
      choices = old.map(resolve),
      kept = choices.filter(Boolean);
    const fallback = g[EMPTY],
      safeFallback = fallback && resolve(fallback),
      auto = dynamic(g);
    if (!auto && !kept.length) {
      if (g !== root) return safeFallback || null;
      g.proxies = [safeFallback || "REJECT"];
      g[EMPTY] = "REJECT";
      delete g[DEFAULT];
      return g.name;
    }
    const changed = choices.some((n, i) => n !== old[i]);
    const types = String(g["exclude-type"] || "")
      .split("|")
      .filter(Boolean);
    const missing = auto
      ? ["Direct", "Pass", "PassRule", "Compatible", "Dns"].filter(
          t => !types.some(old => old.toLowerCase() === t.toLowerCase())
        )
      : [];
    const empty =
      safeFallback ||
      (auto || changed || g.filter || g["exclude-filter"] || types.length || fallback ? "REJECT" : undefined);
    if (!changed && !missing.length && empty === fallback) return g.name;
    const copy = g === root ? g : addVariant(groups, g, "代理兜底", used);
    const i = old.indexOf(g[DEFAULT]);
    if (changed) copy.proxies = kept;
    if (i >= 0 && choices[i]) copy[DEFAULT] = choices[i];
    if (i >= 0 && !choices[i]) delete copy[DEFAULT];
    if (missing.length) copy["exclude-type"] = types.concat(missing).join("|");
    if (empty) copy[EMPTY] = empty;
    return copy.name;
  }
  resolve(root.name);
}

const cleanName = name =>
  name
    .replace(/^[^A-Za-z0-9\u4e00-\u9fff]+/, "")
    .replace(/\s+/g, "")
    .toLowerCase();
// 明确的国内 AI 域名先直连，避免被广泛的海外 AI 集合接管。
const DIRECT_AI_DOMAINS = [
  "kimi.ai", "kimi.com", "moonshot.ai", "moonshot.cn",
  "qwen.ai", "qwen.com", "qwenlm.ai", "minimax.io", "minimaxi.com",
  "deepseek.com", "deepseek.cn", "qoder.com"
];
// 固定这些域名的策略，即使上游 Google 域名集变动也保留。
const GOOGLE_CN_DOMAINS = ["google.cn", "googleapis.cn", "gstatic.cn"];

// 具体服务排在综合服务之前。只匹配完整组名，避免把地区或单个节点当成服务组。
const SERVICES = [
  { key: "ai", file: "category-ai-!cn", label: "🤖 AI", aliases: ["ai服务", "人工智能"] },
  { key: "youtube", label: "📺 YouTube", aliases: ["油管"] },
  { key: "google", label: "🔎 Google", aliases: ["谷歌", "谷歌服务"] },
  { key: "github", label: "🐙 GitHub" },
  { key: "telegram", label: "✈️ Telegram", aliases: ["电报", "电报消息", "tg"] },
  { key: "tiktok", label: "🎵 TikTok" },
  { key: "instagram", label: "📷 Instagram" },
  { key: "facebook", label: "📘 Facebook" },
  { key: "twitter", label: "🐦 X (Twitter)", aliases: ["x", "推特"] },
  { key: "disney", label: "🏰 Disney+", aliases: ["disneyplus", "迪士尼+"] }
];
const FOREIGN = { key: "foreign", label: "🌐 国外网站", aliases: ["国外网站", "國外網站"] };
function matchesService(group, service) {
  const name = cleanName(group.name);
  return name === service.key || name === cleanName(service.label) || list(service.aliases).includes(name);
}
function addVariant(groups, original, label, used) {
  const variant = { ...original, name: freeName(original.name + " · " + label, used), hidden: false };
  groups.push(variant);
  return variant;
}

const isNetflixLabel = value => /netflix|奈[飞飛]|[网網][飞飛]|(?:^|[^a-z0-9])(?:nf|nflx)(?:$|[^a-z0-9])/i.test(value);
const isCatchall = g => /漏[网網]之[鱼魚]|兜底|未匹配|未命中|其[他它餘余]流量|最[终終]策略|^(?:其[他它]|final|match|catch[-_]?all|unmatched|others?|default|fallback)$/i.test(cleanName(g.name));
const isSelector = g => ["节点选择", "節點選擇", "代理选择", "代理選擇", "proxy", "proxies"].includes(cleanName(g.name));
const isServiceGroup = g => isNetflixLabel(g.name) || matchesService(g, FOREIGN) ||
  SERVICES.some(service => matchesService(g, service));

// 自动组保留为可单独选择的子策略，原组名继续作为规则入口。
function selectableGroup(existing, label, groups, used) {
  if (!existing) {
    const group = select(freeName(label, used), []);
    groups.push(group);
    return group;
  }
  if (existing.type !== "select") {
    const automatic = addVariant(groups, existing, "订阅自动策略", used);
    const selector = select(existing.name, [automatic.name], existing.icon ? { icon: existing.icon } : {});
    groups[groups.indexOf(existing)] = selector;
    existing = selector;
  }
  existing.hidden = false;
  return existing;
}

// 避免把依赖目标策略组的节点重新加入该组。
function independentChainNames(nodes, groups, protectedGroups) {
  const nodeIndex = byName(nodes), groupIndex = byName(groups);
  const safe = new Map(protectedGroups.filter(Boolean).map(name => [name, false]));
  function independent(name) {
    if (!name || name === "DIRECT") return true;
    if (safe.has(name)) return safe.get(name);
    safe.set(name, false);
    const node = nodeIndex.get(name), group = groupIndex.get(name);
    let ok = false;
    if (node) ok = independent(node["dialer-proxy"]);
    else if (group) ok = !dynamic(group) && list(group.proxies).every(independent) && independent(group[EMPTY]);
    else ok = BUILTINS.includes(name) && name !== "GLOBAL";
    safe.set(name, ok);
    return ok;
  }
  return names(nodes).filter(independent);
}

function ruleTarget(rule) {
  let end = rule.length, comma = rule.lastIndexOf(",");
  let policy = rule.slice(comma + 1).trim();
  while (/^(?:no-resolve|src)$/i.test(policy)) {
    const prior = rule.lastIndexOf(",", comma - 1);
    if (prior <= rule.indexOf(",")) break;
    end = comma;
    comma = prior;
    policy = rule.slice(comma + 1, end).trim();
  }
  return { comma, end, policy };
}
function ruleBoundary(rules) {
  let stop = rules.length;
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    const match = typeof rule === "string" && /^\s*(?:MATCH|FINAL)\s*(?:,([^,]*)|$)/i.exec(rule);
    if (!match) continue;
    stop = Math.min(stop, i);
    if (match[1] !== undefined) return { stop, original: match[1].trim() };
  }
  return { stop };
}

// 订阅可能把已知的 Netflix 域名分配给“国外媒体”。按完整域名边界识别。
const netflixDomain = /(?:^|\.)(?:fast\.com|netflix\.(?:ca|com|net)|netflix(?:investor|techblog|dnstest\d+)\.com|nflx(?:ext|img|so)\.com|nflx(?:img|search|so|video)\.net|netflix\.com\.edgesuite\.net)$/i;
function netflixDomainRule(rule) {
  const domain = /^DOMAIN(?:-SUFFIX)?,([^,]+),/i.exec(rule);
  return domain && netflixDomain.test(domain[1]);
}
function hasNetflixCondition(rule, end) {
  const set = /^(?:RULE-SET|GEOSITE|GEOIP),([^,]+),/i.exec(rule);
  return netflixDomainRule(rule) || /^DOMAIN-KEYWORD,(?:netflix|nflx),/i.test(rule) ||
    (set && isNetflixLabel(set[1]) && !/,src(?:,|$)/i.test(rule.slice(end)));
}
function serviceRule(rule, netflix, serviceNames) {
  const { comma, end, policy } = ruleTarget(rule);
  if (policy === netflix || /^SUB-RULE\s*,/i.test(rule) || /^(?:REJECT|REJECT-DROP)$/i.test(policy)) return rule;
  if (serviceNames.has(policy) || hasNetflixCondition(rule, end)) {
    return rule.slice(0, comma + 1) + netflix + rule.slice(end);
  }
  return rule;
}

// 广告组可以是手选组：只保留它原来的动作，让订阅决定拦截、放行或代理。
function adLabel(name) {
  return /广告|廣告|去廣|去广|屏蔽|拦截|攔截|阻[挡擋]|拒[绝絕]|(?:^|[^a-z0-9])(?:ads?|advertising|ad[-_ ]?(?:block(?:er)?|guard|filter)|anti[-_ ]?ad|reject(?:-drop)?|block(?:list)?)(?:$|[^a-z0-9])/i.test(name) &&
    !/白名单|白名單|allowlist|whitelist|unblock/i.test(name);
}
function adPolicies(groups, nodes) {
  const names = new Set(["REJECT", "REJECT-DROP"]);
  for (const node of nodes) if (/^reject(?:-drop)?$/i.test(node.type)) names.add(node.name);
  for (const group of groups) if (adLabel(group.name)) names.add(group.name);
  // 自定义名称的纯拒绝组也可以多层嵌套；含可选直连/代理的普通组不推断为广告组。
  let size;
  do {
    size = names.size;
    for (const g of groups) {
      if (!dynamic(g) && list(g.proxies).length && g.proxies.every(n => names.has(n)) &&
          (!g[EMPTY] || names.has(g[EMPTY]))) names.add(g.name);
    }
  } while (size !== names.size);
  return names;
}

function makeRules(src, guarded, mayPass, target, downloadProxy, netflix, serviceNames, blocked, routes) {
  const prefix = "cv_route_",
    root = "ruleset/cv-universal/",
    rejectUDP = "NETWORK,udp,REJECT";
  const udpGuard = condition => "AND,((NETWORK,udp),(" + condition + ")),REJECT";
  const subs = Object.create(null),
    subNames = new Set(Object.keys(src.subRules));

  // 仅合并相邻、同策略、无额外参数的普通域名；不会跨越例外规则或子规则边界。
  let packNumber = 0;
  function compact(entries) {
    const output = [];
    let run = [], policy;
    function flush() {
      if (run.length >= DOMAIN_PACK_MIN) {
        const key = freeName("cv_domains_" + ++packNumber, occupied, true);
        sets[key] = { type: "inline", behavior: "domain", payload: run.map(m =>
          (m[1] === "DOMAIN-SUFFIX" ? "+." : "") + m[2]) };
        output.push("RULE-SET," + key + "," + policy);
      } else {
        for (const m of run) output.push(m[0]);
      }
      run = [];
    }
    const simple = /^(DOMAIN|DOMAIN-SUFFIX),([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+),([^,]+)$/;
    for (const raw of entries) {
      const m = simple.exec(raw);
      if (run.length && (!m || m[3] !== policy)) flush();
      if (m) {
        policy = m[3];
        run.push(m);
      } else {
        output.push(raw);
      }
    }
    if (run.length) flush();
    return output;
  }

  function adRule(rule, policy) {
    const set = /^(?:RULE-SET|GEOSITE|GEOIP),([^,]+),/i.exec(rule);
    return blocked.has(policy) || !!(set && adLabel(set[1]));
  }

  function prepare(entries) {
    const normalized = [];
    for (const raw of list(entries)) {
      const rule = typeof raw === "string" && raw.trim();
      if (!rule) continue;
      normalized.push(adRule(rule, ruleTarget(rule).policy) ? rule : serviceRule(rule, netflix, serviceNames));
    }
    return DOMAIN_PACK_MIN > 0 && normalized.length >= DOMAIN_PACK_MIN ? compact(normalized) : normalized;
  }

  function append(entries, out) {
    for (const rule of entries) {
      const { end, comma, policy } = ruleTarget(rule);
      out.push(rule);
      if (!guarded.has(policy)) continue;
      if (/^(?:MATCH|FINAL|NETWORK|SUB-RULE)\s*(?:,|$)/i.test(rule)) {
        if (/^(?:MATCH|FINAL|NETWORK\s*,\s*udp\s*(?:,|$))/i.test(rule)) out.push(rejectUDP);
        continue;
      }
      const suffix = rule.slice(end),
        condition = rule.slice(0, Math.max(comma, 0)) + suffix;
      if (/[()]/.test(condition)) {
        const name = freeName("cv_udp_" + subNames.size, subNames);
        subs[name] = [rule.slice(0, comma + 1) + "REJECT" + suffix];
        out.push("SUB-RULE,(NETWORK,udp)," + name);
      } else out.push(udpGuard(condition));
    }
  }
  const sets = { ...src.ruleProviders },
    occupied = new Set();
  for (const [name, provider] of Object.entries(sets)) {
    occupied.add(name);
    const path = String(provider?.path || "").replace(/^\.\//, "");
    if (path.startsWith(root) && path.endsWith(".mrs")) occupied.add(prefix + path.slice(root.length, -4));
  }
  function remoteSet(key, file, ip) {
    const url = BASE + (ip ? "geoip/" : "geosite/") + file + ".mrs";
    const behavior = ip ? "ipcidr" : "domain";
    const existing = Object.entries(sets).find(([, p]) =>
      p?.type === "http" && p.url === url && p.format === "mrs" && p.behavior === behavior);
    if (existing) return existing[0];
    const name = freeName(prefix + key, occupied, true);
    sets[name] = {
      type: "http", behavior, format: "mrs", interval: 86400, proxy: downloadProxy, url,
      path: "./" + root + name.slice(prefix.length) + ".mrs"
    };
    return name;
  }
  const rules = [];
  const verdict = freeName("cv_netflix_route", subNames);
  const domainSet = remoteSet("netflix-domain", "netflix", false);
  const ipSet = remoteSet("netflix-ip", "netflix", true);
  const childViews = new Map();

  // DOMAIN-REGEX 使用内核的规则域名（包括嗅探结果）；no-resolve 本身不区分纯 IP 和已知域名。
  const hasHost = "(DOMAIN-REGEX,.)";
  const noHost = "(NOT,(" + hasHost + "))";
  const domainRule = /^(?:DOMAIN(?:-SUFFIX|-KEYWORD|-REGEX|-WILDCARD)?|GEOSITE),/i;
  const addressRule = /^(?:IP-CIDR6?|IP-ASN|IP-SUFFIX|GEOIP),/i;
  const classicalViews = new Map();

  function anyOf(conditions) {
    const parts = [...conditions].map(c => "(" + c + ")");
    return parts.length === 1 ? parts[0] : "(OR,(" + parts.join(",") + "))";
  }

  // 分解逻辑规则的直接子条件，括号内的嵌套条件保持完整。
  function operands(condition) {
    const body = condition.slice(condition.indexOf(",") + 1);
    if (body[0] !== "(" || !body.endsWith(")")) return [];
    const children = [];
    let start = 0, depth = 0;
    for (let i = 1; i < body.length - 1; i++) {
      if (body[i] === "(" && depth++ === 0) start = i + 1;
      if (body[i] === ")" && --depth === 0) children.push(body.slice(start, i));
    }
    return depth === 0 ? children : [];
  }

  // named 为已有域名时允许使用的条件；domain 表示该条件确实要求匹配目标域名。
  function conditionView(condition) {
    if (/,src(?:,no-resolve)?$/i.test(condition)) return { named: condition };
    if (domainRule.test(condition)) return { named: condition, domain: true };
    if (addressRule.test(condition)) return { ip: true };
    const set = /^RULE-SET,([^,]+)/i.exec(condition);
    const provider = set && sets[set[1]];
    if (provider?.behavior === "domain") return { named: condition, domain: true };
    if (provider?.behavior === "ipcidr") return { ip: true };
    if (provider?.behavior === "classical") {
      if (!classicalViews.has(set[1])) {
        // 外部混合集的内容在脚本阶段不可见，不能用它证明已知域名属于 Netflix。
        let view = { ip: true };
        if (provider.type === "inline") {
          const parts = list(provider.payload).map(conditionView);
          const named = parts.filter(v => v.named);
          if (!parts.some(v => v.ip)) view = { named: condition, domain: named.length > 0 && named.every(v => v.domain) };
          else if (named.length) {
            const key = freeName("cv_netflix_named", occupied, true);
            sets[key] = { type: "inline", behavior: "classical", payload: named.map(v => v.named) };
            view = { ip: true, named: "RULE-SET," + key, domain: named.every(v => v.domain) };
          }
        }
        classicalViews.set(set[1], view);
      }
      return classicalViews.get(set[1]);
    }
    const logic = /^(AND|OR|NOT),/i.exec(condition);
    if (!logic) return { named: condition };
    const op = logic[1].toUpperCase();
    const parts = operands(condition).map(conditionView);
    if (!parts.length) return { ip: true };
    const ip = parts.some(v => v.ip);
    if (op === "NOT") return ip ? { ip } : { named: condition };
    const named = parts.filter(v => v.named);
    if (!named.length || (op === "AND" && named.length !== parts.length)) return { ip };
    const expression = named.length === 1 ? named[0].named : op + ",(" + named.map(v => "(" + v.named + ")").join(",") + ")";
    return { ip, named: expression, domain: op === "AND" ? named.some(v => v.domain) : named.every(v => v.domain) };
  }

  // 已接管的 Netflix 地址规则从普通路径移除，连同原本附在该规则后的 UDP 保护一起迁移。
  // 进程/端口等条件继续在订阅原位置匹配；广告组与明确拒绝保持原动作。
  function priorityViews(entries, top = false) {
    const ads = [], gates = [], ordinary = [];
    const domains = new Set(top ? ["RULE-SET," + domainSet] : []);
    const addresses = new Set(top ? ["RULE-SET," + ipSet + ",no-resolve"] : []);
    const ranges = new Set();
    for (const rule of entries) {
      const { comma, end, policy } = ruleTarget(rule);
      if (/^SUB-RULE,/i.test(rule)) {
        const child = childView(policy);
        const call = rule.slice(0, comma + 1);
        if (child.ads) ads.push(call + child.ads);
        const scope = rule.slice("SUB-RULE,".length, comma).trim();
        const parent = conditionView(scope.slice(1, -1));
        if (parent.ip && (child.gates || child.netAction)) {
          const byIP = "(AND,(" + noHost + "," + scope + "))";
          const byName = parent.named && "(AND,(" + hasHost + ",(" + parent.named + ")))";
          const active = byName ? "(OR,(" + byName + "," + byIP + "))" : byIP;
          if (child.gates) gates.push("SUB-RULE," + active + "," + child.gates);
          ordinary.push("SUB-RULE," + active + "," + policy);
          // 父条件仅靠目标 IP 命中时，已知域名仍可使用子表内的其他订阅策略。
          const neutral = withoutNetflix(policy);
          if (neutral) {
            const hostOnly = [hasHost, scope];
            if (parent.named) hostOnly.push("(NOT,((" + parent.named + ")))");
            ordinary.push("SUB-RULE,(AND,(" + hostOnly.join(",") + "))," + neutral);
          }
          continue;
        }
        if (child.gates) gates.push(call + child.gates);
      } else if (adRule(rule, policy)) {
        ads.push(rule);
      } else if (policy === netflix && !/,src(?:,|$)/i.test(rule.slice(end))) {
        const condition = rule.slice(0, comma) + rule.slice(end);
        const view = conditionView(condition);
        if (view.domain) domains.add(view.named);
        if (view.ip) {
          if (view.named && !view.domain) {
            ordinary.push("AND,(" + hasHost + ",(" + view.named + "))," + netflix);
          }
          const cidr = /^IP-CIDR6?,([^,]+),/i.exec(rule);
          if (cidr) ranges.add(cidr[1]);
          else addresses.add(condition);
          continue;
        }
      }
      ordinary.push(rule);
    }
    if (ranges.size) {
      const key = freeName("cv_netflix_subscription_ip", occupied, true);
      sets[key] = { type: "inline", behavior: "ipcidr", payload: [...ranges] };
      addresses.add("RULE-SET," + key + ",no-resolve");
    }
    const branches = [];
    if (domains.size) branches.push("(AND,(" + hasHost + "," + anyOf(domains) + "))");
    if (addresses.size) branches.push("(AND,(" + noHost + "," + anyOf(addresses) + "))");
    if (branches.length) {
      const condition = branches.length === 1 ? branches[0] : "(OR,(" + branches.join(",") + "))";
      gates.unshift("SUB-RULE," + condition + "," + verdict,
        "AND,((NETWORK,udp)," + condition + "),REJECT");
    }
    return { ads, gates, ordinary };
  }

  const neutralTables = new Map();
  function withoutNetflix(name) {
    if (neutralTables.has(name)) return neutralTables.get(name);
    neutralTables.set(name, null);
    const retained = [];
    for (const rule of childView(name).entries || []) {
      const { comma, policy } = ruleTarget(rule);
      if (/^SUB-RULE,/i.test(rule)) {
        const child = withoutNetflix(policy);
        if (child) retained.push(rule.slice(0, comma + 1) + child);
      } else if (policy !== netflix || adRule(rule, policy)) retained.push(rule);
    }
    if (!retained.length) return null;
    const key = freeName("cv_original_" + name, subNames);
    subs[key] = [];
    append(retained, subs[key]);
    neutralTables.set(name, key);
    return key;
  }

  function childView(name) {
    if (childViews.has(name)) return childViews.get(name);
    const view = {};
    childViews.set(name, view);
    if (!Object.prototype.hasOwnProperty.call(src.subRules, name)) return view;
    const entries = prepare(src.subRules[name]);
    subs[name] = [];
    view.entries = entries;
    view.netAction = entries.some(rule => {
      const { policy } = ruleTarget(rule);
      return /^SUB-RULE,/i.test(rule) ? childView(policy).netAction : policy === netflix;
    });
    const parts = priorityViews(entries);
    append(parts.ordinary, subs[name]);
    if (parts.ads.length) {
      view.ads = freeName("cv_netflix_ads_" + name, subNames);
      subs[view.ads] = [];
      append(parts.ads, subs[view.ads]);
    }
    if (parts.gates.length) {
      view.gates = freeName("cv_netflix_scope_" + name, subNames);
      subs[view.gates] = parts.gates;
    }
    return view;
  }

  const entries = prepare(src.rules);
  const priority = priorityViews(entries, true);
  const subscriptionAds = [];
  append(priority.ads, subscriptionAds);
  subs[verdict] = subscriptionAds.concat("MATCH," + netflix);
  for (const rule of priority.gates) rules.push(rule);
  for (const name of Object.keys(src.subRules)) childView(name);
  if (ENABLE_AD_BLOCK) {
    const ads = remoteSet("ads", "category-ads-all", false);
    // 上游也收录了 Instagram 的 Graph API，保留给 Instagram 分组。
    rules.push("AND,((RULE-SET," + ads + "),(NOT,((DOMAIN-SUFFIX,graph.instagram.com))),(NOT,((DOMAIN-SUFFIX,graph-fallback.instagram.com)))),REJECT");
  }

  if (ENABLE_CUSTOM_RULES) {
    rules.push("DOMAIN,localhost,DIRECT", "DOMAIN-SUFFIX,local,DIRECT", "DOMAIN-SUFFIX,lan,DIRECT");
    rules.push("RULE-SET," + remoteSet("private-domain", "private", false) + ",DIRECT");
    rules.push("RULE-SET," + remoteSet("private-ip", "private", true) + ",DIRECT,no-resolve");
    for (const domain of DIRECT_AI_DOMAINS) rules.push("DOMAIN-SUFFIX," + domain + ",DIRECT");
  }

  // 只有命中服务集才提前检查订阅的拒绝和广告策略。其他请求仍按原订阅顺序匹配。
  const conditions = [], serviceRules = [];
  function route(condition, policy) {
    conditions.push(condition);
    serviceRules.push(condition + "," + policy);
    if (guarded.has(policy)) serviceRules.push(udpGuard(condition));
  }
  for (const { key, file } of SERVICES) {
    if (key === "google") {
      for (const domain of GOOGLE_CN_DOMAINS) route("DOMAIN-SUFFIX," + domain, routes.google);
    }
    route("RULE-SET," + remoteSet(key, file || key, false), routes[key]);
    if (key === "telegram") {
      const ip = remoteSet("telegram-ip", "telegram", true);
      route("AND,(" + noHost + ",(RULE-SET," + ip + ",no-resolve))", routes.telegram);
    }
  }
  const serviceTable = freeName("cv_services", subNames);
  subs[serviceTable] = subscriptionAds.concat(serviceRules);
  // 专属服务可以同时属于 cn 域名集，先按服务分流，再判断通用地域。
  rules.push("SUB-RULE," + anyOf(conditions) + "," + serviceTable);
  append(priority.ordinary, rules);
  if (ENABLE_CUSTOM_RULES) {
    for (const key of ["apple", "microsoft", "steam@cn", "category-games@cn"]) {
      rules.push("RULE-SET," + remoteSet(key, key, false) + ",DIRECT");
    }
    rules.push("RULE-SET," + remoteSet("cn-domain", "cn", false) + ",DIRECT");
  }
  // 明确的国外域名优先于按解析 IP 判断所在地。
  const foreign = remoteSet("foreign", "geolocation-!cn", false);
  append(["RULE-SET," + foreign + "," + routes.foreign], rules);
  if (ENABLE_CUSTOM_RULES) rules.push("RULE-SET," + remoteSet("cn-ip", "cn", true) + ",DIRECT");
  rules.push("MATCH," + target);
  if (!FOLLOW_SUBSCRIPTION_MATCH || !mayPass.has(target)) rules.push(rejectUDP);
  return { rules, "sub-rules": subs, "rule-providers": sets };
}


// 删除机场菜单时只保留节点链、下载通道和 DNS 所依赖的隐藏组。
function requiredGroups(input, ruleProviders) {
  const groups = byName(list(input["proxy-groups"]));
  const needed = new Set();
  function keep(name) {
    if (needed.has(name) || !groups.has(name)) return;
    needed.add(name);
    const group = groups.get(name);
    for (const child of list(group.proxies)) keep(child);
    keep(group[EMPTY]);
  }
  for (const node of list(input.proxies)) keep(node["dialer-proxy"]);
  for (const p of Object.values(input["proxy-providers"] || {})) {
    keep(p.proxy);
    keep(p["dialer-proxy"]);
    keep(p.override?.["dialer-proxy"]);
    for (const node of list(p.payload)) keep(node["dialer-proxy"]);
  }
  for (const p of Object.values(ruleProviders)) keep(p.proxy);
  const dns = JSON.stringify(input.dns || {});
  for (const name of groups.keys()) if (dns.includes("#" + name)) keep(name);
  return [...needed].map(name => ({ ...groups.get(name), hidden: true }));
}

// 保留规则但移除原策略组时，转换动作，保持规则条件、子规则名和尾部参数不变。
function remapSubscription(source, originalGroups, proxies, main, netflix, fallback, routes) {
  const blocked = adPolicies(originalGroups, proxies);
  const targets = new Map();
  for (const g of originalGroups) {
    const names = list(g.proxies);
    const service = [FOREIGN, ...SERVICES].find(s => matchesService(g, s));
    let target = main;
    if (!dynamic(g) && names.length && names.every(n => n === "DIRECT")) target = "DIRECT";
    else if (blocked.has(g.name)) target = "REJECT";
    else if (isNetflixLabel(g.name)) target = netflix;
    else if (service) target = routes[service.key];
    else if (isCatchall(g)) target = fallback;
    targets.set(g.name, target);
  }
  function rewrite(rule) {
    if (typeof rule !== "string" || /^\s*SUB-RULE\s*,/i.test(rule)) return rule;
    const { policy, comma, end } = ruleTarget(rule);
    if (!targets.has(policy)) return rule;
    return rule.slice(0, comma + 1) + targets.get(policy) + rule.slice(end);
  }
  source.rules = source.rules.map(rewrite);
  source.subRules = Object.fromEntries(Object.entries(source.subRules).map(
    ([key, rules]) => [key, list(rules).map(rewrite)]
  ));
  return targets;
}

function main(input, profileName) {
  if (!input || typeof input !== "object") throw new Error("订阅配置无效。");
  if (input[APPLIED] === true) return input;
  const proxies = list(input.proxies);
  const providers = input["proxy-providers"] || {};
  const providerNames = Object.keys(providers);
  const incoming = list(input.rules);
  const boundary = ruleBoundary(incoming);
  const originalSets = input["rule-providers"] || {};
  // 即使关闭订阅路由，DNS 仍可能引用订阅规则集。
  const dns = JSON.stringify(input.dns || {});
  const source = {
    rules: KEEP_SUBSCRIPTION_RULES ? incoming.slice(0, boundary.stop) : [],
    ruleProviders: KEEP_SUBSCRIPTION_RULES ? originalSets : Object.fromEntries(
      Object.entries(originalSets).filter(([key]) => dns.includes("rule-set:") && dns.includes(key))
    ),
    subRules: KEEP_SUBSCRIPTION_RULES ? input["sub-rules"] || {} : {}
  };
  const airportGroups = list(input["proxy-groups"]);
  const originalGroups = KEEP_SUBSCRIPTION_GROUPS ? airportGroups : requiredGroups(input, source.ruleProviders);
  const groups = originalGroups.map(g => ({ ...g }));
  const subscriptionGroups = KEEP_SUBSCRIPTION_GROUPS ? groups.slice() : [];
  const used = new Set([...BUILTINS, ...providerNames, ...names(groups), ...names(proxies)]);
  const ordinaryNodes = proxies.filter(p =>
    p?.name && p.type && !NON_PROXY.includes(p.type.toLowerCase()) &&
    !BUILTINS.includes(p.name) && !INFO.test(p.name));
  const nodes = proxies.filter(p => !["direct", "reject", "dns"].includes(p.type));
  let original = boundary.original;
  const originalMatchGroup = subscriptionGroups.find(g => g.name === original);
  const dedicated = g => isCatchall(g) && !isServiceGroup(g);
  let fallbackGroup = originalMatchGroup && dedicated(originalMatchGroup) ? originalMatchGroup : subscriptionGroups.find(dedicated);
  // 自定义名字只在该组专用于 MATCH、且不是通用节点选择器时识别为兜底组。
  if (!fallbackGroup && originalMatchGroup && !isServiceGroup(originalMatchGroup) &&
      !isSelector(originalMatchGroup) &&
      !pointsTo(subscriptionGroups, original) && !proxies.some(p => p["dialer-proxy"] === original)) {
    const elsewhere = r => typeof r === "string" && ruleTarget(r).policy === original;
    if (!source.rules.some(elsewhere) && !Object.values(source.subRules).some(rs => list(rs).some(elsewhere)))
      fallbackGroup = originalMatchGroup;
  }

  // 只有一个总开关。地区组、广告组和其他订阅专用组不能充当总开关。
  const selector = subscriptionGroups.find(g => cleanName(g.name) === "节点选择") ||
    subscriptionGroups.find(isSelector);
  const mainGroup = selectableGroup(selector, "🚀 节点选择", groups, used);
  const originalIndex = byName(subscriptionGroups);
  const netflixGroups = subscriptionGroups.filter(g => isNetflixLabel(g.name));
  const serviceNames = new Set(names(netflixGroups));
  const netflixOriginal = netflixGroups.find(g => /^(?:netflix|奈[飞飛]|[网網][飞飛]|nf|nflx)$/i.test(cleanName(g.name))) || netflixGroups[0];
  const netflix = selectableGroup(originalIndex.get(netflixOriginal?.name), "🎬 Netflix", groups, used);
  const catchall = selectableGroup(fallbackGroup, "🐟 漏网之鱼", groups, used);
  const routes = {};
  const followers = [netflix, catchall];
  for (const service of [FOREIGN, ...SERVICES]) {
    const existing = subscriptionGroups.find(g => matchesService(g, service));
    const group = selectableGroup(existing, service.label, groups, used);
    followers.push(group);
    routes[service.key] = group.name;
  }

  // 不把依赖服务组的选项接回总入口，包括间接引用和节点的 dialer-proxy。
  const protectedNames = [mainGroup.name, ...names(followers)];
  const baseChoices = independentChainNames(ordinaryNodes, originalGroups, protectedNames);
  const independent = new Set(baseChoices);
  const unsafeNodes = ordinaryNodes.filter(p => !independent.has(p.name));
  const blocked = upstream(groups, unsafeNodes, {}, protectedNames);
  const dependent = upstream(groups, unsafeNodes, providers, protectedNames, {
    allow: p => blocked.has(p.override?.["dialer-proxy"]) ||
      list(p.payload).some(node => blocked.has(node["dialer-proxy"]))
  });
  const safeProviders = providerNames.filter(key => !dependent.has(providers[key]));
  const automatic = names(subscriptionGroups.filter(g =>
    ["url-test", "fallback"].includes(g.type) && !dependent.has(g.name) &&
    !isServiceGroup(g) && !isCatchall(g) && !adLabel(g.name)));
  // 筛选条件可能把「节点选择」或手选节点也过滤掉。保留原筛选组作为可选子策略。
  function expand(group, first, choices) {
    if (unsafeNodes.length && allNodes(group)) {
      delete group["include-all"];
      delete group["include-all-proxies"];
      choices = unique(choices.concat(baseChoices));
    }
    if (safeProviders.length !== providerNames.length) {
      delete group["include-all"];
      delete group["include-all-providers"];
      if (group.use) group.use = group.use.filter(key => safeProviders.includes(key));
    }
    if (group.filter || group["exclude-filter"] || group["exclude-type"]) {
      if (choices.length || dynamic(group)) {
        const filtered = addVariant(groups, group, "订阅筛选", used);
        filtered.proxies = choices;
        if (dependent.has(filtered[EMPTY])) filtered[EMPTY] = "REJECT";
        choices = [filtered.name];
      }
      for (const key of ["filter", "exclude-filter", "exclude-type", "include-all",
        "include-all-proxies", "include-all-providers", "use"]) delete group[key];
    }
    group.proxies = unique([...(first ? [first] : []), ...choices, ...automatic, ...baseChoices]);
    if (safeProviders.length && !allProviders(group)) group.use = safeProviders.slice();
    if (!group.proxies.length && !dynamic(group)) group.proxies.push("REJECT");
    group[EMPTY] = "REJECT";
    if (first) group[DEFAULT] = first;
    else if (dependent.has(group[DEFAULT])) delete group[DEFAULT];
  }
  expand(mainGroup, null, list(mainGroup.proxies).filter(n => !dependent.has(n)));
  // 只过滤一次主组，避免兜底另建一份有独立选择状态的「节点选择」。
  restrictFallback(groups, proxies, used, mainGroup);
  for (const group of followers) {
    const choices = list(group.proxies);
    expand(group, mainGroup.name, group === catchall ? choices.filter(n => !dependent.has(n)) : choices);
  }

  if (!KEEP_SUBSCRIPTION_GROUPS) {
    const targets = remapSubscription(source, airportGroups, proxies,
      mainGroup.name, netflix.name, catchall.name, routes);
    original = targets.get(original) || original;
  }
  const validOriginal = original && (groups.some(g => g.name === original) || proxies.some(p => p.name === original) || BUILTINS.includes(original));
  const separateMatch = FOLLOW_SUBSCRIPTION_MATCH && validOriginal && original !== catchall.name &&
    (original === "GLOBAL" || (fallbackGroup && originalIndex.has(original)));
  if (FOLLOW_SUBSCRIPTION_MATCH && validOriginal && original !== catchall.name && !separateMatch) {
    catchall.proxies = unique([original, ...catchall.proxies]);
    catchall[DEFAULT] = original;
  }
  restrictFallback(groups, proxies, used, catchall, mainGroup);
  const target = separateMatch ? original : catchall.name;
  const index = byName(groups);
  const policies = new Set([...names(nodes), ...index.keys()]);
  const isPass = p => ["pass", "pass-rule"].includes(String(p?.type).toLowerCase());
  const allow = p =>
    p.type !== "inline" || list(p.payload).some(isPass) || p.override?.["override-expr"]?.length;
  const mayPass = upstream(
    [...index.values()],
    proxies.filter(isPass),
    providers,
    ["PASS", "PASS-RULE", "GLOBAL"],
    { allow }
  );
  for (const policy of mayPass) policies.delete(policy);

  return {
    ...input,
    ...(ENABLE_IPV6 === null ? {} : {
      ipv6: ENABLE_IPV6,
      dns: { ...input.dns, ipv6: ENABLE_IPV6 }
    }),
    ...makeRules(source, policies, mayPass, target, mainGroup.name,
      netflix.name, serviceNames, adPolicies(originalGroups, proxies), routes),
    mode: "rule",
    "proxy-groups": [mainGroup, ...groups.filter(g => g !== mainGroup)],
    [APPLIED]: true
  };
}
