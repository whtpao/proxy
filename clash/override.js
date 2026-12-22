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
const BASE = "https://raw.githubusercontent.com/whtpao/proxy-config/main/clash/mrs/";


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

// 从代理组及其下级组排除直连、放行和空组回退。只有通用兜底可以单独沿用订阅。
function restrictProxy(groups, proxies, used, root, shared) {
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
// MetaCubeX 专属服务快照，来源为本仓库 ebf5b85 的 MRS。保留精确域名与后缀的区别。
// 客户端仍会加载每日更新的远程集合，固定快照在下载失败时保护已知域名和网段。
const SERVICE_BACKUP = {
  "netflix-domain": [
    "+.fast.com", "+.netflix.ca", "+.netflix.com", "+.netflix.com.edgesuite.net", "+.netflix.net",
    "+.netflixdnstest0.com", "+.netflixdnstest1.com", "+.netflixdnstest10.com", "+.netflixdnstest2.com",
    "+.netflixdnstest3.com", "+.netflixdnstest4.com", "+.netflixdnstest5.com", "+.netflixdnstest6.com",
    "+.netflixdnstest7.com", "+.netflixdnstest8.com", "+.netflixdnstest9.com", "+.netflixinvestor.com",
    "+.netflixtechblog.com", "+.nflxext.com", "+.nflximg.com", "+.nflximg.net", "+.nflxsearch.net", "+.nflxso.net",
    "+.nflxvideo.net"
  ],
  "netflix-ip": [
    "9.187.0.0/16", "9.188.0.0/16", "23.246.0.0/18", "37.77.184.0/21", "45.57.0.0/17", "64.120.128.0/18",
    "64.120.192.0/19", "64.120.224.0/21", "64.120.234.0/23", "64.120.236.0/22", "64.120.240.0/20", "66.197.133.0/24",
    "66.197.134.0/23", "66.197.136.0/21", "66.197.147.0/24", "66.197.148.0/22", "66.197.154.0/23", "66.197.156.0/22",
    "66.197.160.0/20", "66.197.182.0/23", "66.197.186.0/23", "66.197.188.0/22", "66.197.192.0/18", "69.53.224.0/20",
    "69.53.240.0/21", "69.53.248.0/23", "69.53.250.0/24", "69.53.252.0/22", "108.175.32.0/20", "185.2.220.0/22",
    "185.9.188.0/22", "192.173.64.0/18", "198.38.96.0/19", "198.45.48.0/20", "207.45.72.0/22", "208.75.76.0/22",
    "2607:fb10::/32", "2620:10c:7000::/44", "2a00:86c0::/38", "2a00:86c0:405::/48", "2a00:86c0:406::/47",
    "2a00:86c0:408::/45", "2a00:86c0:410::/44", "2a00:86c0:422::/47", "2a00:86c0:424::/46", "2a00:86c0:428::/45",
    "2a00:86c0:430::/44", "2a00:86c0:443::/48", "2a00:86c0:444::/46", "2a00:86c0:448::/45", "2a00:86c0:450::/44",
    "2a00:86c0:460::/43", "2a00:86c0:480::/41", "2a00:86c0:500::/40", "2a00:86c0:600::/39", "2a00:86c0:800::/37",
    "2a00:86c0:1000::/36", "2a00:86c0:2000::/35", "2a00:86c0:4000::/34", "2a00:86c0:8000::/33",
    "2a03:5640:1000::/36", "2a03:5640:2000::/35", "2a03:5640:4000::/34", "2a03:5640:8000::/34",
    "2a03:5640:c000::/35", "2a03:5640:e000::/36", "2a03:5640:f041::/48", "2a03:5640:f043::/48",
    "2a03:5640:f044::/48", "2a03:5640:f04b::/48", "2a03:5640:f055::/48", "2a03:5640:f056::/47",
    "2a03:5640:f058::/45", "2a03:5640:f060::/43", "2a03:5640:f080::/41", "2a03:5640:f140::/47",
    "2a03:5640:f142::/48", "2a03:5640:f155::/48", "2a03:5640:f156::/47", "2a03:5640:f158::/45",
    "2a03:5640:f160::/43", "2a03:5640:f180::/41", "2a03:5640:f233::/48", "2a03:5640:f234::/48",
    "2a03:5640:f236::/48", "2a03:5640:f238::/45", "2a03:5640:f240::/42", "2a03:5640:f280::/41",
    "2a03:5640:f300::/47", "2a03:5640:f309::/48", "2a03:5640:f30a::/47", "2a03:5640:f30c::/47",
    "2a03:5640:f310::/44", "2a03:5640:f320::/43", "2a03:5640:f340::/42", "2a03:5640:f380::/41",
    "2a03:5640:f400::/40", "2a03:5640:f501::/48", "2a03:5640:f506::/48", "2a03:5640:f523::/48",
    "2a03:5640:f526::/47", "2a03:5640:f528::/45", "2a03:5640:f536::/47", "2a03:5640:f538::/45",
    "2a03:5640:f540::/43", "2a03:5640:f561::/48", "2a03:5640:f562::/47", "2a03:5640:f564::/46",
    "2a03:5640:f568::/45", "2a03:5640:f571::/48", "2a03:5640:f572::/47", "2a03:5640:f574::/46",
    "2a03:5640:f578::/45", "2a03:5640:f580::/47", "2a03:5640:f583::/48", "2a03:5640:f584::/46",
    "2a03:5640:f588::/45", "2a03:5640:f590::/44", "2a03:5640:f5a0::/43", "2a03:5640:f5c0::/42",
    "2a03:5640:f600::/39", "2a03:5640:f800::/37"
  ],
  "ai": [
    "+.agentclientprotocol.com", "+.ai.meta.com", "+.ai.studio", "+.aicode.googleapis.com", "+.aida.googleapis.com",
    "+.aidemos.meta.com", "+.aisandbox-pa.googleapis.com", "+.aistudio.google.com", "+.ant.dev", "+.anthropic.com",
    "+.anthropic.team", "+.antigravity-unleash.goog", "+.antigravity.google", "+.antigravity.google.com",
    "+.antspace.dev", "+.anythingllm.com", "+.arena.ai", "+.artificialanalysis.ai", "+.bard.google.com",
    "+.bolt.new", "+.cerebras.ai", "+.chat.com", "+.chatbotclaude.com", "+.chatgpt.com", "+.chatgpt.livekit.cloud",
    "+.chatgpt.site", "+.chutes.ai", "+.cici.com", "+.ciciai.com", "+.ciciaicdn.com", "+.clau.de", "+.claude.ai",
    "+.claude.app", "+.claude.com", "+.claude.dev", "+.claude.new", "+.claude.site", "+.claudeacademy.com",
    "+.claudemcpclient.com", "+.claudemcpcontent.com", "+.claudepages.dev", "+.claudestudio.com",
    "+.claudeusercontent.com", "+.clawhub.ai", "+.cline.bot", "+.clipdrop.co", "+.codeium.com", "+.codeiumdata.com",
    "+.coderabbit.ai", "+.coderabbit.gallery.vsassets.io", "+.cohere.ai", "+.cohere.com", "+.comfy.org",
    "+.comfyci.org", "+.comfyregistry.org", "+.commandcode.ai", "+.context7.com", "+.copilot-stg.com",
    "+.copilot.cloud.microsoft", "+.copilot.com", "+.copilot.microsoft.com", "+.coze.com", "+.crewai.com",
    "+.crixet.com", "+.cursor-cdn.com", "+.cursor.com", "+.cursor.sh", "+.cursorapi.com", "+.cursorvm.com",
    "+.deepmind.com", "+.deepmind.google", "+.deepwiki.com", "+.deepwiki.org", "+.devin.ai", "+.diabrowser.com",
    "+.diabrowser.engineering", "+.dify.ai", "+.dola.com", "+.dreamgen.com", "+.duck.ai", "+.elevenlabs.com",
    "+.elevenlabs.io", "+.elevenlabsusercontent.com", "+.envato-static.com", "+.envato.com",
    "+.envatousercontent.com", "+.flow.google", "+.flow.google.com", "+.g.ai", "+.gateway.ai.cloudflare.com",
    "+.geller-pa.googleapis.com", "+.gemini.google", "+.gemini.google.com", "+.gemini.gstatic.com", "+.gemma.ai",
    "+.generativeai.google", "+.generativelanguage.googleapis.com", "+.githubcopilot.com", "+.grazie.ai",
    "+.grazie.aws.intellij.net", "+.grok.com", "+.grok.x.com", "+.grokbot.com", "+.grokipedia.com", "+.groq.com",
    "+.h2o.ai", "+.hf.co", "+.hf.space", "+.host.livekit.cloud", "+.huggingface.co", "+.jasper.ai", "+.jetbrains.ai",
    "+.jules.google", "+.jules.google.com", "+.kiro.dev", "+.kling.ai", "+.labs.google", "+.labs.google.com",
    "+.labstailwind.pa.googleapis.com", "+.langchain.com", "+.liveperson.net", "+.llama.com", "+.lmstudio.ai",
    "+.lovable.app", "+.lovable.dev", "+.lovableproject.com", "+.lovart.ai", "+.lpsnmedia.net", "+.magnific.com",
    "+.makersuite.google.com", "+.manus.im", "+.manuscdn.com", "+.marscode.com", "+.meta.ai",
    "+.metaaiusercontent.com", "+.metaaivm.com", "+.midjourney.com", "+.mistral.ai", "+.mozilla.ai", "+.muse.ai",
    "+.notebook.google", "+.notebook.google.com", "+.notebooklm.google", "+.notebooklm.google.com", "+.notegpt.io",
    "+.nousresearch.com", "+.novelai.net", "+.oaistatic.com", "+.oaistatsig.com", "+.oaiusercontent.com",
    "+.ollama.com", "+.opal.google", "+.opal.google.com", "+.openai.com", "+.openai.com.cdn.cloudflare.net",
    "+.openai.org", "+.openaifoundation.org", "+.openaimerge.com", "+.openart.ai", "+.openclaw.ai", "+.opencode.ai",
    "+.openrouter.ai", "+.openspec.dev", "+.oystermercury.top", "+.perplexity.ai", "+.perplexity.com",
    "+.plannotator.ai", "+.poe.com", "+.poecdn.net", "+.pplx.ai", "+.proactivebackend-pa.googleapis.com",
    "+.robinfrontend-pa.googleapis.com", "+.searchgpt.com", "+.sider.ai", "+.sora.com", "+.spicywriter.com",
    "+.stitch.withgoogle.com", "+.suno.ai", "+.suno.com", "+.syntx.ai", "+.tabbit.ai", "+.talkai.info",
    "+.tapnow.ai", "+.themeforest.net", "+.trae.ai", "+.tripo3d.ai", "+.turn.livekit.cloud", "+.typesafe.ai",
    "+.undetectable.ai", "+.v0.app", "+.v0.dev", "+.vibes.ai", "+.windsurf.build", "+.windsurf.com", "+.x.ai",
    "+.youmind.ai", "+.youmind.com", "+.youmind.site", "ai.google.dev", "aicode.clients.google.com",
    "aicode.clients6.google.com", "alkalicore-pa.clients.google.com", "alkalicore-pa.clients6.google.com",
    "alkalimakersuite-pa.clients.google.com", "alkalimakersuite-pa.clients6.google.com",
    "antigravity-pa.googleapis.com", "antigravity.googleapis.com", "antigravity.static.usercontent.goog",
    "appsgenaiserver-pa.clients.google.com", "appsgenaiserver-pa.clients6.google.com",
    "appsgenaiserver-pa.googleapis.com", "browser-intake-datadoghq.com", "cloudaicompanion.googleapis.com",
    "cloudcode-pa.googleapis.com", "copilot-proxy.githubusercontent.com",
    "copilot-telemetry-service.githubusercontent.com", "copilot-telemetry.githubusercontent.com",
    "copilot-workspace.githubnext.com", "copilotprodattachments.blob.core.windows.net",
    "daily-cloudcode-pa.googleapis.com", "geminiweb-pa.clients.google.com", "geminiweb-pa.clients6.google.com",
    "http-intake.logs.us5.datadoghq.com", "notebooklm-pa.googleapis.com", "notebooklm.googleapis.com",
    "o1158394.ingest.us.sentry.io", "o207216.ingest.sentry.io", "o207216.ingest.us.sentry.io",
    "o33249.ingest.sentry.io", "o33249.ingest.us.sentry.io", "openai.qualtrics.com", "openaiapi-site.azureedge.net",
    "openaiassets.blob.core.windows.net", "openaicom-api-bdcpf8c6d2e9atf6.z01.azurefd.net", "openaicom.imgix.net",
    "openaicomproductionae4b.blob.core.windows.net", "ppl-ai-file-upload.s3.amazonaws.com",
    "pplx-res.cloudinary.com", "production-copilot-host-westus.webpubsub.azure.com",
    "production-openaicom-storage.azureedge.net", "servd-anthropic-website.b-cdn.net",
    "webchannel-alkalimakersuite-pa.clients.google.com", "webchannel-alkalimakersuite-pa.clients6.google.com"
  ],
  "youtube": [
    "+.ads.youtube.com", "+.ggpht.cn", "+.ggpht.com", "+.googlevideo.com", "+.wide-youtube.l.google.com",
    "+.withyoutube.com", "+.youtu.be", "+.youtube", "+.youtube-3rd-party.com", "+.youtube-nocookie.com",
    "+.youtube-ui.l.google.com", "+.youtube.ae", "+.youtube.al", "+.youtube.am", "+.youtube.at", "+.youtube.az",
    "+.youtube.ba", "+.youtube.be", "+.youtube.bg", "+.youtube.bh", "+.youtube.bo", "+.youtube.by", "+.youtube.ca",
    "+.youtube.cat", "+.youtube.ch", "+.youtube.cl", "+.youtube.co", "+.youtube.co.ae", "+.youtube.co.at",
    "+.youtube.co.cr", "+.youtube.co.hu", "+.youtube.co.id", "+.youtube.co.il", "+.youtube.co.in", "+.youtube.co.jp",
    "+.youtube.co.ke", "+.youtube.co.kr", "+.youtube.co.ma", "+.youtube.co.nz", "+.youtube.co.th", "+.youtube.co.tz",
    "+.youtube.co.ug", "+.youtube.co.uk", "+.youtube.co.ve", "+.youtube.co.za", "+.youtube.co.zw", "+.youtube.com",
    "+.youtube.com.ar", "+.youtube.com.au", "+.youtube.com.az", "+.youtube.com.bd", "+.youtube.com.bh",
    "+.youtube.com.bo", "+.youtube.com.br", "+.youtube.com.by", "+.youtube.com.co", "+.youtube.com.do",
    "+.youtube.com.ec", "+.youtube.com.ee", "+.youtube.com.eg", "+.youtube.com.es", "+.youtube.com.gh",
    "+.youtube.com.gr", "+.youtube.com.gt", "+.youtube.com.hk", "+.youtube.com.hn", "+.youtube.com.hr",
    "+.youtube.com.jm", "+.youtube.com.jo", "+.youtube.com.kw", "+.youtube.com.lb", "+.youtube.com.lv",
    "+.youtube.com.ly", "+.youtube.com.mk", "+.youtube.com.mt", "+.youtube.com.mx", "+.youtube.com.my",
    "+.youtube.com.ng", "+.youtube.com.ni", "+.youtube.com.om", "+.youtube.com.pa", "+.youtube.com.pe",
    "+.youtube.com.ph", "+.youtube.com.pk", "+.youtube.com.pt", "+.youtube.com.py", "+.youtube.com.qa",
    "+.youtube.com.ro", "+.youtube.com.sa", "+.youtube.com.sg", "+.youtube.com.sv", "+.youtube.com.tn",
    "+.youtube.com.tr", "+.youtube.com.tw", "+.youtube.com.ua", "+.youtube.com.uy", "+.youtube.com.ve",
    "+.youtube.cr", "+.youtube.cz", "+.youtube.de", "+.youtube.dk", "+.youtube.ee", "+.youtube.es", "+.youtube.fi",
    "+.youtube.fr", "+.youtube.ge", "+.youtube.googleapis.com", "+.youtube.gr", "+.youtube.gt", "+.youtube.hk",
    "+.youtube.hr", "+.youtube.hu", "+.youtube.ie", "+.youtube.in", "+.youtube.iq", "+.youtube.is", "+.youtube.it",
    "+.youtube.jo", "+.youtube.jp", "+.youtube.kr", "+.youtube.kz", "+.youtube.la", "+.youtube.lk", "+.youtube.lt",
    "+.youtube.lu", "+.youtube.lv", "+.youtube.ly", "+.youtube.ma", "+.youtube.md", "+.youtube.me", "+.youtube.mk",
    "+.youtube.mn", "+.youtube.mx", "+.youtube.my", "+.youtube.ng", "+.youtube.ni", "+.youtube.nl", "+.youtube.no",
    "+.youtube.pa", "+.youtube.pe", "+.youtube.ph", "+.youtube.pk", "+.youtube.pl", "+.youtube.pr", "+.youtube.pt",
    "+.youtube.qa", "+.youtube.ro", "+.youtube.rs", "+.youtube.ru", "+.youtube.sa", "+.youtube.se", "+.youtube.sg",
    "+.youtube.si", "+.youtube.sk", "+.youtube.sn", "+.youtube.soy", "+.youtube.sv", "+.youtube.tn", "+.youtube.tv",
    "+.youtube.ua", "+.youtube.ug", "+.youtube.uy", "+.youtube.vn", "+.youtubeeducation.com",
    "+.youtubeembeddedplayer.googleapis.com", "+.youtubefanfest.com", "+.youtubegaming.com", "+.youtubego.co.id",
    "+.youtubego.co.in", "+.youtubego.com", "+.youtubego.com.br", "+.youtubego.id", "+.youtubego.in",
    "+.youtubei.googleapis.com", "+.youtubekids.com", "+.youtubemobilesupport.com", "+.yt.be", "+.ytimg.com",
    "yt3.googleusercontent.com"
  ],
  "google": [
    "+.0emm.com", "+.1e100.net", "+.1ucrs.com", "+.265.com", "+.2mdn-cn.net", "+.2mdn.net", "+.466453.com",
    "+.actifio.com", "+.adgoogle.net", "+.admeld.com", "+.admob-cn.com", "+.admob.com", "+.ads.youtube.com",
    "+.adsense.com", "+.adsensecustomsearchads.com", "+.adsenseformobileapps.com", "+.adservice.google.com",
    "+.adtrafficquality.google", "+.advertisercommunity.com", "+.advertiserscommunity.com",
    "+.adwords-community.com", "+.adwords.com", "+.adwordsexpress.com", "+.ai.studio", "+.analytics-alv.google.com",
    "+.android", "+.android.com", "+.androidify.com", "+.angulardart.org", "+.api.ai", "+.apigee.com",
    "+.app-ads-services.com", "+.app-analytics-services-att.com", "+.app-analytics-services.com",
    "+.app-measurement-cn.com", "+.app-measurement.com", "+.appbridge.ca", "+.appbridge.io", "+.appbridge.it",
    "+.appspot.com", "+.apture.com", "+.area120.com", "+.asp-cc.com", "+.autodraw.com", "+.bandpage.com",
    "+.baselinestudy.com", "+.baselinestudy.org", "+.bazel.build", "+.bdn.dev", "+.beatthatquote.com", "+.blink.org",
    "+.blogblog.com", "+.blogger.com", "+.blogspot.ae", "+.blogspot.al", "+.blogspot.am", "+.blogspot.ba",
    "+.blogspot.be", "+.blogspot.bg", "+.blogspot.bj", "+.blogspot.ca", "+.blogspot.cf", "+.blogspot.ch",
    "+.blogspot.cl", "+.blogspot.co.at", "+.blogspot.co.id", "+.blogspot.co.il", "+.blogspot.co.ke",
    "+.blogspot.co.nz", "+.blogspot.co.uk", "+.blogspot.co.za", "+.blogspot.com", "+.blogspot.com.ar",
    "+.blogspot.com.au", "+.blogspot.com.br", "+.blogspot.com.by", "+.blogspot.com.co", "+.blogspot.com.cy",
    "+.blogspot.com.ee", "+.blogspot.com.eg", "+.blogspot.com.es", "+.blogspot.com.mt", "+.blogspot.com.ng",
    "+.blogspot.com.tr", "+.blogspot.com.uy", "+.blogspot.cv", "+.blogspot.cz", "+.blogspot.de", "+.blogspot.dk",
    "+.blogspot.fi", "+.blogspot.fr", "+.blogspot.gr", "+.blogspot.hk", "+.blogspot.hr", "+.blogspot.hu",
    "+.blogspot.ie", "+.blogspot.in", "+.blogspot.is", "+.blogspot.it", "+.blogspot.jp", "+.blogspot.kr",
    "+.blogspot.li", "+.blogspot.lt", "+.blogspot.lu", "+.blogspot.md", "+.blogspot.mk", "+.blogspot.mx",
    "+.blogspot.my", "+.blogspot.nl", "+.blogspot.no", "+.blogspot.pe", "+.blogspot.pt", "+.blogspot.qa",
    "+.blogspot.re", "+.blogspot.ro", "+.blogspot.rs", "+.blogspot.ru", "+.blogspot.se", "+.blogspot.sg",
    "+.blogspot.si", "+.blogspot.sk", "+.blogspot.sn", "+.blogspot.td", "+.blogspot.tw", "+.blogspot.ug",
    "+.blogspot.vn", "+.brocaproject.com", "+.brotli.org", "+.bumpshare.com", "+.bumptop.ca", "+.bumptop.com",
    "+.bumptop.net", "+.bumptop.org", "+.bumptunes.com", "+.campuslondon.com", "+.certificate-transparency.org",
    "+.charlestonroadregistry.com", "+.chrome", "+.chrome.com", "+.chromebook.com", "+.chromecast.com",
    "+.chromeos.dev", "+.chromestatus.com", "+.chromium.org", "+.chronicle.security", "+.chroniclesec.com",
    "+.cloudburstresearch.com", "+.cloudfunctions.net", "+.cloudproxy.app", "+.cloudrobotics.com",
    "+.cobrasearch.com", "+.codespot.com", "+.conscrypt.com", "+.conscrypt.org", "+.cookiechoices.org",
    "+.coova.com", "+.coova.net", "+.coova.org", "+.crashlytics.com", "+.crossmediapanel.com", "+.crr.com",
    "+.cs4hs.com", "+.dart.dev", "+.dartlang.org", "+.dartpad.dev", "+.dartsearch.net", "+.dataliberation.org",
    "+.dclk", "+.debug.com", "+.debugproject.com", "+.deepmind.com", "+.deps.dev", "+.deps.info",
    "+.devsitetest.how", "+.dialogflow.com", "+.digitalassetlinks.org", "+.docs.new", "+.doubleclick-cn.net",
    "+.doubleclick.cn", "+.doubleclick.com", "+.doubleclick.ne.jp", "+.doubleclick.net", "+.episodic.com",
    "+.fastlane.ci", "+.fastlane.tools", "+.fcmatch.google.com", "+.feedburner.com", "+.fflick.com",
    "+.financeleadsonline.com", "+.firebase.com", "+.firebase.dev", "+.firebase.io", "+.firebaseapp.com",
    "+.firebaseio.com", "+.fitbit.com", "+.flutter.dev", "+.flutterapp.com", "+.foofle.com", "+.froogle.com",
    "+.fuchsia.dev", "+.g-tun.com", "+.g.ai", "+.g.cn", "+.g.co", "+.g.dev", "+.g.page", "+.gateway.dev", "+.gbiz",
    "+.gcr.io", "+.gemma.ai", "+.gerritcodereview.com", "+.get.app", "+.get.dev", "+.get.how", "+.get.new",
    "+.get.page", "+.get.rsvp", "+.getbumptop.com", "+.ggoogle.com", "+.ggpht.cn", "+.ggpht.com", "+.gipscorp.com",
    "+.gkecnapps.cn", "+.gle", "+.globaledu.org", "+.gmail", "+.gmail.com", "+.gmodules.com", "+.go-lang.com",
    "+.go-lang.net", "+.go-lang.org", "+.go.dev", "+.godoc.org", "+.gogle.com", "+.gogole.com", "+.golang.com",
    "+.golang.net", "+.golang.org", "+.gonglchuangl.net", "+.goo.gl", "+.goog", "+.googel.com", "+.googil.com",
    "+.googl.com", "+.google", "+.google-access.net", "+.google-analytics-cn.com", "+.google-analytics.com",
    "+.google-syndication.com", "+.google.ad", "+.google.ae", "+.google.al", "+.google.am", "+.google.as",
    "+.google.at", "+.google.az", "+.google.ba", "+.google.be", "+.google.berlin", "+.google.bf", "+.google.bg",
    "+.google.bi", "+.google.bj", "+.google.bs", "+.google.bt", "+.google.by", "+.google.ca", "+.google.cat",
    "+.google.cd", "+.google.cf", "+.google.cg", "+.google.ch", "+.google.ci", "+.google.cl", "+.google.cm",
    "+.google.cn", "+.google.co", "+.google.co.ao", "+.google.co.bw", "+.google.co.ck", "+.google.co.cr",
    "+.google.co.id", "+.google.co.il", "+.google.co.in", "+.google.co.jp", "+.google.co.ke", "+.google.co.kr",
    "+.google.co.ls", "+.google.co.ma", "+.google.co.mz", "+.google.co.nz", "+.google.co.th", "+.google.co.tz",
    "+.google.co.ug", "+.google.co.uk", "+.google.co.uz", "+.google.co.ve", "+.google.co.vi", "+.google.co.za",
    "+.google.co.zm", "+.google.co.zw", "+.google.com", "+.google.com.af", "+.google.com.ag", "+.google.com.ai",
    "+.google.com.ar", "+.google.com.au", "+.google.com.bd", "+.google.com.bh", "+.google.com.bn", "+.google.com.bo",
    "+.google.com.br", "+.google.com.bz", "+.google.com.co", "+.google.com.cu", "+.google.com.cy", "+.google.com.do",
    "+.google.com.ec", "+.google.com.eg", "+.google.com.et", "+.google.com.fj", "+.google.com.gh", "+.google.com.gi",
    "+.google.com.gt", "+.google.com.hk", "+.google.com.jm", "+.google.com.kh", "+.google.com.kw", "+.google.com.lb",
    "+.google.com.ly", "+.google.com.mm", "+.google.com.mt", "+.google.com.mx", "+.google.com.my", "+.google.com.na",
    "+.google.com.ng", "+.google.com.ni", "+.google.com.np", "+.google.com.om", "+.google.com.pa", "+.google.com.pe",
    "+.google.com.pg", "+.google.com.ph", "+.google.com.pk", "+.google.com.pr", "+.google.com.py", "+.google.com.qa",
    "+.google.com.sa", "+.google.com.sb", "+.google.com.sg", "+.google.com.sl", "+.google.com.sv", "+.google.com.tj",
    "+.google.com.tr", "+.google.com.tw", "+.google.com.ua", "+.google.com.uy", "+.google.com.vc", "+.google.com.vn",
    "+.google.cv", "+.google.cz", "+.google.de", "+.google.dev", "+.google.dj", "+.google.dk", "+.google.dm",
    "+.google.dz", "+.google.ee", "+.google.es", "+.google.fi", "+.google.fm", "+.google.fr", "+.google.ga",
    "+.google.ge", "+.google.gg", "+.google.gl", "+.google.gm", "+.google.gr", "+.google.gy", "+.google.hn",
    "+.google.hr", "+.google.ht", "+.google.hu", "+.google.ie", "+.google.im", "+.google.iq", "+.google.is",
    "+.google.it", "+.google.je", "+.google.jo", "+.google.kg", "+.google.ki", "+.google.kz", "+.google.la",
    "+.google.li", "+.google.lk", "+.google.lt", "+.google.lu", "+.google.lv", "+.google.md", "+.google.me",
    "+.google.mg", "+.google.mk", "+.google.ml", "+.google.mn", "+.google.ms", "+.google.mu", "+.google.mv",
    "+.google.mw", "+.google.ne", "+.google.net", "+.google.nl", "+.google.no", "+.google.nr", "+.google.nu",
    "+.google.org", "+.google.pl", "+.google.pn", "+.google.ps", "+.google.pt", "+.google.ro", "+.google.rs",
    "+.google.ru", "+.google.rw", "+.google.sc", "+.google.se", "+.google.sh", "+.google.si", "+.google.sk",
    "+.google.sm", "+.google.sn", "+.google.so", "+.google.sr", "+.google.st", "+.google.td", "+.google.tg",
    "+.google.tl", "+.google.tm", "+.google.tn", "+.google.to", "+.google.tt", "+.google.ventures", "+.google.vg",
    "+.google.vu", "+.google.ws", "+.googleacquisitionmigration.com", "+.googleadapis.com",
    "+.googleadapis.l.google.com", "+.googleads-cn.com", "+.googleads.com", "+.googleadservices-cn.com",
    "+.googleadservices.com", "+.googleadsserving.cn", "+.googleanalytics.com", "+.googleapis.cn",
    "+.googleapis.com", "+.googleapps.com", "+.googlearth.com", "+.googleblog.com", "+.googlebot.com",
    "+.googlecapital.com", "+.googlecert.net", "+.googlecnapps.cn", "+.googlecode.com", "+.googlecommerce.com",
    "+.googlecompare.co.uk", "+.googledanmark.com", "+.googledomains.com", "+.googledrive.com", "+.googlee.com",
    "+.googleearth.com", "+.googlefiber.com", "+.googlefiber.net", "+.googlefinland.com", "+.googlemail.com",
    "+.googlemaps.com", "+.googleoptimize-cn.com", "+.googleoptimize.com", "+.googlepagecreator.com",
    "+.googlephotos.com", "+.googleplay.com", "+.googleplus.com", "+.googlesource.com", "+.googlestore.com",
    "+.googlesverige.com", "+.googlesyndication-cn.com", "+.googlesyndication.com", "+.googletagmanager-cn.com",
    "+.googletagmanager.com", "+.googletagservices-cn.com", "+.googletagservices.com",
    "+.googletraveladservices-cn.com", "+.googletraveladservices.com", "+.googleusercontent.com",
    "+.googlevads-cn.com", "+.googleventures.com", "+.googlevideo.com", "+.googlezip.net", "+.googlr.com",
    "+.goolge.com", "+.gooogle.com", "+.gridaware.app", "+.gsrc.io", "+.gstatic.cn", "+.gstatic.com",
    "+.gstaticcnapps.cn", "+.gsuite.com", "+.guge", "+.gvt0.com", "+.gvt1-cn.com", "+.gvt1.com", "+.gvt2-cn.com",
    "+.gvt2.com", "+.gvt3.com", "+.gvt5.com", "+.gvt6.com", "+.gvt7.com", "+.gvt9.com", "+.hangout",
    "+.haplorrhini.com", "+.hdrplusdata.org", "+.hey.boo", "+.hindiweb.com", "+.howtogetmo.co.uk",
    "+.html5rocks.com", "+.hwgo.com", "+.iam.soy", "+.iamremarkable.org", "+.idx.dev", "+.igoogle.com",
    "+.impermium.com", "+.itasoftware.com", "+.j2objc.org", "+.jibemobile.com", "+.kaggle.com", "+.kaggle.io",
    "+.kaggle.net", "+.kaggleusercontent.com", "+.keyhole.com", "+.keytransparency.com", "+.keytransparency.foo",
    "+.keytransparency.org", "+.lanternal.com", "+.like.com", "+.madewithcode.com", "+.mail-ads.google.com",
    "+.marketingplatform.google.com", "+.material.io", "+.mdialog.com", "+.meet.new", "+.mfg-inspector.com",
    "+.mobileads.google.com", "+.mobileview.page", "+.moodstocks.com", "+.near.by", "+.nest.com", "+.new.day",
    "+.nexus", "+.nomulus.foo", "+.oauthz.com", "+.on.here", "+.on2.com", "+.onefifteen.net", "+.onefifteen.org",
    "+.oneworldmanystories.com", "+.opensourceinsight.dev", "+.opensourceinsights.dev", "+.openthread.io",
    "+.openweave.io", "+.openxla.org", "+.orbitera.com", "+.page.link", "+.pagead.l.google.com",
    "+.pagespeedmobilizer.com", "+.pageview.mobi", "+.panoramio.com", "+.partnerad.l.google.com",
    "+.partylikeits1986.org", "+.paxlicense.org", "+.picasa.com", "+.picasaweb.com", "+.picasaweb.net",
    "+.picasaweb.org", "+.picnik.com", "+.pittpatt.com", "+.pixate.com", "+.polymer-project.org",
    "+.polymerproject.org", "+.postini.com", "+.privacysandbox.com", "+.projectara.com", "+.projectbaseline.com",
    "+.pub.dev", "+.publishproxy.com", "+.questvisual.com", "+.quickoffice.com", "+.quiksee.com", "+.revolv.com",
    "+.ridepenguin.com", "+.run.app", "+.savethedate.foo", "+.saynow.com", "+.schemer.com", "+.screenwisetrends.com",
    "+.screenwisetrendspanel.com", "+.sheets.new", "+.slides.new", "+.snapseed.com", "+.solveforx.com",
    "+.stadia.dev", "+.stcroixmosquito.com", "+.stcroixmosquitoproject.com", "+.studywatchbyverily.com",
    "+.studywatchbyverily.org", "+.stxmosquito.com", "+.stxmosquitoproject.com", "+.stxmosquitoproject.net",
    "+.stxmosquitoproject.org", "+.synergyse.com", "+.tenor.com", "+.tensorflow.org", "+.tfhub.dev",
    "+.thecleversense.com", "+.thegooglestore.com", "+.thinkquarterly.co.uk", "+.thinkquarterly.com",
    "+.thinkwithgoogle.com", "+.tiltbrush.com", "+.txcloud.net", "+.txvia.com", "+.unfiltered.news", "+.urchin.com",
    "+.useplannr.com", "+.usvimosquito.com", "+.usvimosquitoproject.com", "+.v8.dev", "+.v8project.org",
    "+.velostrata.com", "+.verilylifesciences.com", "+.verilystudyhub.com", "+.verilystudywatch.com",
    "+.verilystudywatch.org", "+.wallet.com", "+.waze.com", "+.web.app", "+.web.dev", "+.webappfieldguide.com",
    "+.webmproject.org", "+.webpkgcache.com", "+.webrtc.org", "+.weltweitwachsen.de", "+.whatbrowser.org",
    "+.whats.new", "+.widevine.com", "+.withgoogle.com", "+.withyoutube.com", "+.womenwill.com",
    "+.womenwill.com.br", "+.womenwill.id", "+.womenwill.in", "+.womenwill.mx", "+.x.company", "+.x.team",
    "+.xn--9kr7l.com", "+.xn--9trs65b.com", "+.xn--flw351e", "+.xn--flw351e.com", "+.xn--ggle-55da.com",
    "+.xn--gogl-0nd52e.com", "+.xn--gogl-1nd42e.com", "+.xn--ngstr-lra8j.com", "+.xn--p8j9a0d9c9a.xn--q9jyb4c",
    "+.xn--qcka1pmc", "+.xplr.co", "+.youtu.be", "+.youtube", "+.youtube-3rd-party.com", "+.youtube-nocookie.com",
    "+.youtube.ae", "+.youtube.al", "+.youtube.am", "+.youtube.at", "+.youtube.az", "+.youtube.ba", "+.youtube.be",
    "+.youtube.bg", "+.youtube.bh", "+.youtube.bo", "+.youtube.by", "+.youtube.ca", "+.youtube.cat", "+.youtube.ch",
    "+.youtube.cl", "+.youtube.co", "+.youtube.co.ae", "+.youtube.co.at", "+.youtube.co.cr", "+.youtube.co.hu",
    "+.youtube.co.id", "+.youtube.co.il", "+.youtube.co.in", "+.youtube.co.jp", "+.youtube.co.ke", "+.youtube.co.kr",
    "+.youtube.co.ma", "+.youtube.co.nz", "+.youtube.co.th", "+.youtube.co.tz", "+.youtube.co.ug", "+.youtube.co.uk",
    "+.youtube.co.ve", "+.youtube.co.za", "+.youtube.co.zw", "+.youtube.com", "+.youtube.com.ar", "+.youtube.com.au",
    "+.youtube.com.az", "+.youtube.com.bd", "+.youtube.com.bh", "+.youtube.com.bo", "+.youtube.com.br",
    "+.youtube.com.by", "+.youtube.com.co", "+.youtube.com.do", "+.youtube.com.ec", "+.youtube.com.ee",
    "+.youtube.com.eg", "+.youtube.com.es", "+.youtube.com.gh", "+.youtube.com.gr", "+.youtube.com.gt",
    "+.youtube.com.hk", "+.youtube.com.hn", "+.youtube.com.hr", "+.youtube.com.jm", "+.youtube.com.jo",
    "+.youtube.com.kw", "+.youtube.com.lb", "+.youtube.com.lv", "+.youtube.com.ly", "+.youtube.com.mk",
    "+.youtube.com.mt", "+.youtube.com.mx", "+.youtube.com.my", "+.youtube.com.ng", "+.youtube.com.ni",
    "+.youtube.com.om", "+.youtube.com.pa", "+.youtube.com.pe", "+.youtube.com.ph", "+.youtube.com.pk",
    "+.youtube.com.pt", "+.youtube.com.py", "+.youtube.com.qa", "+.youtube.com.ro", "+.youtube.com.sa",
    "+.youtube.com.sg", "+.youtube.com.sv", "+.youtube.com.tn", "+.youtube.com.tr", "+.youtube.com.tw",
    "+.youtube.com.ua", "+.youtube.com.uy", "+.youtube.com.ve", "+.youtube.cr", "+.youtube.cz", "+.youtube.de",
    "+.youtube.dk", "+.youtube.ee", "+.youtube.es", "+.youtube.fi", "+.youtube.fr", "+.youtube.ge", "+.youtube.gr",
    "+.youtube.gt", "+.youtube.hk", "+.youtube.hr", "+.youtube.hu", "+.youtube.ie", "+.youtube.in", "+.youtube.iq",
    "+.youtube.is", "+.youtube.it", "+.youtube.jo", "+.youtube.jp", "+.youtube.kr", "+.youtube.kz", "+.youtube.la",
    "+.youtube.lk", "+.youtube.lt", "+.youtube.lu", "+.youtube.lv", "+.youtube.ly", "+.youtube.ma", "+.youtube.md",
    "+.youtube.me", "+.youtube.mk", "+.youtube.mn", "+.youtube.mx", "+.youtube.my", "+.youtube.ng", "+.youtube.ni",
    "+.youtube.nl", "+.youtube.no", "+.youtube.pa", "+.youtube.pe", "+.youtube.ph", "+.youtube.pk", "+.youtube.pl",
    "+.youtube.pr", "+.youtube.pt", "+.youtube.qa", "+.youtube.ro", "+.youtube.rs", "+.youtube.ru", "+.youtube.sa",
    "+.youtube.se", "+.youtube.sg", "+.youtube.si", "+.youtube.sk", "+.youtube.sn", "+.youtube.soy", "+.youtube.sv",
    "+.youtube.tn", "+.youtube.tv", "+.youtube.ua", "+.youtube.ug", "+.youtube.uy", "+.youtube.vn",
    "+.youtubeeducation.com", "+.youtubefanfest.com", "+.youtubegaming.com", "+.youtubego.co.id",
    "+.youtubego.co.in", "+.youtubego.com", "+.youtubego.com.br", "+.youtubego.id", "+.youtubego.in",
    "+.youtubekids.com", "+.youtubemobilesupport.com", "+.yt.be", "+.ytimg.com", "+.zukunftswerkstatt.de",
    "ai.google.dev", "aicode.clients.google.com", "aicode.clients6.google.com", "alkalicore-pa.clients.google.com",
    "alkalicore-pa.clients6.google.com", "alkalimakersuite-pa.clients.google.com",
    "alkalimakersuite-pa.clients6.google.com", "alt1-mtalk.google.com", "alt2-mtalk.google.com",
    "alt3-mtalk.google.com", "alt4-mtalk.google.com", "alt5-mtalk.google.com", "alt6-mtalk.google.com",
    "alt7-mtalk.google.com", "alt8-mtalk.google.com", "analytics.google.com", "android.googlesource.com",
    "antigravity-pa.googleapis.com", "antigravity.googleapis.com", "antigravity.static.usercontent.goog",
    "apps5.oingo.com", "appsgenaiserver-pa.clients.google.com", "appsgenaiserver-pa.clients6.google.com",
    "appsgenaiserver-pa.googleapis.com", "avail.googleflights.net", "beacons.gcp.gvt2.com", "beacons.gvt2.com",
    "beacons2.gvt2.com", "beacons3.gvt2.com", "c.admob.com", "c.android.clients.google.com", "c.pki.goog",
    "cache-management-prod.google.com", "cache.pack.google.com", "checkin.gstatic.com", "clickserve.cc-dt.com",
    "clickserve.dartsearch.net", "clickserver.googleads.com", "clients1.google.com", "clientservices.googleapis.com",
    "cloudaicompanion.googleapis.com", "cloudcode-pa.googleapis.com", "cn.widevine.com",
    "connectivitycheck.gstatic.com", "crashlyticsreports-pa.googleapis.com", "crl.pki.goog", "crls.pki.goog",
    "csi.gstatic.com", "daily-cloudcode-pa.googleapis.com", "dartsearch-cn.net", "dg-meta.video.google.com",
    "dl.google.com", "dl.l.google.com", "download.mlcc.google.com", "download.tensorflow.google.com",
    "firebase-settings.crashlytics.com", "firebase.googleapis.com", "firebaseappcheck.googleapis.com",
    "firebaseappdistribution.googleapis.com", "firebaseapptesters.googleapis.com",
    "firebasedynamiclinks-ipv4.googleapis.com", "firebasedynamiclinks-ipv6.googleapis.com",
    "firebasedynamiclinks.googleapis.com", "firebaseinappmessaging.googleapis.com",
    "firebaseinstallations.googleapis.com", "firebaselogging-pa.googleapis.com", "firebaselogging.googleapis.com",
    "firebaseperusertopics-pa.googleapis.com", "firebaseremoteconfig.googleapis.com", "fontfiles.googleapis.com",
    "fonts.googleapis.com", "fonts.gstatic.com", "g0.gstatic.com", "g1.gstatic.com", "g2.gstatic.com",
    "g3.gstatic.com", "geminiweb-pa.clients.google.com", "geminiweb-pa.clients6.google.com", "gongyichuangyi.net",
    "google-ohttp-relay-safebrowsing.fastly-edge.com", "googleapis-cn.com", "googleapps-cn.com",
    "googleflights-cn.net", "gstatic-cn.com", "gstaticadssl.l.google.com", "gtm.oasisfeng.com", "i.pki.goog",
    "imasdk.googleapis.com", "mtalk-dev.google.com", "mtalk-staging.google.com", "mtalk.google.com",
    "mtalk4.google.com", "notebooklm-pa.googleapis.com", "notebooklm.googleapis.com", "o.pki.goog", "ocsp.pki.goog",
    "pagead-googlehosted.l.google.com", "performanceparameters.googleapis.com", "pki-goog.l.google.com",
    "pki.google.com", "preprod-publicca.googleapis.com", "prod-controlbe.floonet.goog", "prod-databe.floonet.goog",
    "prod.databe.floonet.goog", "publicca.googleapis.com", "qiao-cn.com", "qpx.googleflights.net",
    "recaptcha-cn.net", "recaptcha.net", "redirector.bdn.dev", "redirector.c.chat.google.com",
    "redirector.c.mail.google.com", "redirector.c.pack.google.com", "redirector.c.play.google.com",
    "redirector.c.youtubeeducation.com", "redirector.gcpcdn.gvt1.com", "redirector.gvt1.com",
    "redirector.offline-maps.gvt1.com", "redirector.snap.gvt1.com", "redirector.xn--ngstr-lra8j.com",
    "safebrowsing-cache.google.com", "safebrowsing.googleapis.com", "scholar.google.ae", "scholar.google.at",
    "scholar.google.be", "scholar.google.bg", "scholar.google.ca", "scholar.google.cat", "scholar.google.ch",
    "scholar.google.cl", "scholar.google.cn", "scholar.google.co.cr", "scholar.google.co.id", "scholar.google.co.il",
    "scholar.google.co.in", "scholar.google.co.jp", "scholar.google.co.kr", "scholar.google.co.nz",
    "scholar.google.co.th", "scholar.google.co.uk", "scholar.google.co.ve", "scholar.google.co.za",
    "scholar.google.com", "scholar.google.com.ar", "scholar.google.com.au", "scholar.google.com.bo",
    "scholar.google.com.br", "scholar.google.com.co", "scholar.google.com.cu", "scholar.google.com.do",
    "scholar.google.com.ec", "scholar.google.com.eg", "scholar.google.com.gt", "scholar.google.com.hk",
    "scholar.google.com.ly", "scholar.google.com.mx", "scholar.google.com.my", "scholar.google.com.ni",
    "scholar.google.com.pa", "scholar.google.com.pe", "scholar.google.com.ph", "scholar.google.com.pk",
    "scholar.google.com.pr", "scholar.google.com.py", "scholar.google.com.sg", "scholar.google.com.sv",
    "scholar.google.com.tr", "scholar.google.com.tw", "scholar.google.com.ua", "scholar.google.com.uy",
    "scholar.google.com.vn", "scholar.google.cz", "scholar.google.de", "scholar.google.dk", "scholar.google.es",
    "scholar.google.fi", "scholar.google.fr", "scholar.google.gr", "scholar.google.hn", "scholar.google.hr",
    "scholar.google.hu", "scholar.google.is", "scholar.google.it", "scholar.google.li", "scholar.google.lt",
    "scholar.google.lu", "scholar.google.lv", "scholar.google.nl", "scholar.google.no", "scholar.google.pl",
    "scholar.google.pt", "scholar.google.ro", "scholar.google.ru", "scholar.google.se", "scholar.google.si",
    "scholar.google.sk", "scholar.googleusercontent.com", "scholar.l.google.com", "service.urchin.com",
    "ssl-google-analytics.l.google.com", "ssl.gstatic.com", "staging-controlbe.floonet.goog",
    "staging-databe.floonet.goog", "staging.databe.floonet.goog", "tac.googleapis.com", "tools.google.com",
    "update.crashlytics.com", "update.googleapis.com", "wear.googleapis.com",
    "webchannel-alkalimakersuite-pa.clients.google.com", "webchannel-alkalimakersuite-pa.clients6.google.com",
    "www-google-analytics.l.google.com", "www-googletagmanager.l.google.com", "www.destinationurl.com",
    "www.gstatic.com", "www.pxcc.com", "www.recaptcha-cn.net", "www.recaptcha.net", "yt3.googleusercontent.com"
  ],
  "github": [
    "+.atom.io", "+.cafe.github.com", "+.collector.github.com", "+.dependabot.com", "+.gh.io", "+.ghcr.io",
    "+.ghe.com", "+.git.io", "+.github.ai", "+.github.blog", "+.github.career", "+.github.com", "+.github.community",
    "+.github.dev", "+.github.io", "+.githubapp.com", "+.githubassets.com", "+.githubcopilot.com",
    "+.githubhackathon.com", "+.githubnext.com", "+.githubpreview.dev", "+.githubstatus.com", "+.githubsupport.com",
    "+.githubuniverse.com", "+.githubusercontent.com", "+.myoctocat.com", "+.npm.community", "+.npmjs.com",
    "+.npmjs.org", "+.octocaptcha.com", "+.opensource.guide", "+.repo.new", "+.thegithubshop.com",
    "copilot-proxy.githubusercontent.com", "copilot-telemetry-service.githubusercontent.com",
    "copilot-telemetry.githubusercontent.com", "copilot-workspace.githubnext.com",
    "copilotprodattachments.blob.core.windows.net", "github-api.arkoselabs.com", "github-cloud.s3.amazonaws.com",
    "github-production-release-asset-2e65be.s3.amazonaws.com",
    "github-production-repository-file-5c1aeb.s3.amazonaws.com",
    "github-production-repository-image-32fea6.s3.amazonaws.com",
    "github-production-upload-manifest-file-7fdce7.s3.amazonaws.com",
    "github-production-user-asset-6210df.s3.amazonaws.com", "production-copilot-host-westus.webpubsub.azure.com",
    "productionresultssa0.blob.core.windows.net", "productionresultssa1.blob.core.windows.net",
    "productionresultssa10.blob.core.windows.net", "productionresultssa11.blob.core.windows.net",
    "productionresultssa12.blob.core.windows.net", "productionresultssa13.blob.core.windows.net",
    "productionresultssa14.blob.core.windows.net", "productionresultssa15.blob.core.windows.net",
    "productionresultssa16.blob.core.windows.net", "productionresultssa17.blob.core.windows.net",
    "productionresultssa18.blob.core.windows.net", "productionresultssa19.blob.core.windows.net",
    "productionresultssa2.blob.core.windows.net", "productionresultssa3.blob.core.windows.net",
    "productionresultssa4.blob.core.windows.net", "productionresultssa5.blob.core.windows.net",
    "productionresultssa6.blob.core.windows.net", "productionresultssa7.blob.core.windows.net",
    "productionresultssa8.blob.core.windows.net", "productionresultssa9.blob.core.windows.net"
  ],
  "telegram": [
    "+.cdn-telegram.org", "+.comments.app", "+.contest.com", "+.fragment.com", "+.graph.org", "+.quiz.directory",
    "+.t.me", "+.tdesktop.com", "+.telega.one", "+.telegra.ph", "+.telegram-cdn.org", "+.telegram.dog",
    "+.telegram.me", "+.telegram.org", "+.telegram.space", "+.telesco.pe", "+.tg.dev", "+.ton.org",
    "+.toncenter.com", "+.tx.me", "+.usercontent.dev"
  ],
  "telegram-ip": [
    "91.105.192.0/23", "91.108.4.0/22", "91.108.8.0/21", "91.108.16.0/21", "91.108.56.0/22", "95.161.64.0/20",
    "149.154.160.0/20", "185.76.151.0/24", "2001:67c:4e8::/48", "2001:b28:f23c::/47", "2001:b28:f23f::/48",
    "2a0a:f280::/32"
  ],
  "tiktok": [
    "+.analytics.tiktok.com", "+.bytedapm.com", "+.muscdn.com", "+.musical.ly", "+.tik-tokapi.com",
    "+.tiktok-minis.com", "+.tiktok-row.net", "+.tiktok.com", "+.tiktokcdn-eu.com", "+.tiktokcdn-us.com",
    "+.tiktokcdn-us.com.edgesuite.net", "+.tiktokcdn.com", "+.tiktokcdn.com.akamaized.net",
    "+.tiktokcdn.com.edgesuite.net", "+.tiktokd.net", "+.tiktokd.org", "+.tiktokeu-cdn.com",
    "+.tiktokglobalshopv.com", "+.tiktokminis.us", "+.tiktokrow-cdn.com", "+.tiktokshop.com", "+.tiktokstaticb.com",
    "+.tiktokv.com", "+.tiktokv.com.edgekey.net", "+.tiktokv.com.edgesuite.net", "+.tiktokv.eu", "+.tiktokv.us",
    "+.tiktokvapp.com", "+.tiktokw.eu", "+.tiktokw.us", "+.ttcdn-us.com", "+.ttlivecdn.com", "+.ttoverseaus.net",
    "+.ttwstatic.com", "p16-tiktok-dm-sticker-sign-sg.ibyteimg.com", "p16-tiktokcdn-com.akamaized.net",
    "roovza-launches.appsflyersdk.com", "roovza.inapps.appsflyersdk.com", "roovza.launches.appsflyersdk.com",
    "roovza.skadsdk.appsflyersdk.com"
  ],
  "instagram": [
    "+.achat-followers-instagram.com", "+.acheter-followers-instagram.com", "+.acheterdesfollowersinstagram.com",
    "+.acheterfollowersinstagram.com", "+.bookstagram.com", "+.carstagram.com", "+.cdninstagram.com",
    "+.chickstagram.com", "+.graph-fallback.instagram.com", "+.graph.instagram.com", "+.ig.me", "+.igcdn.com",
    "+.igsonar.com", "+.igtv.com", "+.imstagram.com", "+.imtagram.com", "+.instaadder.com", "+.instachecker.com",
    "+.instafallow.com", "+.instafollower.com", "+.instagainer.com", "+.instagda.com", "+.instagify.com",
    "+.instagmania.com", "+.instagor.com", "+.instagram-brand.com", "+.instagram-engineering.com",
    "+.instagram-help.com", "+.instagram-press.com", "+.instagram-press.net", "+.instagram.com", "+.instagramci.com",
    "+.instagramcn.com", "+.instagramdi.com", "+.instagramhashtags.net", "+.instagramhilecim.com",
    "+.instagramhilesi.org", "+.instagramium.com", "+.instagramizlenme.com", "+.instagramkusu.com",
    "+.instagramlogin.com", "+.instagramm.com", "+.instagramn.com", "+.instagrampartners.com",
    "+.instagramphoto.com", "+.instagramq.com", "+.instagramsepeti.com", "+.instagramtakipcisatinal.net",
    "+.instagramtakiphilesi.com", "+.instagramtips.com", "+.instagramtr.com", "+.instagran.com", "+.instagranm.com",
    "+.instagrem.com", "+.instagrm.com", "+.instagtram.com", "+.instagy.com", "+.instamgram.com", "+.instangram.com",
    "+.instanttelegram.com", "+.instaplayer.net", "+.instastyle.tv", "+.instgram.com", "+.intagram.com",
    "+.intagrm.com", "+.intgram.com", "+.kingstagram.com", "+.lnstagram-help.com", "+.oninstagram.com",
    "+.online-instagram.com", "+.onlineinstagram.com", "+.theinstagramhack.com", "+.web-instagram.net",
    "+.wwwinstagram.com"
  ],
  "facebook": [
    "+.aboutfacebook.com", "+.accessfacebookfromschool.com", "+.acebooik.com", "+.acebook.com",
    "+.advancediddetection.com", "+.analytics.facebook.com", "+.askfacebook.net", "+.askfacebook.org",
    "+.atdmt2.com", "+.atlasdmt.com", "+.atlasonepoint.com", "+.buyingfacebooklikes.com", "+.careersatfb.com",
    "+.celebgramme.com", "+.china-facebook.com", "+.click-url.com", "+.como-hackearfacebook.com",
    "+.crowdtangle.com", "+.dacebook.com", "+.dlfacebook.com", "+.dotfacebook.com", "+.dotfacebook.net",
    "+.expresswifi.com", "+.faacebok.com", "+.faacebook.com", "+.faasbook.com", "+.facbebook.com", "+.facbeok.com",
    "+.facboo.com", "+.facbook.com", "+.facbool.com", "+.facboox.com", "+.faccebook.com", "+.faccebookk.com",
    "+.facdbook.com", "+.facdebook.com", "+.face-book.com", "+.faceabook.com", "+.facebboc.com", "+.facebbook.com",
    "+.facebboook.com", "+.facebcook.com", "+.facebdok.com", "+.facebgook.com", "+.facebhook.com", "+.facebkkk.com",
    "+.facebo-ok.com", "+.faceboak.com", "+.facebock.com", "+.facebocke.com", "+.facebof.com", "+.faceboik.com",
    "+.facebok.com", "+.facebokbook.com", "+.facebokc.com", "+.facebokk.com", "+.facebokok.com", "+.faceboks.com",
    "+.facebol.com", "+.facebolk.com", "+.facebomok.com", "+.faceboo.com", "+.facebooa.com", "+.faceboob.com",
    "+.faceboobok.com", "+.facebooc.com", "+.faceboock.com", "+.facebood.com", "+.facebooe.com", "+.faceboof.com",
    "+.facebooi.com", "+.facebooik.com", "+.facebooik.org", "+.facebooj.com", "+.facebook-corp.com",
    "+.facebook-covid-19.com", "+.facebook-ebook.com", "+.facebook-forum.com", "+.facebook-hardware.com",
    "+.facebook-inc.com", "+.facebook-login.com", "+.facebook-newsroom.com", "+.facebook-newsroom.org",
    "+.facebook-pmdcenter.com", "+.facebook-pmdcenter.net", "+.facebook-pmdcenter.org", "+.facebook-privacy.com",
    "+.facebook-program.com", "+.facebook-studio.com", "+.facebook-support.org", "+.facebook-texas-holdem.com",
    "+.facebook-texas-holdem.net", "+.facebook.br", "+.facebook.ca", "+.facebook.cc", "+.facebook.com",
    "+.facebook.design", "+.facebook.hu", "+.facebook.in", "+.facebook.net", "+.facebook.nl", "+.facebook.org",
    "+.facebook.se", "+.facebook.shop", "+.facebook.tv", "+.facebook.us", "+.facebook.wang", "+.facebook123.org",
    "+.facebook30.com", "+.facebook30.net", "+.facebook30.org", "+.facebook4business.com", "+.facebookads.com",
    "+.facebookadvertisingsecrets.com", "+.facebookatschool.com", "+.facebookawards.com", "+.facebookblueprint.net",
    "+.facebookbrand.com", "+.facebookbrand.net", "+.facebookcanadianelectionintegrityinitiative.com",
    "+.facebookcareer.com", "+.facebookcheats.com", "+.facebookck.com", "+.facebookclub.com", "+.facebookcom.com",
    "+.facebookconsultant.org", "+.facebookcoronavirus.com", "+.facebookcovers.org", "+.facebookcredits.info",
    "+.facebookdating.net", "+.facebookdusexe.org", "+.facebookemail.com", "+.facebookenespanol.com",
    "+.facebookexchange.com", "+.facebookexchange.net", "+.facebookfacebook.com", "+.facebookflow.com",
    "+.facebookgames.com", "+.facebookgraphsearch.com", "+.facebookgraphsearch.info", "+.facebookgroups.com",
    "+.facebookhome.cc", "+.facebookhome.com", "+.facebookhome.info", "+.facebookhub.com", "+.facebooki.com",
    "+.facebookinc.com", "+.facebookland.com", "+.facebooklikeexchange.com", "+.facebooklive.com",
    "+.facebooklivestaging.net", "+.facebooklivestaging.org", "+.facebooklogin.com", "+.facebooklogin.info",
    "+.facebookloginhelp.net", "+.facebooklogs.com", "+.facebookmail.com", "+.facebookmail.tv",
    "+.facebookmanager.info", "+.facebookmarketing.info", "+.facebookmarketingpartner.com",
    "+.facebookmarketingpartners.com", "+.facebookmobile.com", "+.facebookmsn.com", "+.facebooknews.com",
    "+.facebooknfl.com", "+.facebooknude.com", "+.facebookofsex.com", "+.facebookook.com", "+.facebookpaper.com",
    "+.facebookpay.com", "+.facebookphonenumber.net", "+.facebookphoto.com", "+.facebookphotos.com",
    "+.facebookpmdcenter.com", "+.facebookpoke.net", "+.facebookpoke.org", "+.facebookpoker.info",
    "+.facebookpokerchips.info", "+.facebookporn.net", "+.facebookporn.org", "+.facebookporno.net",
    "+.facebookportal.com", "+.facebooks.com", "+.facebooksafety.com", "+.facebooksecurity.net",
    "+.facebookshop.com", "+.facebooksignup.net", "+.facebooksite.net", "+.facebookstories.com",
    "+.facebookstudios.net", "+.facebookstudios.org", "+.facebooksupplier.com", "+.facebooksuppliers.com",
    "+.facebookswagemea.com", "+.facebookswagstore.com", "+.facebooksz.com", "+.facebookthreads.net",
    "+.facebooktv.net", "+.facebooktv.org", "+.facebookvacation.com", "+.facebookw.com", "+.facebookwork.com",
    "+.facebookworld.com", "+.facebool.com", "+.facebool.info", "+.facebooll.com", "+.faceboom.com",
    "+.faceboon.com", "+.faceboonk.com", "+.faceboooik.com", "+.faceboook.com", "+.faceboop.com", "+.faceboot.com",
    "+.faceboox.com", "+.facebopk.com", "+.facebpook.com", "+.facebuk.com", "+.facebuok.com", "+.facebvook.com",
    "+.facebyook.com", "+.facebzook.com", "+.facecbgook.com", "+.facecbook.com", "+.facecbook.org", "+.facecook.com",
    "+.facecook.org", "+.facedbook.com", "+.faceebok.com", "+.faceebook.com", "+.faceebot.com", "+.facegbok.com",
    "+.facegbook.com", "+.faceobk.com", "+.faceobok.com", "+.faceobook.com", "+.faceook.com", "+.facerbooik.com",
    "+.facerbook.com", "+.facesbooc.com", "+.facesounds.com", "+.facetook.com", "+.facevbook.com", "+.facewbook.co",
    "+.facewook.com", "+.facfacebook.com", "+.facfebook.com", "+.fackebook.com", "+.facnbook.com", "+.facrbook.com",
    "+.facvebook.com", "+.facwebook.com", "+.facxebook.com", "+.fadebook.com", "+.faebok.com", "+.faebook.com",
    "+.faebookc.com", "+.faeboook.com", "+.faecebok.com", "+.faesebook.com", "+.fafacebook.com", "+.faicbooc.com",
    "+.fasebokk.com", "+.fasebook.com", "+.faseboox.com", "+.favebook.com", "+.faycbok.com", "+.fb.careers",
    "+.fb.com", "+.fb.gg", "+.fb.me", "+.fb.watch", "+.fbacebook.com", "+.fbbmarket.com",
    "+.fbboostyourbusiness.com", "+.fbcdn.com", "+.fbcdn.net", "+.fbfeedback.com", "+.fbhome.com", "+.fbidb.io",
    "+.fbinc.com", "+.fbinnovation.com", "+.fbmarketing.com", "+.fbreg.com", "+.fbrpms.com", "+.fbsbx.com",
    "+.fbsbx.net", "+.fbsupport-covid.net", "+.fbthirdpartypixel.com", "+.fbthirdpartypixel.net",
    "+.fbthirdpartypixel.org", "+.fburl.com", "+.fbwat.ch", "+.fbworkmail.com", "+.fcacebook.com", "+.fcaebook.com",
    "+.fcebook.com", "+.fcebookk.com", "+.fcfacebook.com", "+.fdacebook.info", "+.feacboo.com", "+.feacbook.com",
    "+.feacbooke.com", "+.feacebook.com", "+.fecbbok.com", "+.fecbooc.com", "+.fecbook.com", "+.feceboock.com",
    "+.fecebook.net", "+.feceboox.com", "+.fececbook.com", "+.feook.com", "+.ferabook.com", "+.fescebook.com",
    "+.fesebook.com", "+.ffacebook.com", "+.fgacebook.com", "+.ficeboock.com", "+.fmcebook.com", "+.fnacebook.com",
    "+.fosebook.com", "+.fpacebook.com", "+.fqcebook.com", "+.fracebook.com", "+.freeb.com", "+.freebasics.com",
    "+.freebasics.net", "+.freebs.com", "+.freefacebook.com", "+.freefacebook.net", "+.freefacebookads.net",
    "+.freefblikes.com", "+.freindfeed.com", "+.friendbook.info", "+.friendfed.com", "+.friendfeed-api.com",
    "+.friendfeed-media.com", "+.friendfeed.com", "+.friendfeedmedia.com", "+.fsacebok.com", "+.fscebook.com",
    "+.fundraisingwithfacebook.com", "+.funnyfacebook.org", "+.futureofbusinesssurvey.org", "+.gacebook.com",
    "+.gameroom.com", "+.gfacecbook.com", "+.groups.com", "+.hackerfacebook.com", "+.hackfacebook.com",
    "+.hackfacebookid.com", "+.hifacebook.info", "+.howtohackfacebook-account.com", "+.hsfacebook.com",
    "+.httpfacebook.com", "+.httpsfacebook.com", "+.httpwwwfacebook.com", "+.i.org", "+.internet.org", "+.klik.me",
    "+.liverail.com", "+.liverail.tv", "+.login-account.net", "+.markzuckerberg.com", "+.midentsolutions.com",
    "+.mobilefacebook.com", "+.moneywithfacebook.com", "+.myfbfans.com", "+.newsfeed.com", "+.nextstop.com",
    "+.online-deals.net", "+.opencreate.org", "+.pixel.facebook.com", "+.reachtheworldonfacebook.com",
    "+.redkix.com", "+.shopfacebook.com", "+.sportsfacebook.com", "+.sportstream.com", "+.supportfacebook.com",
    "+.terragraph.com", "+.tfbnw.net", "+.thefacebook.com", "+.thefacebook.net", "+.thefind.com",
    "+.toplayerserver.com", "+.viewpointsfromfacebook.com", "+.whyfacebook.com", "+.workplace.com",
    "+.workplaceusecases.com", "+.worldhack.com", "+.www-facebook.com", "+.wwwfacebok.com", "+.wwwfacebook.com",
    "+.wwwmfacebook.com", "+.zuckerberg.com", "+.zuckerberg.net", "fbcdn-a.akamaihd.net"
  ],
  "twitter": [
    "+.ads-twitter.com", "+.cms-twdigitalassets.com", "+.periscope.tv", "+.pscp.tv", "+.t.co", "+.tellapart.com",
    "+.tweetdeck.com", "+.twimg.com", "+.twitpic.com", "+.twitter.biz", "+.twitter.com", "+.twitter.jp",
    "+.twitter.map.fastly.net", "+.twittercommunity.com", "+.twitterflightschool.com", "+.twitterinc.com",
    "+.twitteroauth.com", "+.twitterstat.us", "+.twtrdns.net", "+.twttr.com", "+.twttr.net", "+.twvid.com",
    "+.vine.co", "+.x.com"
  ],
  "disney": [
    "+.112263.com", "+.20thcenturystudios.com", "+.20thcenturystudios.com.au", "+.20thcenturystudios.com.br",
    "+.20thcenturystudios.jp", "+.abc-studios.com", "+.abc.com", "+.abcnews.com", "+.adventuresbydisney.com",
    "+.babble.com", "+.babyzone.com", "+.bamgrid.com", "+.bamtech.net", "+.beautyandthebeastmusical.co.uk",
    "+.callhulu.com", "+.detpress.com", "+.dilcdn.com", "+.disney-asia.com", "+.disney-discount.com",
    "+.disney-plus.net", "+.disney-portal.my.onetrust.com", "+.disney-studio.com", "+.disney-studio.net",
    "+.disney.asia", "+.disney.be", "+.disney.bg", "+.disney.ca", "+.disney.ch", "+.disney.co.il", "+.disney.co.jp",
    "+.disney.co.kr", "+.disney.co.th", "+.disney.co.uk", "+.disney.co.za", "+.disney.com", "+.disney.com.au",
    "+.disney.com.br", "+.disney.com.hk", "+.disney.com.tw", "+.disney.cz", "+.disney.de", "+.disney.dk",
    "+.disney.es", "+.disney.fi", "+.disney.fr", "+.disney.gr", "+.disney.hu", "+.disney.id", "+.disney.in",
    "+.disney.io", "+.disney.it", "+.disney.my", "+.disney.nl", "+.disney.no", "+.disney.ph", "+.disney.pl",
    "+.disney.pt", "+.disney.ro", "+.disney.ru", "+.disney.se", "+.disney.sg", "+.disneyaccount.com",
    "+.disneyadsales.com", "+.disneyanimation.com", "+.disneyarena.com", "+.disneyaulani.com", "+.disneybaby.com",
    "+.disneycareers.com", "+.disneychannelonstage.com", "+.disneychannelroadtrip.com", "+.disneycruisebrasil.com",
    "+.disneyenconcert.com", "+.disneyiejobs.com", "+.disneyinflight.com", "+.disneyinternational.com",
    "+.disneyinternationalhd.com", "+.disneyjunior.com", "+.disneyjuniortreataday.com", "+.disneylandparis.com",
    "+.disneylatino.com", "+.disneymagicmoments.co.il", "+.disneymagicmoments.co.uk", "+.disneymagicmoments.co.za",
    "+.disneymagicmoments.de", "+.disneymagicmoments.es", "+.disneymagicmoments.fr", "+.disneymagicmoments.gen.tr",
    "+.disneymagicmoments.gr", "+.disneymagicmoments.it", "+.disneymagicmoments.pl", "+.disneymagicmomentsme.com",
    "+.disneyme.com", "+.disneymeetingsandevents.com", "+.disneymovieinsiders.com", "+.disneymusicpromotion.com",
    "+.disneynewseries.com", "+.disneynow.com", "+.disneypeoplesurveys.com", "+.disneyplus.bn5x.net",
    "+.disneyplus.com", "+.disneyprivacycenter.com", "+.disneyredirects.com", "+.disneysrivieraresort.com",
    "+.disneystore.com", "+.disneystreaming.com", "+.disneysubscription.com", "+.disneytermsofuse.com",
    "+.disneytickets.co.uk", "+.disneyturkiye.com.tr", "+.disneytvajobs.com", "+.disneyworld-go.com",
    "+.dmed.technology", "+.dssott.com", "+.dtci.co", "+.dtci.technology", "+.edgedatg.com", "+.espn.co.uk",
    "+.espn.com", "+.espn.net", "+.espncdn.com", "+.espnqa.com", "+.findyourlimits.com", "+.freeform.com",
    "+.freehulu.com", "+.fxnetwork.com", "+.fxnetworks.com", "+.go-disneyworldgo.com", "+.go.com",
    "+.hongkongdisneyland.com", "+.hooloo.tv", "+.hoolu.com", "+.hoolu.tv", "+.hotstar-cdn.net",
    "+.hotstar-labs.com", "+.hotstar.com", "+.hotstarext.com", "+.hsprepack.akamaized.net", "+.hu1u.com",
    "+.huloo.cc", "+.huloo.tv", "+.hulu.com", "+.hulu.jp", "+.hulu.tv", "+.hulu.us", "+.huluaction.com",
    "+.huluad.com", "+.huluapp.com", "+.huluasks.com", "+.hulucall.com", "+.hulufree.com", "+.hulugans.com",
    "+.hulugermany.com", "+.hulugo.com", "+.huluim.com", "+.huluinstantmessenger.com", "+.huluitaly.com",
    "+.hulunet.com", "+.hulunetwork.com", "+.huluplus.com", "+.hulupremium.com", "+.hulupurchase.com",
    "+.huluqa.com", "+.hulurussia.com", "+.huluspain.com", "+.hulusports.com", "+.hulustream.com", "+.huluteam.com",
    "+.hulutv.com", "+.huluusa.com", "+.joinmaidez.com", "+.lucasfilm.com", "+.marvel.com",
    "+.marvel10thanniversary.com", "+.marveldimensionofheroes.com", "+.marvelparty.net", "+.marvelpinball.com",
    "+.marvelsdoubleagent.com", "+.marvelspotlightplays.com", "+.marvelsuperheroseptember.com",
    "+.marvelsuperwar.com", "+.mickey.tv", "+.moviesanywhere.com", "+.mushymush.tv", "+.myhulu.com",
    "+.natgeomaps.com", "+.nationalgeographic.com", "+.nationalgeographicpartners.com", "+.ngeo.com",
    "+.nomadlandmovie.ch", "+.originalhulu.com", "+.payhulu.com", "+.pixar.com", "+.playmation.com",
    "+.registerhulu.com", "+.searchlightpictures.com", "+.shanghaidisneyresort.com", "+.shopdisney.com",
    "+.shops-disney.com", "+.sorcerersarena.com", "+.spaindisney.com", "+.star-brasil.com", "+.star-latam.com",
    "+.starott.com", "+.starplus.com", "+.starwars.com", "+.starwarsgalacticstarcruiser.com", "+.starwarskids.com",
    "+.streamingdisney.net", "+.thehulubraintrust.com", "+.themarvelexperiencetour.com", "+.thestationbymaker.com",
    "+.thewaltdisneycompany.com", "+.thisispolaris.com", "+.tokyodisneyresort.jp", "+.waltdisneystudios.com",
    "+.watchdisneyfe.com", "+.watchespn.com", "+.wwwhuluplus.com", "disney.my.sentry.io",
    "disneyplus.com.ssl.sc.omtrdc.net", "espn.api.edge.bamgrid.com", "espn.hb.omtrdc.net",
    "espndotcom.tt.omtrdc.net", "hulu.playback.edge.bamgrid.com"
  ]
};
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
    if (path.startsWith(root) && /\.(mrs|txt)$/.test(path)) occupied.add(prefix + path.slice(root.length, -4));
  }
  function remoteSet(key, file, ip) {
    const url = BASE + (ip ? "geoip/" : "geosite/") + file + ".mrs";
    const behavior = ip ? "ipcidr" : "domain";
    const existing = Object.entries(sets).find(([, p]) =>
      p?.type === "http" && p.url === url && p.format === "mrs" && p.behavior === behavior);
    if (existing) return existing[0];
    const name = freeName(prefix + key, occupied, true);
    sets[name] = {
      type: "http", behavior, format: "mrs", interval: 43200, proxy: downloadProxy, url,
      path: "./" + root + name.slice(prefix.length) + ".mrs"
    };
    return name;
  }
  function backupSet(key) {
    const name = freeName(prefix + key + "-backup", occupied, true);
    sets[name] = {
      type: "inline", behavior: key.endsWith("-ip") ? "ipcidr" : "domain",
      payload: SERVICE_BACKUP[key].slice()
    };
    return name;
  }
  const rules = [];
  const verdict = freeName("cv_netflix_route", subNames);
  const domainSets = [backupSet("netflix-domain"), remoteSet("netflix-domain", "netflix", false)];
  const ipSets = [backupSet("netflix-ip"), remoteSet("netflix-ip", "netflix", true)];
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
    const domains = new Set(top ? domainSets.map(k => "RULE-SET," + k) : []);
    const addresses = new Set(top ? ipSets.map(k => "RULE-SET," + k + ",no-resolve") : []);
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

  // MRS 合并后无法区分来源。先按 custom.yaml 的独立清单匹配，再执行原规则。
  function customSet(key) {
    const ip = key.endsWith("-ip");
    const name = freeName(prefix + "priority-" + key, occupied, true);
    sets[name] = {
      type: "http", behavior: ip ? "ipcidr" : "domain", format: "text",
      interval: 43200, proxy: downloadProxy,
      url: BASE.replace(/mrs\/$/, "priority/") + key + ".txt",
      path: "./" + root + name.slice(prefix.length) + ".txt"
    };
    const test = "RULE-SET," + name;
    return ip ? "AND,(" + noHost + ",(" + test + ",no-resolve))" : test;
  }
  function prefer(key, policy) {
    const test = customSet(key);
    rules.push(test + "," + policy);
    // 不支持 UDP 时不能回落到后面的直连规则。
    if (policy !== "DIRECT" && policy !== "REJECT") rules.push(test + ",REJECT");
  }
  if (ENABLE_AD_BLOCK) prefer("ads", "REJECT");
  prefer("netflix", netflix);
  prefer("github", routes.github);
  for (const { key } of SERVICES) if (key !== "github") prefer(key, routes[key]);
  prefer("proxy", routes.foreign);
  if (ENABLE_CUSTOM_RULES) {
    for (const key of ["apple", "microsoft", "direct"]) prefer(key, "DIRECT");
  }
  prefer("netflix-ip", netflix);
  prefer("telegram-ip", routes.telegram);
  if (ENABLE_CUSTOM_RULES) prefer("direct-ip", "DIRECT");

  const entries = prepare(src.rules);
  const priority = priorityViews(entries, true);
  const subscriptionAds = [];
  // 只提前执行明确的拒绝动作。订阅的广告组可能放行或直连，不得抢走服务流量。
  append(priority.ads.filter(rule => {
    const { policy } = ruleTarget(rule);
    return !/^SUB-RULE,/i.test(rule) && (policy === "REJECT" || policy === "REJECT-DROP");
  }), subscriptionAds);
  subs[verdict] = subscriptionAds.concat("MATCH," + netflix, "MATCH,REJECT");
  for (const rule of priority.gates) rules.push(rule);
  for (const name of Object.keys(src.subRules)) childView(name);
  if (ENABLE_AD_BLOCK) {
    const ads = remoteSet("ads", "category-ads-all", false);
    // 上游也收录了 Instagram 的 Graph API，保留给 Instagram 分组。
    rules.push("AND,((RULE-SET," + ads + "),(NOT,((" + customSet("exclude-ads") + "))),(NOT,((DOMAIN-SUFFIX,graph.instagram.com))),(NOT,((DOMAIN-SUFFIX,graph-fallback.instagram.com)))),REJECT");
  }

  if (ENABLE_CUSTOM_RULES) {
    rules.push("DOMAIN,localhost,DIRECT", "DOMAIN-SUFFIX,local,DIRECT", "DOMAIN-SUFFIX,lan,DIRECT");
    rules.push("RULE-SET," + remoteSet("private-domain", "private", false) + ",DIRECT");
    const privateIP = remoteSet("private-ip", "private", true);
    rules.push("AND,(" + noHost + ",(RULE-SET," + privateIP + ",no-resolve)),DIRECT");
    for (const domain of DIRECT_AI_DOMAINS) rules.push("DOMAIN-SUFFIX," + domain + ",DIRECT");
  }

  // 只有命中服务集才提前检查订阅的拒绝和广告策略。其他请求仍按原订阅顺序匹配。
  const conditions = [], serviceRules = [];
  function route(condition, policy) {
    conditions.push(condition);
    serviceRules.push(condition + "," + policy);
  }
  for (const { key, file } of SERVICES) {
    if (key === "google") {
      for (const domain of GOOGLE_CN_DOMAINS) route("DOMAIN-SUFFIX," + domain, routes.google);
    }
    for (const set of [backupSet(key), remoteSet(key, file || key, false)]) {
      route("RULE-SET," + set, routes[key]);
    }
    if (key === "telegram") {
      for (const ip of [backupSet("telegram-ip"), remoteSet("telegram-ip", "telegram", true)]) {
        route("AND,(" + noHost + ",(RULE-SET," + ip + ",no-resolve))", routes.telegram);
      }
    }
  }
  const serviceTable = freeName("cv_services", subNames);
  subs[serviceTable] = subscriptionAds.concat(serviceRules, "MATCH,REJECT");
  // 专属服务可以同时属于 cn 域名集，先按服务分流，再判断通用地域。
  const serviceMatch = anyOf(conditions);
  rules.push("SUB-RULE," + serviceMatch + "," + serviceTable);
  // Mihomo 可能在节点不支持 UDP 时跳出子表，必须在主表再次拦住相同的请求。
  rules.push(serviceMatch.slice(1, -1) + ",REJECT");
  append(priority.ordinary, rules);
  if (ENABLE_CUSTOM_RULES) {
    for (const key of ["apple", "microsoft", "steam@cn", "category-games@cn"]) {
      rules.push("RULE-SET," + remoteSet(key, key, false) + ",DIRECT");
    }
    rules.push("RULE-SET," + remoteSet("cn-domain", "cn", false) + ",DIRECT");
  }
  // 明确的国外域名优先于按解析 IP 判断所在地。
  const foreign = remoteSet("foreign", "geolocation-!cn", false);
  rules.push("RULE-SET," + foreign + "," + routes.foreign, "RULE-SET," + foreign + ",REJECT");
  // 有域名时以服务和域名分类为准。国内 CDN 或 DNS 结果不能单独触发直连。
  if (ENABLE_CUSTOM_RULES) {
    const cnIP = remoteSet("cn-ip", "cn", true);
    rules.push("AND,(" + noHost + ",(RULE-SET," + cnIP + ",no-resolve)),DIRECT");
  }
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
  restrictProxy(groups, proxies, used, mainGroup);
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
  for (const group of followers) {
    if (group === catchall && FOLLOW_SUBSCRIPTION_MATCH) continue;
    restrictProxy(groups, proxies, used, group, mainGroup);
  }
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
