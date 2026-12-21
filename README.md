# Proxy · Clash 与 Shadowrocket 分流规则

本仓库提供两套分流配置。先在客户端添加自己的节点或订阅，再按下表选择对应的用法。仓库不提供节点、订阅或账号。

| 客户端 | 从这里开始 | 分流方式 |
| --- | --- | --- |
| Clash Verge Rev（Mihomo） | [覆写脚本](clash/override.js) · [按需选用的 YAML 片段](clash/rules/) | 默认统一切换节点，Netflix、AI 等服务也可单独指定出口 |
| Shadowrocket（小火箭） | [主配置](shadowrocket/shadowrocket.conf) | 国内和局域网直连，国外网站与奈飞可分别选节点 |

**升级 Clash 分组**时，请重新复制下方覆写脚本并重新加载订阅。只刷新远程规则集不会改变分组。小火箭无需操作。

## Clash Verge Rev

### 使用覆写脚本

[打开 override.js 原文](https://raw.githubusercontent.com/whtpao/proxy/main/clash/override.js)

1. 备份已有覆写。将上方脚本的完整内容粘贴到 Clash Verge Rev 的 JavaScript 覆写编辑器，保存并启用。避免同时运行处理相同规则的脚本。
2. 重新加载订阅并切换到「规则」模式。脚本沿用订阅中的节点、DNS、IPv6 和 TUN 设置，不会创建额外出口。
3. 在「代理」页找到第一个策略组「🚀 节点选择」。如果订阅已有「节点选择」「代理选择」或 `Proxy` 等主组，脚本会沿用原名。日常只需在这里切换节点。

**统一切换**时，Netflix、AI 等 11 个服务组以及「国外网站」「漏网之鱼」默认都跟随主组。国内直连和广告拦截规则保持不变。

**单独固定**时，在某个服务组里直接选择节点。例如给 AI 选美国节点，给 Netflix 选新加坡节点。之后切换主组时，这两组会保持原选择。要恢复跟随，在对应组里重新选「节点选择」即可。升级后如果客户端保留了旧选择，只需把想跟随的组切回主组一次。

- **独立分组**包括 Netflix、AI（ChatGPT、Claude、Gemini 等共用一组）、YouTube、Google、GitHub、Telegram、TikTok、Instagram、Facebook、X（Twitter）和 Disney+。Netflix 和 Telegram 同时提供域名及 IP 规则。
- **广告拦截**默认开启。若出现误拦截，可将脚本顶部的 `ENABLE_AD_BLOCK` 改为 `false`。订阅自带的拦截仍然有效。
- **其他网站**依次匹配订阅规则、补充直连域名、国外域名集（`geolocation-!cn`）和国内 IP，剩余流量交给兜底组。

### 只使用部分规则

如果只需要某几类规则，可跳过覆写脚本，从 [20 个 YAML 片段](clash/rules/) 中挑选。把 `rule-providers` 和 `sub-rules` 的子项并入配置中的同名字段，按顺序插入 `rules` 条目，并把策略组名换成自己的组名。片段不能单独作为订阅导入。

各片段的插入位置、脚本开关和兜底行为见 [Clash 详细说明](clash/README.md)。

## Shadowrocket（小火箭）

复制主配置地址，三个远程规则集会随配置一起加载。

```text
https://raw.githubusercontent.com/whtpao/proxy/main/shadowrocket/shadowrocket.conf
```

1. 进入「配置」，点右上角「＋」，粘贴地址并下载。若之前用的是旧仓库或根目录地址，请用此链接重新导入。
2. 点 `shadowrocket.conf` →「使用配置」，回到首页，把「全局路由」设为「配置」。
3. 打开「代理分组」，分别为「国外网站」和「奈飞」选择节点。给「奈飞」选择支持目标地区播放的节点。

小火箭先匹配 [奈飞规则](shadowrocket/netflix/netflix.list)，再处理局域网和中国大陆域名后缀，随后依次匹配 [直连域名集](shadowrocket/domains/direct.txt) 和 [代理域名集](shadowrocket/domains/proxy.txt)。未命中时按 `GEOIP,CN` 判断是否直连，其余流量交给「国外网站」。可以直接使用内置 GeoIP 数据库，无需填写 MaxMind 账号、许可密钥或 ASN 地址。

## 验证分流

保持客户端处于规则模式，用同一台设备打开下面的页面。若结果和预期不同，先在连接记录中查看命中的规则和实际节点。Clash 原订阅中的明确规则可能改变测试网站的出口。

| 测试页 | 查看内容 |
| --- | --- |
| [Fast.com](https://fast.com/zh/cn/) | 测速后点「显示更多信息」，查看「客户端」地址，核对奈飞出口 |
| [IPIP](https://www.ipip.net/) | 查看国内网站的公网 IP，核对直连出口 |
| [IP.SB](https://ip.sb/) | 查看国外网站的公网 IP，核对代理出口 |

## 规则更新

### 仓库每天同步

[GitHub Actions 工作流](.github/workflows/netflix.yml) 计划每天**北京时间 09:30**（UTC 01:30）启动，检查以下 26 份远程规则。实际启动时间可能因排队稍有延迟。

| 规则 | 数量 | 上游 |
| --- | ---: | --- |
| [Clash 域名和 IP 规则](clash/mrs/) | 23 | [MetaCubeX](https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo) 的 GeoSite 和 GeoIP 数据 |
| [小火箭直连和代理域名集](shadowrocket/domains/) | 2 | [Loyalsoldier/surge-rules](https://github.com/Loyalsoldier/surge-rules/tree/release) 的 `direct.txt` 和 `proxy.txt` |
| [小火箭奈飞规则](shadowrocket/netflix/netflix.list) | 1 | [同步脚本](shadowrocket/netflix/sync.py) 合并 MetaCubeX 的 Netflix 域名、IPv4、IPv6 网段和补充域名 |

全部校验通过且内容有变化时，[同步程序](.github/scripts/sync_rules.py) 才会统一提交。下载或校验失败时，仓库保留上一版。可在 [Actions 运行记录](https://github.com/whtpao/proxy/actions/workflows/netflix.yml) 查看结果或手动运行工作流。

需要长期补充小火箭奈飞域名时，请修改同步脚本中的 `EXTRA`。直接修改生成的规则文件会在同步时被覆盖。工作流不改写手动维护的配置、分组、覆写脚本或 YAML 片段，也不更新设备内置的 GeoIP 数据库。

### 客户端何时生效

仓库更新后，设备会在各自下次刷新成功时使用新规则。

- **Clash** 按 `interval: 86400` 每 24 小时检查一次远程 MRS 文件。手动粘贴的脚本或 YAML 片段本身有改动时，需重新复制。
- **小火箭只刷新规则集**时，在「配置」页点当前文件，选择「编译配置」或「使用配置」。点文件旁的 ⓘ →「规则集 URL」可检查三个文件是否下载成功。
- **小火箭更新主配置**时，点「更新配置」。仓库版本会覆盖本地修改，请先备份自定义内容。
- **小火箭自动刷新**可在「设置」→「配置」开启「自动后台更新」，建议间隔设为 1 天。iOS 还需在「设置」→「通用」→「后台 App 刷新」允许小火箭后台刷新。远程主配置也会随之更新，详见 [使用手册](https://github.com/LOWERTOP/Shadowrocket/wiki)。

## 数据来源与许可

上表中的第三方规则数据保留各自的上游许可，见 [MetaCubeX 许可](https://github.com/MetaCubeX/meta-rules-dat/blob/master/LICENSE)、[Loyalsoldier 许可](https://github.com/Loyalsoldier/surge-rules/blob/master/LICENSE) 和 [GPL-3.0 文本](third-party/GPL-3.0.txt)。本仓库其余内容见 [LICENSE](LICENSE)。
