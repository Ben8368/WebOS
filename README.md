# WebOS

WebOS 管理 WebVPS 的应用、签名应用目录、驱动和 Wasm 运行时。WebKernel 构建的扩展从本仓库的 GitHub Releases 下载签名后的 Wasm 运行时，在扩展页本地执行提示词生成和回复解析。本仓库不部署 Worker 或应用服务器。

开发约定见 [AGENTS.md](AGENTS.md)。

双仓库的宿主边界、按需应用分发和迁移顺序见 [AutoOAI 架构设计](docs/architecture.md)。

应用中心的签名目录、沙箱样例和发布流程见 [应用分发](docs/app-distribution.md)。三个业务应用及双仓库协作见 [WebVPS 应用](docs/webvps-apps.md)。

## 目录

- `src/lib.rs`：提示词生成、严格的回复解析，以及基于 JSON 的精简 Wasm ABI。
- `runtime-config.json`：公开运行开关，包含最低支持的扩展/Core 版本、已登记的扩展发布窗口和撤销的构建。扩展每次调用 Core 前读取；GitHub 不可访问时停止新任务。
- `scripts/build-runtime.mjs`：整理构建出的 `core.wasm`，生成含 SHA-256 的运行清单并签名。
- `scripts/publish-runtime.mjs`：复核签名包，上传 Release 资产并下载校验。
- `.github/workflows/`：原生测试、Wasm 构建、与 MV3 的运行时契约测试和 Release 资产发布。

## Wasm ABI

每次调用接收一个 JSON 请求，`op` 取值为 `version`、`prompt` 或 `parse`，无效输入返回 `null`。模块没有任何 import，不访问 Chrome API、Cookie、DOM 或网络。

## 发布 Core

1. 按 `rust-toolchain.toml` 安装 Rust 和 `wasm32-unknown-unknown` target。
2. 首次发布前生成用于 Core 运行时签名的 RSA 3072 位密钥对。私钥 PEM 存放在两个仓库之外，将其 Base64 值配置为 `release` Environment 的 Secret `CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64`。
3. 将对应公钥转为 SPKI DER 并做 Base64，在两个仓库都设置 Actions Variable `CORE_RUNTIME_PUBLIC_KEY_B64`。Core 发布前用它复核签名包，MV3 构建时将其内置到 JavaScript 中。私钥只保存在 Core 的 Actions Secret。
4. 每次发布前，将 `Cargo.toml` 的 `version` 和 `Cargo.lock` 中对应的包版本改为目标版本并提交，然后创建与之匹配、tag 为 `vMAJOR.MINOR.PATCH` 的稳定版 GitHub Release。
5. 发布工作流先把签名包保存为 Actions artifact，再上传 `core.wasm`、`runtime-manifest.json` 和 `runtime-manifest.sig`。重跑同一次工作流会复用该签名包；已存在的资产必须与之逐字节一致，才会补传缺失资产。工作流最后下载三个已发布资产并校验，通过后才报告成功。若原签名包已不可用且重新构建结果不同，请发布新版本。
6. 扩展在执行前验证清单原始字节的签名和 Wasm 的 SHA-256。发布摘要记录源码提交、签名公钥指纹和复核后资产的 SHA-256。计划轮换按下节处理。

生成并编码密钥的示例（在本地执行，不要提交 PEM 文件）：

```powershell
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out core-runtime-private.pem
openssl pkey -in core-runtime-private.pem -pubout -out core-runtime-public.pem
openssl pkey -pubin -in core-runtime-public.pem -outform DER -out core-runtime-public.der
[Convert]::ToBase64String([IO.File]::ReadAllBytes('core-runtime-private.pem'))
[Convert]::ToBase64String([IO.File]::ReadAllBytes('core-runtime-public.der'))
```

第一段 Base64 填入 Core 的 `release` Environment Secret，第二段填入两个仓库的 Actions Variable。配置完成后，将本地私钥 PEM 安全备份，并从普通工作目录中删除。

在 GitHub 仓库设置中，将 `release` Environment 限制为发布 tag，并配置审批人。发布 tag 保护规则阻止移动或删除现有的 Core、应用和驱动发布标签。发布工作流检查稳定版 Core 标签指向的提交在 `main` 历史中。迁移时从私钥备份设置 Environment Secret，核对对应公钥后移除原仓库级同名 Secret。

### 计划轮换 Core 签名密钥

1. 在 WebKernel 保留当前 `CORE_RUNTIME_PUBLIC_KEY_B64`，把下一把公钥保存为 `CORE_RUNTIME_ROTATION_PUBLIC_KEY_B64`。先发布并部署同时信任两把公钥的扩展。
2. 在 WebOS 把旧公钥设为 `CORE_RUNTIME_PREVIOUS_PUBLIC_KEY_B64`，再切换 `CORE_RUNTIME_PUBLIC_KEY_B64` 与 `release` Environment 私钥。发布新 Core 版本。历史发布保留原签名和资产，恢复同一次发布时才允许使用旧公钥复核已存档的签名包。
3. 确认新版本发布通过，再更新运行配置。过渡期内仍需恢复旧 Core 任务时保留旧公钥。旧任务结束后发布仅信任新公钥的扩展，并退役旧公钥变量。按应用分发流程独立演练应用密钥轮换。

## 维护运行配置

- Core 发布工作流成功后，将 `runtime-config.json.latestCoreVersion` 更新为已校验的版本。
- 每次 MV3 稳定版发布后，将其首次 `releasedAt` 时间登记到 `runtime-config.json` 的 `releaseWindows[版本号]`，提交到 `main`。已登记的时间保持原值，不要修改。
- 撤销某个扩展构建：把 `github-release-<id>` 加入 `revokedBuildIds`。
- 全局停用：把 `enabled` 设为 `false`，可在 `maintenanceMessage` 中填写提示语。

`Verify published releases` 每日检查已配置的 Core 资产和最新稳定版 MV3 的登记。租期剩余不超过 7 天时发出 Actions 告警。检查使用只读权限，登记仍以 MV3 发布摘要中的时间为准。

## 运行与授权的边界

扩展每次执行任务都会检查 `runtime-config.json` 和签名清单。将 `enabled` 设为 `false`、把仓库转为 Private 或发布不兼容的配置，都会停止新任务。此前下载的 Wasm 可能仍留在扩展存储中；客户端授权无法抵御用户修改扩展，不能视为 DRM。发布签名用于防止意外或未经认证的资产替换，而不是防御恶意的客户端持有者。

`runtime-config.json` 由 GitHub 以 HTTPS 分发。GitHub 的缓存可能延迟配置变更生效，紧急停用后应从使用端确认配置已更新。

请保护 Core 默认分支和 Release tag，并限制仓库写权限。只有受信任的 Core 发布工作流才能读取 `CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64`，PR 工作流不得读取。保护私钥也意味着要保护读取它的工作流代码。

## 本地构建

```powershell
rustup target add wasm32-unknown-unknown
cargo fmt --all
cargo test --locked
cargo build --locked --release --target wasm32-unknown-unknown
node --test tests/publish-runtime.test.mjs
```
