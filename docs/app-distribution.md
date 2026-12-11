# 应用分发

`apps/sandbox-sample/` 是按需安装的沙箱样例，宿主 API 为 1。它请求 `sample.read`，从 MV3 读取两条合成测试数据并返回文本结果。

`apps/location-check/` 是地点核验的兼容应用包，宿主 API 为 2。它声明 `location.check`，提供任务动作顺序和回复稳定判定参数。WebVPS 通过应用中心安装 AutoOAI（应用 ID 仍为 location-check），复用原签名包和后台任务兼容逻辑。应用包沿用 Wasm ABI 1。

## 签名目录和包

- 目录入口为 Core `main` 的 `registry/catalog.json`。目录正文包含 `type: app-catalog`、`schemaVersion: 1`、递增的 `sequence`、`issuedAt`、`expiresAt`、`apps` 和 `revokedManifestDigests`。新签发的目录还包含 `previousCatalogSha256`，记录上一版目录文件原始字节的 SHA-256，首次发布时为 `null`。目录条目包含应用 ID、版本、展示名称、描述、包清单 SHA-256。目录最长有效 30 天。
- 应用发布坐标为 `app-<id>-v<version>`。每个包包含 `app-manifest.json` 和一个入口文件。包清单正文绑定 `type: app-package`、应用 ID、版本、`runtime`、宿主 API 和最低版本、所需宿主能力，以及入口文件名、字节数和 SHA-256。
- 两种正文都放进包含 `keyId`、`body`、`signature` 的 JSON 外层。`body` 是原始正文的 Base64，`signature` 是对原始正文做 RSA-SHA256 后的 Base64。包清单 SHA-256 覆盖整个清单文件。MV3 先核对签名和摘要，再读取字段或运行脚本。`core-app-v1` 标识应用签名协议，按正文类型区分目录和包清单。
- MV3 记住本机已接受的最大目录序号和正文摘要，拒绝回放或同序号不同正文。已安装版本启动前重新获取签名目录，并复核本地入口文件和清单。撤销的版本可以停用或卸载。同一版本的文件发布后保持固定。

| `runtime` | `hostApiVersion` | 入口 | 宿主支持 |
| --- | --- | --- | --- |
| `javascript` | 1 | `app.js` | 沙箱运行，支持经应用授权的 `sample.read` |
| `workflow` | 2 | `location-check.json` | 地点核验后台任务兼容，要求 `location.check` |
| `javascript` | 3 | `app.js` | 沙箱运行，支持 `host.capabilities` 和 `sample.records` |
| `desktop` | 4 | `desktop.json` | 文件管理、下载，要求 WebVPS 0.2.0 或更高版本 |

新版 MV3 先按签名清单的 `runtime` 选择处理器，再复核 API 版本、入口和能力。旧清单没有 `runtime` 时，按原 API 版本识别，已安装的包和固定在任务检查点的原包仍可读取。旧版 MV3 可继续识别 API 1 和 2 的包。API 3 的应用须在支持该版本的 MV3 发布后启用。发布过的版本沿用原字节及摘要。为已发布的包添加字段或更新 SDK 后重新打包时，使用新的应用版本发布。

| 交付边界 | 固定项 | 升级与恢复条件 |
| --- | --- | --- |
| 应用目录和包 | 目录和包 schema 1、宿主 API 1–4 | 每个包声明自己的 `minimumHostVersion`，宿主同时检查 API、入口和能力 |
| 网站驱动 | 独立签名目录和驱动 schema 1 | 仅用于宿主内置的只读适配器，任务记录已用驱动的版本和摘要 |
| Core | 配置 schema 2、运行清单 schema 1、Wasm ABI 1 | 运行前复核最低 Core 版本、签名、摘要和 ABI；恢复继续使用任务固定的 Core |
| 任务检查点 | 应用 ID、版本、清单摘要与原始签名包 | 保留未完成任务的原包，恢复时复查授权与撤销记录 |

schema 1 每个包由一个独立入口和清单组成。第三方依赖和跨应用依赖需要新的宿主协议；本版打包仅使用仓库内的 SDK，发布发现非空依赖声明时停止。已发布的旧清单仍可读取。

## JavaScript 应用 SDK

在 `apps/<id>/` 添加 `package.json` 和 `app.js`。清单声明 `runtime: javascript`、`hostApiVersion: 3` 和所需的 `capabilities`。签名脚本发现应用目录，将 `sdk/sandbox.js` 与应用源码合为单一入口并签署。可以从 [浏览器能力应用](../apps/host-capabilities/app.js) 开始。

- `runAutoOaiApp(async host => ({ title, rows }))` 是入口。返回标题和字符串数组，由工作台呈现。
- `host.features()` 需要 `host.capabilities`，返回标签页、注入、主机权限检查、CPU 和内存接口的可用性布尔值。
- `host.withSampleRecords(read)` 需要 `sample.records`。SDK 打开句柄、读取合成记录并释放句柄。句柄只在创建它的应用运行中有效，停用或终止运行时由宿主回收。
- 每次运行有 5 秒和 8 次请求的上限。工作台的授权提示来自签名清单，宿主逐次检查当前授权。能力探测的布尔值不代表应用获得直接调用对应 Chrome API 的权限。

## 正式发布

1. 生成应用专用 RSA 密钥对，使用 Core 的 `app-release` Environment 保存 PEM 私钥的 Base64，Secret 名为 `CORE_APP_SIGNING_PRIVATE_KEY_B64`。把 SPKI DER 公钥的 Base64 配置为 Core 和 MV3 的仓库级 Actions Variable `CORE_APP_PUBLIC_KEY_B64`，分别用于合并检查和扩展验签。构建支持应用目录的工作台。现有 Wasm 和扩展凭证使用各自的签名密钥。
2. 更新对应 `apps/<id>/` 下的入口文件和版本。在 Core `main` 运行 **Sign app distribution** 工作流，填写比已发布目录大的序号。工作流读取并验签当前目录，保留其撤销列表。需要紧急撤销时，在 `revoked_digests` 追加对应的包清单摘要。
3. 下载 `signed-app-distribution`。将新增 `app-<id>-v<version>/` 中的两个文件（清单和入口）上传到同名 GitHub prerelease。上传后重新下载，确认 SHA-256 与 Actions 产物逐个一致。重签目录时可复用资产字节一致的旧发布。应用包使用独立的发布标签，现有稳定版 Wasm 仍按原流程发布。
4. 通过 PR 将产物 `catalog.json` 提交到 `registry/catalog.json`。必需 CI 对照 PR 测试合并所用的 `main` 版本，验证签名、递增序号、已有撤销记录和前序目录摘要。如果签发后 `main` 上的目录有更新，从当前 `main` 重新签发后替换 PR 产物。在目录到期前增加 `sequence` 并重新签发。应用中心读取失败时，用户仍可停用或卸载本机应用。

应用部署只涉及 GitHub Release 资产和目录文件。样例在不具备工作台权限的 Sandbox 页面中启动独立 Worker，应用界面由工作台渲染。宿主通过独立消息通道绑定应用 ID 和包摘要，校验每次测试数据请求及输出，停用、超时或关闭工作台时终止 Worker。

安装状态、入口文件和应用授权通过 `chrome.storage.local` 的同一条记录提交更新，扩展使用 Web Locks 处理多窗口写入。地点任务开始时，在 IndexedDB 中一并保存检查点、应用版本、清单摘要和已验签的原包。新任务读取当前已启用的安装版本。暂停或中断在可能已经发送的阶段时，恢复按原包再验签，只读取原会话回复。停用、卸载、撤销原包或丢失原包时，恢复会停在检查点。迁移前没有应用包摘要的旧任务仍使用原有只读恢复路径。

更新失败时，本机保留此前提交的旧版本和授权。目录撤销记录持续累积，宿主拒绝后续遗漏已生效撤销记录的目录。已成功发布的版本需要回退时，发布新的目录序号并引用没有被撤销的原签名包，保留该包的原字节和摘要。发布工作流摘要包含提交、目录序号、目录摘要、签名公钥指纹和包清单摘要。

## 计划轮换应用签名密钥

1. 在 MV3 保留原 `CORE_APP_PUBLIC_KEY_B64`，将新公钥配置为 `CORE_APP_ROTATION_PUBLIC_KEY_B64`，先发布并部署可验证两把公钥的过渡扩展。仍只信任旧公钥的扩展需要更新才能读取切换后的目录。
2. 在 Core 仓库将旧 SPKI DER 公钥的 Base64 配置为仓库级 Variable `CORE_APP_PREVIOUS_PUBLIC_KEY_B64`，并将仓库级 `CORE_APP_PUBLIC_KEY_B64` 更新为新公钥。在 Core 的 `app-release` Environment 将 `CORE_APP_SIGNING_PRIVATE_KEY_B64` 更新为新私钥。为将要签发的应用使用新的发布版本。工作流使用旧公钥验证当前目录，继承其撤销记录，以更大的序号用新私钥签发目录及包。合并检查允许旧公钥验证当前目录，要求待发布目录通过新公钥验证。签名改变会改变清单字节和摘要，旧发布资产须保留原字节。
3. 按正式发布步骤先上传并复核新包，再提交新目录。过渡扩展可以读取新目录并继续验签已安装的旧包与恢复任务固定的旧包。原有摘要、撤销和授权检查继续生效。
4. 新目录发布后可移除 Core 的旧公钥变量。已安装的旧包升级、依赖旧包的恢复任务结束后，将新公钥设为 MV3 的 `CORE_APP_PUBLIC_KEY_B64`，移除 `CORE_APP_ROTATION_PUBLIC_KEY_B64` 并发布新扩展。
