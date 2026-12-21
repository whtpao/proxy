# Clash 分流规则

适用于使用 Mihomo 内核的 Clash Verge Rev。先导入自己的订阅，再选择一种方式使用规则。脚本和 YAML 片段覆盖相同的分流逻辑，二者选一即可。

## 方式一 · 使用覆写脚本

1. 打开 [override.js](https://raw.githubusercontent.com/whtpao/proxy/main/clash/override.js)，将完整内容粘贴到 Clash Verge Rev 的 JavaScript 覆写编辑器，保存并启用。
2. 重新加载订阅，在规则模式下选择 Netflix 和兜底分组的出口。脚本优先沿用已有分组，缺少时创建 `🎬 Netflix` 和 `🐟 漏网之鱼`。
3. 在连接详情里检查匹配的规则与策略组。访问 `fast.com` 可检查 Netflix 分流。

脚本保留订阅中的节点、节点提供器、DNS、IPv6 和 TUN 设置。只需在本机维护接入信息。如果已有负责相同分流的私人覆写，请保留原脚本备份，避免叠加执行。此版本不会创建前置代理或额外出口。

### 匹配顺序

1. 优先判断 Netflix。有目标域名时按域名判断，只有目标 IP 时才用 Netflix IP 规则。保留订阅里的广告策略和明确拒绝规则。
2. 依次处理订阅里第一个 `MATCH` 或 `FINAL` 之前的其他规则。订阅中已有的明确策略优先于下方补充直连。
3. 补充局域网、Apple、Microsoft、Steam 国区、国内游戏和中国大陆直连。Apple 和 Microsoft 使用完整服务域名集。
4. 其余流量由兜底组处理。默认从兜底候选中排除直连和放行策略，允许明确拒绝。没有可用候选时拒绝连接。

[脚本](override.js) 顶部可调整三个选项。将 `ENABLE_CUSTOM_RULES` 设为 `false` 可停用第 3 步。将 `FOLLOW_SUBSCRIPTION_MATCH` 设为 `true` 可沿用订阅的兜底策略，可能直连。`DOMAIN_PACK_MIN` 默认值为 16，用于合并连续同策略的普通域名规则，设为 0 可关闭。

## 方式二 · 按需合并 YAML 片段

这些文件是配置片段，使用时按键合并进已有配置。不要直接把文件地址当作订阅或规则集地址。

| 配置片段 | 作用 | 插入位置 |
| --- | --- | --- |
| [netflix.yaml](rules/netflix.yaml) | Netflix、Fast.com 和 Netflix IP | 明确拒绝或广告例外之后，通用代理规则之前 |
| [local.yaml](rules/local.yaml) | 本机、局域网、私有域名和 IP 直连 | 订阅规则之后、最终兜底之前 |
| [apple.yaml](rules/apple.yaml) | Apple 直连 | 同上 |
| [microsoft.yaml](rules/microsoft.yaml) | Microsoft 直连 | 同上 |
| [steam-cn.yaml](rules/steam-cn.yaml) | Steam 中国大陆服务直连 | 同上 |
| [games-cn.yaml](rules/games-cn.yaml) | 中国大陆游戏服务直连 | 同上 |
| [cn.yaml](rules/cn.yaml) | 中国大陆域名和 IP 直连 | 服务规则之后、最终兜底之前 |
| [fallback.yaml](rules/fallback.yaml) | 未匹配流量及 UDP 保护 | 替换原配置末尾的兜底规则 |

- 将各片段的 `rule-providers`、`sub-rules` 子项分别并入同名字段，按表中位置插入 `rules` 列表项。避免重复定义顶层键。
- 将片段中的 `🎬 Netflix` 和 `🐟 漏网之鱼` 换成已有的策略组名。手动合并时需自行检查兜底组是否包含直连选项。
- 如需自动识别订阅分组、处理嵌套子规则或过滤兜底候选，选择方式一。

## 规则来源与更新

10 个远程规则集来自 [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo)。[仓库工作流](../.github/workflows/netflix.yml) 计划每天北京时间 09:30 同步到 [mrs/](mrs/)。脚本和 YAML 片段都从本仓库读取规则，Mihomo 按 `interval: 86400` 每 24 小时检查一次。手动粘贴的脚本或片段需要自行同步版本。
