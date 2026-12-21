# Clash 分流规则

适用于使用 Mihomo 内核的 Clash Verge Rev。先导入自己的订阅，再选择一种方式使用规则。推荐使用覆写脚本自动创建和复用分组。只需要部分规则时，可自行合并 YAML 片段。

## 方式一 · 使用覆写脚本

1. 打开 [override.js](https://raw.githubusercontent.com/whtpao/proxy/main/clash/override.js)，将完整内容粘贴到 Clash Verge Rev 的 JavaScript 覆写编辑器，保存并启用。
2. 重新加载订阅，切到「规则」模式。在「代理」页的第一个策略组里选择日常节点。脚本优先沿用已有的「节点选择」「代理选择」、`Proxy` 或 `Proxies`，没有时创建「🚀 节点选择」。
3. 在连接详情里检查命中的策略组。可分别用 `fast.com`、`gemini.google.com`、`www.youtube.com` 和 `github.com` 验证 Netflix、AI、YouTube 和 GitHub。

脚本保留订阅中的节点、节点提供器、DNS、IPv6 和 TUN 设置。只需在本机维护接入信息。如果已有负责相同分流的私人覆写，请保留原脚本备份，避免叠加执行。此版本不会创建前置代理或额外出口。

### 统一切换与单独选择

Netflix、AI、YouTube、Google、GitHub、Telegram、TikTok、Instagram、Facebook、X（Twitter）、Disney+、「国外网站」和「漏网之鱼」这 13 个组默认直接跟随主组。单独修改「国外网站」只影响命中该组的流量。ChatGPT、Claude、Gemini 等共用 AI 组。

| 操作 | 结果 |
| --- | --- |
| 在「节点选择」中从香港切到日本 | 所有跟随主组的服务一起切到日本 |
| 在 Netflix 组选择新加坡节点 | Netflix 固定在新加坡，其他组保持原选择 |
| 在 Netflix 组重新选择「节点选择」 | Netflix 立即跟随主组，以后也会一起切换 |

- 订阅提供可用的自动测速或故障转移组时，也可以在主组或服务组中选用。脚本跳过会造成循环引用的候选。
- 脚本按完整名称和常用别名复用服务组，忽略开头的图标、空格和大小写。原自动策略或筛选条件作为可选子组保留。订阅中其他自定义策略组继续沿用原设置。
- 默认从主组和兜底组排除直连与放行策略。国内直连和广告拦截仍按规则处理。
- 升级时请重新粘贴脚本并加载订阅。客户端可能记住此前手选的节点。如需统一切换，请将这些组的选项切回主组一次。

### 匹配顺序

1. 优先判断 Netflix。已有域名时按域名判断，只有目标 IP 时才匹配 IP 网段。
2. 按 `category-ads-all` 拦截广告域名。为避免影响 Instagram，放过 `graph.instagram.com`、`graph-fallback.instagram.com` 及其子域名，继续匹配后续规则。
3. 匹配下表从 AI 到 Disney+ 的专属服务。默认跳过同时命中国内域名集的请求，让它们继续按订阅和直连规则处理。Netflix 和这些服务会先检查订阅自带的广告策略与明确拒绝。Gemini、YouTube 优先于 Google，GitHub 优先于 Microsoft。Telegram 仅对没有域名的请求匹配 IP 网段。
4. 依次处理订阅里第一个 `MATCH` 或 `FINAL` 之前的其他规则，再补充局域网、Apple、Microsoft、Steam 国区、国内游戏和国内域名直连。
5. 命中 `geolocation-!cn` 的域名交给「国外网站」，接着判断国内 IP 直连。未匹配的流量交给兜底组，默认排除直连和放行策略，没有可用候选时拒绝连接。

### 脚本开关

| [override.js](override.js) 顶部选项 | 默认值 | 调整方法 |
| --- | --- | --- |
| `ENABLE_AD_BLOCK` | `true` | 改为 `false` 可关闭新增的广告拦截，保留订阅原有拦截 |
| `ENABLE_CUSTOM_RULES` | `true` | 改为 `false` 可关闭补充直连规则和服务分流的国内域名排除条件 |
| `FOLLOW_SUBSCRIPTION_MATCH` | `false` | 改为 `true` 可沿用订阅的兜底策略，可能直连 |
| `DOMAIN_PACK_MIN` | `16` | 合并相邻同策略的普通域名规则，设为 0 关闭 |

## 方式二 · 按需合并 YAML 片段

YAML 片段只提供规则，不会自动建立跟随关系。若要手动配置统一切换，在各服务的 `select` 组中把主组名放在 `proxies` 首项，后面列出可单独选择的节点。主组不能反向引用这些服务组。按下表顺序合并需要的片段。保留订阅中的明确拒绝和广告例外在前。手动合并时，将 `cn.yaml` 的两条规则分开放置，确保国内域名优先于新服务组，国内 IP 位于国外域名之后。

| 配置片段 | 用途 | 插入位置 |
| --- | --- | --- |
| [netflix.yaml](rules/netflix.yaml) | Netflix、Fast.com 和 Netflix IP | 通用代理规则之前 |
| [ads.yaml](rules/ads.yaml) | 广告域名拦截，保留 Instagram Graph API | Netflix 之后 |
| [cn.yaml](rules/cn.yaml) 第一条 | 国内域名直连 | 下列服务之前 |
| [ai.yaml](rules/ai.yaml) | AI，含 ChatGPT、Claude、Gemini | Google 之前 |
| [youtube.yaml](rules/youtube.yaml) | YouTube 和视频资源 | Google 之前 |
| [google.yaml](rules/google.yaml) | Google 服务 | AI 和 YouTube 之后 |
| [github.yaml](rules/github.yaml) | GitHub | Microsoft 直连之前 |
| [telegram.yaml](rules/telegram.yaml) | Telegram 域名、IPv4 和 IPv6 | 通用代理规则之前 |
| [tiktok.yaml](rules/tiktok.yaml) | TikTok | 同上 |
| [instagram.yaml](rules/instagram.yaml) | Instagram | 同上 |
| [facebook.yaml](rules/facebook.yaml) | Facebook | 同上 |
| [twitter.yaml](rules/twitter.yaml) | X（Twitter） | 同上 |
| [disney.yaml](rules/disney.yaml) | Disney+ 和迪士尼服务 | 同上 |
| [local.yaml](rules/local.yaml) | 本机、局域网、私有域名和 IP 直连 | 其余订阅规则之后，国外域名之前 |
| [apple.yaml](rules/apple.yaml) | Apple 直连 | 同上 |
| [microsoft.yaml](rules/microsoft.yaml) | Microsoft 直连 | 同上 |
| [steam-cn.yaml](rules/steam-cn.yaml) | Steam 中国大陆服务直连 | 同上 |
| [games-cn.yaml](rules/games-cn.yaml) | 中国大陆游戏服务直连 | 同上 |
| [foreign.yaml](rules/foreign.yaml) | 国外域名集 | 国内 IP 直连之前 |
| [cn.yaml](rules/cn.yaml) 第二条 | 国内 IP 直连 | 最终兜底之前 |
| [fallback.yaml](rules/fallback.yaml) | 未匹配流量及 UDP 保护 | 替换末尾的兜底规则 |

- 将片段的 `rule-providers`、`sub-rules` 子项分别并入同名字段，每个只定义一次。把 `rules` 列表项插到表中对应位置。片段不能单独作为订阅导入。
- 把片段中的策略组名换成已有的组名。手动合并时需自行检查兜底组是否包含直连选项。

## 规则来源与更新

23 个远程规则集（19 个域名集、4 个 IP 集）来自 [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo)。[仓库工作流](../.github/workflows/netflix.yml) 计划每天北京时间 09:30 同步到 [mrs/](mrs/)，校验通过且有变化才提交。脚本和 YAML 片段都从本仓库读取规则，Mihomo 按 `interval: 86400` 每 24 小时检查一次。手动粘贴的脚本或片段需要自行同步版本。
