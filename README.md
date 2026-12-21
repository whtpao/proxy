# Proxy · Shadowrocket 分流配置

中国大陆网站和局域网直连，**国外网站**和**奈飞**两个分组可分别选择节点。配置只包含分流规则和代理分组，请先在 Shadowrocket（小火箭）里添加自己的节点或订阅。

## 快速导入

复制下方主配置地址。三个远程规则集会随配置一起加载，无需逐个添加。

```text
https://raw.githubusercontent.com/whtpao/proxy/main/shadowrocket/shadowrocket.conf
```

1. 在小火箭底部点「配置」→ 右上角「＋」，粘贴地址并下载。
2. 点 `shadowrocket.conf` →「使用配置」，回到首页，把「全局路由」设为「配置」。
3. 打开「代理分组」，分别为「国外网站」和「奈飞」选择节点。看 Netflix 时，给「奈飞」选择支持目标地区播放的节点。

> 如果之前使用旧仓库或仓库根目录下的配置，请用上方新地址重新导入一次。

## 分流与验证

保持「全局路由」为「配置」，用同一台设备打开下面的测试页。不同网站可能看到不同的公网 IP。

| 流量 | 走哪个出口 | 如何查看 |
| --- | --- | --- |
| Netflix 和 Fast.com | 奈飞 | 打开 [Fast.com](https://fast.com/zh/cn/)，测速后点「显示更多信息」，查看「客户端」地址 |
| 中国大陆网站和局域网 | 直连 | 用 [IPIP](https://www.ipip.net/) 查看本地网络的公网 IP |
| 其他国外网站 | 国外网站 | 用 [IP.SB](https://ip.sb/) 查看代理出口 IP |

[主配置](shadowrocket/shadowrocket.conf) 优先匹配 [奈飞规则集](shadowrocket/netflix/netflix.list)，再处理局域网和中国大陆域名，随后依次匹配 [直连域名集](https://raw.githubusercontent.com/Loyalsoldier/surge-rules/release/direct.txt) 和 [代理域名集](https://raw.githubusercontent.com/Loyalsoldier/surge-rules/release/proxy.txt)。未命中时通过 `GEOIP,CN` 判断是否直连，其余流量由 `FINAL` 交给「国外网站」。

## 规则更新

### 在手机上刷新

- 要**只刷新规则集**，在「配置」页点当前配置文件，选择「编译配置」或「使用配置」。点文件右侧的 ⓘ →「规则集 URL」可检查三个地址是否下载成功。
- 要**同步主配置**，选择「更新配置」。仓库版本会覆盖手机上的本地修改。
- 要**自动刷新**，在「设置」→「配置」开启「自动后台更新」，建议间隔设为 1 天，并在 iOS「设置」→「通用」→「后台 App 刷新」中允许小火箭后台刷新。远程主配置也会随之更新。

当前配置可使用小火箭内置的 GeoIP 数据库，无需填写 MaxMind 账号、许可密钥或 ASN 地址。更多说明见 [Shadowrocket 使用手册](https://github.com/LOWERTOP/Shadowrocket/wiki)。

### 仓库如何同步奈飞规则

[GitHub Actions 工作流](.github/workflows/netflix.yml) 计划每天北京时间 10:37 运行。它通过 [同步脚本](shadowrocket/netflix/sync.py) 从 [MetaCubeX](https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo) 获取 Netflix 域名和 IPv4、IPv6 网段，合并补充域名后生成 `netflix.list`。只有规则变化时才提交，下载或校验失败时保留上一版。

可在 [Actions 运行记录](https://github.com/whtpao/proxy/actions/workflows/netflix.yml) 查看结果。要长期补充奈飞域名，请修改同步脚本中的 `EXTRA`，直接编辑生成的列表会在下次同步时被覆盖。
