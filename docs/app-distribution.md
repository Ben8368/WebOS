# 应用分发

`apps/sandbox-sample/` 是按需安装的沙箱样例，宿主 API 为 1。它请求 `sample.read`，从 MV3 读取两条合成测试数据并返回文本结果。

`apps/location-check/` 是地点核验应用，宿主 API 为 2。它请求 `location.check`，提供界面文案、任务动作顺序和回复稳定判定参数。MV3 按固定组件渲染界面，使用内置小红书和豆包驱动、站点授权及签名 Wasm。应用包更新沿用 Wasm ABI 1。

## 签名目录和包

- 目录入口为 Core `main` 的 `registry/catalog.json`。目录正文包含 `type: app-catalog`、`schemaVersion: 1`、递增的 `sequence`、`issuedAt`、`expiresAt`、`apps` 和 `revokedManifestDigests`。目录条目包含应用 ID、版本、展示名称、描述、包清单 SHA-256。目录最长有效 30 天。
- 应用发布坐标为 `app-<id>-v<version>`。每个包包含 `app-manifest.json` 和一个入口文件，沙箱样例使用 `app.js`，地点核验使用 `location-check.json`。包清单正文绑定 `type: app-package`、应用 ID、版本、宿主 API 和最低版本、所需宿主权限，以及入口文件名、字节数和 SHA-256。
- 两种正文都放进包含 `keyId`、`body`、`signature` 的 JSON 外层。`body` 是原始正文的 Base64，`signature` 是对原始正文做 RSA-SHA256 后的 Base64。包清单 SHA-256 覆盖整个清单文件。MV3 先核对签名和摘要，再读取字段或运行脚本。目录与包清单使用 `core-app-v1` 公钥，按正文类型区分用途。
- MV3 记住本机已接受的最大目录序号和正文摘要，拒绝回放或同序号不同正文。已安装版本启动前重新获取签名目录，并复核本地入口文件和清单。撤销的版本可以停用或卸载。同一版本的文件发布后保持固定。

## 正式发布

1. 生成应用专用 RSA 密钥对，使用 Core 的 `app-release` Environment 保存 PEM 私钥的 Base64，Secret 名为 `CORE_APP_SIGNING_PRIVATE_KEY_B64`。把 SPKI DER 公钥的 Base64 配置为 MV3 Actions Variable `CORE_APP_PUBLIC_KEY_B64`，并构建支持应用目录的工作台。现有 Wasm 和扩展凭证使用各自的签名密钥。
2. 更新对应 `apps/<id>/` 下的入口文件和版本。在 Core `main` 运行 **Sign app distribution** 工作流，填写比已发布目录大的序号。工作流读取并验签当前目录，保留其撤销列表。需要紧急撤销时，在 `revoked_digests` 追加对应的包清单摘要。
3. 下载 `signed-app-distribution`。将新增 `app-<id>-v<version>/` 中的两个文件上传到同名 GitHub prerelease。上传后重新下载，确认 SHA-256 与 Actions 产物逐个一致。重签目录时可复用资产字节一致的旧发布。应用包使用独立的发布标签，现有稳定版 Wasm 仍按原流程发布。
4. 将产物 `catalog.json` 提交到 `registry/catalog.json`。在目录到期前增加 `sequence` 并重新签发。新目录会省略已撤销的当前版本，并保留撤销摘要供宿主检查。应用中心读取失败时，用户仍可停用或卸载本机应用。

应用部署只涉及 GitHub Release 资产和目录文件。样例在不具备工作台权限的 Sandbox 页面中启动独立 Worker，应用界面由工作台渲染。宿主通过独立消息通道绑定应用 ID 和包摘要，校验每次测试数据请求及输出，停用、超时或关闭工作台时终止 Worker。

安装状态、入口文件和应用授权通过 `chrome.storage.local` 的同一条记录提交更新，扩展使用 Web Locks 处理多窗口写入。地点任务开始时，在 IndexedDB 中一并保存检查点、应用版本、清单摘要和已验签的原包。新任务读取当前已启用的安装版本。暂停或中断在可能已经发送的阶段时，恢复按原包再验签，只读取原会话回复。停用、卸载、撤销原包或丢失原包时，恢复会停在检查点。迁移前没有应用包摘要的旧任务仍使用原有只读恢复路径。
