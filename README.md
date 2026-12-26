# Proxy Config · Clash 与 Shadowrocket 分流规则

仓库已改名为 `whtpao/proxy-config`。已使用旧链接的用户，请用下方新地址更新 Clash 覆写脚本和小火箭主配置。仅刷新规则集不会改写配置里的旧地址。

本仓库提供两套分流配置。先在客户端添加自己的节点或订阅，再按下表选择对应的用法。仓库不提供节点、订阅或账号。

| 客户端 | 从这里开始 | 分流方式 |
| --- | --- | --- |
| Project Clash | [规则库方案](clash/rule-scheme.yaml) 或 [覆写脚本](clash/override.js) | 节点由本机提供，使用规则库方案时关闭同类覆写 |
| Clash Verge Rev | [覆写脚本](clash/override.js) · [按需选用的 YAML 片段](clash/rules/) | 默认统一切换节点，Netflix、AI 等服务也可单独指定出口 |
| Shadowrocket（小火箭） | [主配置](shadowrocket/shadowrocket.conf) | 与 Clash 共用自定义规则，奈飞、AI 等服务可单独选节点 |

**修改 Clash 的分流选项**只需编辑 [clash/settings.json](clash/settings.json)。保存到 `main` 后，[GitHub Actions](https://github.com/whtpao/proxy-config/actions/workflows/clash.yml) 会校验设置并生成脚本和 Project Clash 规则方案。各选项的默认值和搭配方法见 [Clash 设置说明](clash/README.md#修改设置)。仓库公开，请把节点、订阅链接和凭据留在本机。

## 两端共用的自定义域名和 IP

只需编辑 [clash/custom.yaml](clash/custom.yaml)。原直连白名单已迁入 `direct`，`ads` 中的 `+.ubixioe.com` 匹配主域名及所有子域名。通用海外域名填在 `proxy`，GitHub 填在 `github`。详见 [23 个分类与填写示例](clash/README.md#自定义规则)。

**自定义规则优先于公共规则和本地快照。** 例如把 `video.example.com` 写入 `proxy`，即使国内白名单包含 `+.example.com`，也会让这个子域名走代理，其他子域名仍按原规则匹配。精简版将 `proxy` 交给「海外保护」，公开完整版交给「国外网站」。`exclude-ads` 只跳过公共广告拦截，后续仍按正常规则分流。

提交到 `main` 后，[同步工作流](https://github.com/whtpao/proxy-config/actions/workflows/netflix.yml) 会从同一份清单生成 Clash 的[优先清单](clash/priority/)和 MRS，以及小火箭的[主配置](shadowrocket/shadowrocket.conf)和[配套规则集](shadowrocket/rules/)。校验通过后一起发布。两端使用同一批国内外域名、局域网规则和国内 IP 网段。小火箭保留原有的节点选择方式。

**立即生效**请在发布后刷新 Clash 规则集。小火箭的自定义规则写在主配置里，请先备份本地修改，在「配置」中点当前文件 →「更新配置」→「使用配置」，再建立新连接。仅刷新规则集无法更新主配置里的规则。

## Clash

**首次升级**请在 Mac 和 iPhone 分别重新导入新版脚本或规则方案一次，使用规则模式。旧版只刷新 MRS 无法获得优先匹配能力。以后在已有分类中增删条目无需重导脚本。新增策略组或改变匹配顺序需要调整配置。

### Project Clash 规则库

[打开规则方案原文](https://raw.githubusercontent.com/whtpao/proxy-config/main/clash/rule-scheme.yaml)

```text
https://raw.githubusercontent.com/whtpao/proxy-config/main/clash/rule-scheme.yaml
```

1. 在「配置 → 规则库」添加规则方案。可用上方配置链接，或下载 YAML 后从文件导入。如果当前版本只在「添加配置」中提供链接入口，从那里导入后，在规则方案里选「来自配置链接」的方案。
2. 在配置里选择自己的节点来源和刚导入的规则方案。关闭本仓库的 `override.js`，避免重复处理。选择「规则」模式并检查配置。直接使用「原始配置」时，规则库的方案不会接管分流。
3. 在「代理 → 🚀 节点选择」切换节点或本地创建的链式代理。AI、Netflix 等分组默认跟随，也能单独选择。

**独立切换前置节点**。住宅出口保存在本机，名称以 🏠 开头，并将其 `dialer-proxy` 指向「🔗 静态IP前置节点」。在「🛠️ 静态IP手动前置」选择机场节点，再到主组或服务组选择住宅出口。以后只切换手动前置，新连接继续使用同一个住宅出口。已有固定链路需要先改为引用前置组。详见[本地住宅出口设置](clash/README.md#独立切换住宅出口的前置节点)。

这是包含策略组和路由的完整规则方案。导入时请选「规则方案」，不要把它当成单个 MRS 规则集。详见[规则库说明](clash/README.md#project-clash-规则库方案)。

### 使用覆写脚本

[打开 override.js 原文](https://raw.githubusercontent.com/whtpao/proxy-config/main/clash/override.js)

先备份原有覆写。两个客户端使用同一份脚本，地址保持不变。

```text
https://raw.githubusercontent.com/whtpao/proxy-config/main/clash/override.js
```

- **Project Clash** 在「配置 → 覆写库」从链接导入上面的原始脚本，再到当前订阅的「覆写脚本」中选用它。用「检查配置」确认生效。GitHub 的 `/blob/` 网页地址会导入 HTML。
- **Clash Verge Rev** 打开上面的原文，复制完整代码。在「订阅」中编辑「全局扩展脚本」，或右键指定订阅选择「扩展脚本」。选一个位置粘贴并保存，重新加载订阅。

切换到「规则」模式。日常只需在「🚀 节点选择」里切换节点。当前设置只从机场取节点和节点提供器，分流规则、可见策略组和兜底均由本仓库管理。

**统一切换**时，Netflix、AI 等 11 个服务组以及「国外网站」「漏网之鱼」默认都跟随主组。国内直连和广告拦截规则保持不变。

**单独固定**时，在某个服务组里直接选择节点。例如给 AI 选美国节点，给 Netflix 选新加坡节点。之后切换主组时，这两组会保持原选择。要恢复跟随，在对应组里重新选「节点选择」即可。升级后如果客户端保留了旧选择，只需把想跟随的组切回主组一次。

以下默认分流适用于未命中自定义策略的请求。

- **独立分组**包括 Netflix、AI（ChatGPT、Claude、Gemini 等共用一组）、YouTube、Google、GitHub、Telegram、TikTok、Instagram、Facebook、X（Twitter）和 Disney+。Netflix 和 Telegram 同时提供域名及 IP 规则。
- **广告拦截**默认开启。若出现误拦截，可在 [settings.json](clash/settings.json) 中把 `ENABLE_AD_BLOCK` 改为 `false`。保留机场规则时，机场自带的拦截仍然有效。
- **国内 AI 直连**优先于海外 AI 分组。Kimi、通义千问、MiniMax、DeepSeek、Qoder 的指定域名及子域名直接连接。完整名单见 [AI 规则](clash/rules/ai.yaml)。
- **11 个专属服务优先于通用国内域名集**。Claude 和 Anthropic API 走 AI 组，GitHub 先于 Microsoft 直连。`google.cn`、`googleapis.cn`、`gstatic.cn` 及其子域名走 Google 组。Gemini 走 AI 组，YouTube 走自己的组。
- **其他网站**依次判断 Apple、Microsoft、Steam 国区、国内游戏和国内域名直连，再匹配国外域名集（`geolocation-!cn`）。只有缺少域名时才按国内 IP 直连。其余请求交给「漏网之鱼」。
- **代理不可用时**，当前脚本对命中的专属代理服务拒绝连接或返回连接失败，不回退直连。11 组服务有内置域名，Netflix 和 Telegram 另有内置网段。详见[保护范围](clash/README.md#代理保护范围)。

### 只使用部分规则

单独使用片段时按手动插入顺序匹配，完整的自定义优先逻辑见覆写脚本和规则方案。如果只需要某几类规则，可跳过覆写脚本，从 [20 个 YAML 片段](clash/rules/) 中挑选。把 `rule-providers` 和 `sub-rules` 的子项并入配置中的同名字段，按顺序插入 `rules` 条目，并把策略组名换成自己的组名。片段不能单独作为订阅导入。

各片段的插入位置、脚本开关和兜底行为见 [Clash 详细说明](clash/README.md)。

## Shadowrocket（小火箭）

已使用下方链接的用户可直接「更新配置」。首次导入请复制主配置地址，配套规则集会随配置一起加载。

```text
https://raw.githubusercontent.com/whtpao/proxy-config/main/shadowrocket/shadowrocket.conf
```

1. 进入「配置」，点右上角「＋」，粘贴地址并下载。若之前用的是旧仓库或根目录地址，请用此链接重新导入。
2. 点 `shadowrocket.conf` →「使用配置」，回到首页，把「全局路由」设为「配置」。
3. 打开「代理分组」，分别为「国外网站」和「奈飞」选择节点。给「奈飞」选择支持目标地区播放的节点。AI、YouTube、Google、GitHub、Telegram、TikTok、Instagram、Facebook、X、Disney+ 默认跟随「国外网站」，也可单独选择节点。

**匹配顺序**

1. 先查 `clash/custom.yaml` 中的自定义规则。精确域名生成 `DOMAIN`，`+.` 生成 `DOMAIN-SUFFIX`，IPv4 和 IPv6 网段使用 `IP-CIDR` 并加 `no-resolve`。自定义广告优先于直连。例如 `pangolin.snssdk.com` 被拦截，`tp-pay.snssdk.com` 直连。
2. 接着匹配[奈飞和 Fast.com](shadowrocket/netflix/netflix.list)、公共广告、局域网、指定国内 AI、专属服务。公共广告保留 Instagram Graph API 例外，`exclude-ads` 只跳过公共广告，后续规则继续生效。Google 的三个中国域名后缀先于 `.cn` 匹配。
3. Apple、Microsoft、Steam 国区和国内游戏默认直连。随后按顺序匹配[国内域名](shadowrocket/domains/direct.txt)和[国外域名](shadowrocket/domains/proxy.txt)。如果两边都收录同一域名，国内域名优先。国内后缀由共享域名集提供。
4. **只有请求不带域名时才查[国内 IPv4 和 IPv6 网段](shadowrocket/rules/cn-ip.list)**。网段使用 `no-resolve`，未命中的域名即使能解析到国内 IP 也走代理。未匹配的 IP 同样走代理。小火箭由「国外网站」兜底，Clash 由「漏网之鱼」兜底，两端默认都走代理。

从旧版升级时，先备份自定义内容，再点「更新配置」和「使用配置」。旧版主配置中的 `GEOIP,CN,DIRECT` 无法通过仅刷新规则集移除。如果国内服务未被收录，可以在共享清单的 `direct` 中补充。

## 验证分流

保持客户端处于规则模式，用同一台设备打开下面的页面。若结果和预期不同，先在连接记录中查看命中的规则和实际节点。如自行开启保留机场规则，原订阅的明确规则可能改变测试网站的出口。

| 测试页 | 查看内容 |
| --- | --- |
| `www.google.cn`、`fonts.googleapis.cn`、`fonts.gstatic.cn` | 两端都应命中 Google 组 |
| `kimi.ai`、`qwen.ai`、`deepseek.com` | 两端都应命中 `DIRECT` |
| [Fast.com](https://fast.com/zh/cn/) | 测速后点「显示更多信息」，查看「客户端」地址，核对奈飞出口 |
| [IPIP](https://www.ipip.net/) | 查看国内网站的公网 IP，核对直连出口 |
| [IP.SB](https://ip.sb/) | 查看国外网站的公网 IP，核对代理出口 |

## 规则更新

### Clash 设置变更时生成脚本

修改 [设置](clash/settings.json) 或 [模板](clash/template.js) 后，[生成工作流](.github/workflows/clash.yml) 随提交启动，无需等到次日。校验及测试通过且内容有变化时，机器人只提交有变化的 `clash/override.js` 和 `clash/rule-scheme.yaml`。失败时先检查 [运行记录](https://github.com/whtpao/proxy-config/actions/workflows/clash.yml)，再修改设置重新提交。直接编辑生成的脚本会被覆盖。

### 仓库每天同步

[GitHub Actions 工作流](.github/workflows/netflix.yml) 计划每天**北京时间 09:30**（UTC 01:30）启动，检查 23 份 MetaCubeX 规则和小火箭的奈飞补充数据，同时从 `clash/custom.yaml` 生成两端自定义规则。实际启动时间可能因排队稍有延迟。

| 规则 | 数量 | 上游 |
| --- | ---: | --- |
| [Clash 域名和 IP 规则](clash/mrs/) | 23 | [MetaCubeX](https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo) 的 GeoSite 和 GeoIP 数据 |
| [小火箭直连和代理域名集](shadowrocket/domains/) | 2 | 从同次合并后的 `geosite/cn.mrs` 和 `geosite/geolocation-!cn.mrs` 转换。精确域名保持原样，`+.example.org` 转为 `.example.org`，覆盖主域名和各级子域名 |
| [小火箭服务、广告、局域网和国内网段](shadowrocket/rules/) | 14 | 来自本批 MRS 和 Clash 方案的内置服务快照。国内 IP 使用 `geoip/cn.mrs`，局域网使用 `geosite/private.mrs` 和 `geoip/private.mrs` |
| [小火箭奈飞规则](shadowrocket/netflix/netflix.list) | 1 | [同步脚本](shadowrocket/netflix/sync.py) 合并 MetaCubeX 的 Netflix 域名、IPv4、IPv6 网段和补充域名 |

全部校验通过且内容有变化时，[同步程序](.github/scripts/sync_rules.py) 才会统一提交。下载或校验失败时，仓库保留上一版。可在 [Actions 运行记录](https://github.com/whtpao/proxy-config/actions/workflows/netflix.yml) 查看结果或手动运行工作流。

每次修改自定义清单或定时同步，[小火箭生成器](.github/scripts/shadowrocket.py) 都会根据[模板](shadowrocket/template.conf)重建主配置和共享规则集。[发布检查](.github/scripts/test_shared_sets.py) 会把两端的域名匹配范围、局域网和国内网段逐条比对。自定义奈飞域名和网段填在 `netflix` 和 `netflix-ip`。小火箭原有的奈飞专属补充域名和节点选择保持不变。请勿直接修改生成文件。

### 上游安全检查与发布权限

合并自定义规则前，[安全检查](.github/scripts/rule_guard.py) 解码每份上游 MRS，核对 GitHub、AI、Google 等服务的代表域名，保留 GitHub 与 Microsoft 等已知重叠。新增单标签域名规则、局域网直连范围扩大、异常大网段或某个 IP 版本的公网地址总数增长到上次的两倍以上时，工作流会停止发布。小火箭独立的奈飞清单也会经过检查。抽查的域名不能覆盖全部网站。

下载、生成和测试任务只有仓库读取权限。测试通过后，[独立发布任务](.github/workflows/publish.yml) 核对生成时的提交、文件清单和配置中的远程规则地址，只允许更新仓库已跟踪的对应生成文件。仅发布任务有写权限，且只有文件变化时才提交。请勿运行陌生评论中的修复命令，或导入来源不明的脚本和配置。

**同步失败时**，先在 [Actions](https://github.com/whtpao/proxy-config/actions) 查看失败步骤。若提示 `main` 已更新，重新运行整个工作流。若提示域名或网段异常，核对上游变更和影响范围。上游修复后可等下次同步或手动重跑。确认为正常的分类调整时，再同步更新检查和测试。失败期间已发布的规则继续可用。

### 客户端何时生效

仓库更新后，设备会在各自下次刷新成功时使用新规则。

- **规则库方案**通过配置链接导入时，在客户端更新对应来源并检查规则方案。通过文件导入时，策略组和规则顺序变化后需重新导入。远程规则集按自身间隔更新。
- **Clash 脚本**生成后，Project Clash 在覆写库更新链接导入的脚本，Clash Verge Rev 重新复制原文、保存并加载订阅。只刷新 MRS 文件不会更新开关。
- **Clash 规则数据**按 `interval: 43200` 每 12 小时检查一次优先清单和 MRS 文件。手动合并的 YAML 片段有改动时需重新复制。
- **小火箭只刷新规则集**时，在「配置」页点当前文件，选择「编译配置」或「使用配置」。点文件旁的 ⓘ →「规则集 URL」可检查各文件是否下载成功。
- **小火箭更新主配置**时，点「更新配置」。仓库版本会覆盖本地修改，请先备份自定义内容。
- **小火箭自动刷新**可在「设置」→「配置」开启「自动后台更新」，建议间隔设为 1 天。iOS 还需在「设置」→「通用」→「后台 App 刷新」允许小火箭后台刷新。远程主配置也会随之更新，详见 [使用手册](https://github.com/LOWERTOP/Shadowrocket/wiki)。

## 数据来源与许可

第三方规则数据保留各自的上游许可，见 [MetaCubeX 许可](https://github.com/MetaCubeX/meta-rules-dat/blob/master/LICENSE)。历史版本的通用域名集见 [Loyalsoldier 许可](https://github.com/Loyalsoldier/surge-rules/blob/master/LICENSE) 和 [GPL-3.0 文本](third-party/GPL-3.0.txt)。本仓库其余内容见 [LICENSE](LICENSE)。
