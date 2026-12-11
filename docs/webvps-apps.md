# WebOS 应用和 WebKernel

WebOS 管理 AutoOAI、文件管理和下载的界面源码及签名包。WebKernel 随 WebVPS 打包由 Git 子模块固定的应用源码。应用中心通过 WebOS 的签名目录安装和授权这些界面。新安装默认只显示应用中心，安装成功的应用会出现在桌面。

| 应用 | 保留的应用 ID | 签名包 |
| --- | --- | --- |
| AutoOAI | `location-check` | 原工作流包及原 ABI，复用历史任务检查点 |
| 文件管理 | `workspace-settings` | 宿主 API 4 的桌面入口，保留现有预览 |
| 下载 | `fetcher` | 宿主 API 4 的桌面入口，保留现有预览 |

桌面入口只包含已知应用 ID。WebKernel 验签、核对并用该 ID 打开扩展内置的对应界面。应用图标随对应 WebOS 源码提交一并打包。

WebOS 继续签署 Wasm、应用和驱动。WebKernel 签署扩展发布凭证，并使用现有 Chrome 扩展公钥固定扩展 ID。只要仍支持扩展 v0.1.0，新版 Wasm 清单就继续签署旧仓库 URL，由 GitHub 重定向到 WebOS。新版 WebVPS 可以读取两种地址格式的清单。切换清单 URL 前，先在 `runtime-config.json` 将最低扩展版本提高到支持两种地址的已发布版本。已有清单、签名、摘要、应用 ID 和 Chrome 存储标识沿用原值。

现有 WebOS 及 WebKernel 的两个运行时公钥变量应保持一致。首次发布应用目录前，按[应用分发](app-distribution.md)配置独立应用密钥，把公钥配置在两个仓库，由 WebOS 的 `app-release` Environment 独占私钥。先部署能验证应用目录的 WebVPS，再签发和上传包，最后提交签名目录。
