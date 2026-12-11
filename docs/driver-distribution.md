# 独立网站驱动

小红书搜索封面驱动由 `drivers/xhs-search/driver.json` 定义。驱动包提供只读搜索的卡片和封面选择器。MV3 内置适配器负责访问固定来源、核对搜索词与顶层文档、处理登录与访问限制，并验证结果和图片范围。用户在地点核验设置中自定义的选择器优先。

## 发布

1. 生成独立的 RSA 签名密钥，私钥以 PEM 的 Base64 存入 Core 的 `driver-release` Environment，Secret 为 `CORE_DRIVER_SIGNING_PRIVATE_KEY_B64`。把对应的 SPKI DER 公钥的 Base64 配置为 MV3 Variable `CORE_DRIVER_PUBLIC_KEY_B64`。部署前先备好签名目录及驱动资产。
2. 修改驱动配置并提高驱动版本，在 Core 主分支运行 **Sign driver distribution**，使用比已发布目录更大的序号。工作流验证原目录并保留撤销摘要。
3. 下载 `signed-driver-distribution`，将 `driver.json` 发到 `driver-xhs-search-v<version>` 的独立 GitHub prerelease，并重新下载核对 SHA-256。已有版本资产按原字节复用。
4. 将签名索引 `drivers.json` 提交至 `registry/drivers.json`。索引有效期最长 30 天。按摘要撤销驱动时，更新目录序号并重新签发。

配置公钥的 MV3 会在新任务读取封面前检查目录有效期、序号、签名与撤销记录，再下载对应的固定资产。目录或资产验证失败时，任务停在封面读取阶段。任务记录所用驱动的版本和摘要。恢复豆包回复使用原会话和任务检查点，适用于原搜索驱动已撤销或下线的场景。未配置驱动公钥的构建使用内置选择器。
