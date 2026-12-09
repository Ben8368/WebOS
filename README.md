# oai-ads-workflow-core

核心服务负责生成地点核验提示词、解析豆包回复，以及校验扩展版本的运行权限。扩展仓库 `oai-ads-workflow-mv3` 独立构建并分发，只接收算法结果。

## 公开运行配置

MV3 在每次核心 API 调用前从本仓库的 `main` 分支读取 [`runtime-config.json`](runtime-config.json)。`enabled` 控制核验任务是否开放。设为 `false` 时可添加可选的 `maintenanceMessage` 告知用户原因。`schemaVersion` 和 `apiVersion` 分别标识配置格式和核心接口版本，目前均为 `1`。

核心服务继续实时检查仓库可见性和签名租期。仓库转为 Private 后，已安装的签名扩展在下一次核心请求时停止核验。

## 运行条件

- `CORE_ENABLED` 为 `true`，且 GitHub API 确认配置的核心仓库为 Public。切成 Private 后，下一次核心请求会被拒绝。重新公开后，仍在有效期内的版本可恢复。
- 扩展使用签名的正式发布凭证。版本的首次 GitHub Release `published_at` 登记在 `RELEASE_WINDOWS`，租期为登记时间起连续 30 天，按服务端时间判断。
- `POST /v1/status` 检查授权，`POST /v1/prompt` 返回提示词，`POST /v1/parse` 返回解析结果。三个接口均实时检查仓库公开状态、租期和签名。

GitHub 返回不可访问、限流或网络失败时，核心接口会拒绝请求。仓库公开期间，任何人都可读取源码，转私有无法收回已下载的副本或已公开的 Fork。

## 部署到 Cloudflare Workers

1. `wrangler.jsonc` 的 `CORE_GITHUB_REPOSITORY` 已指向 `Ben8368/oai-ads-workflow-core`。`ALLOWED_EXTENSION_ORIGINS` 填扩展打包日志给出的 `chrome-extension://<扩展ID>`。多个来源用逗号分隔。
2. 用与 mv3 发布签名私钥配对的 PEM 公钥配置 `BUILD_SIGNING_PUBLIC_KEY_B64`。值是整份 PEM 文件做 Base64 编码后的字符串。可通过 `npx wrangler secret put BUILD_SIGNING_PUBLIC_KEY_B64` 注入。
3. 在 mv3 发布后，从 Actions 摘要复制 `releasedAt`，将版本号和时间**新增**到 `RELEASE_WINDOWS`。保留既有版本的首次登记时间，包括已到期版本。当前流程每次发版都需要登记并部署 core。
4. 将 `CORE_ENABLED` 设为 `true` 并运行 `npx wrangler deploy`。首次启用后，用签名扩展完成一个地点的核验。紧急全局停用可改为 `false` 后重新部署。`REVOKED_BUILD_IDS` 可单独撤销指定 Release，值为逗号分隔的 `github-release-<发布ID>`。

`RELEASE_WINDOWS` 示例

```json
{
  "0.1.0": "2026-12-09T10:00:00.000Z"
}
```

GitHub 未认证 REST API 按来源 IP 限流。正式批量使用可将仅具待检查仓库 **Metadata: read** 权限的令牌存为 Worker secret `GITHUB_METADATA_TOKEN`。服务端即使能读到 Private 仓库的元数据也会拒绝。令牌与发布签名私钥都不进入客户端。[GitHub 仓库接口](https://docs.github.com/en/rest/repos/repos#get-a-repository) · [GitHub API 限流](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

## 本地检查

使用 Node.js 22 运行 `npm test`。测试以临时 RSA 密钥和模拟 GitHub 响应验证授权，无需实际仓库或发布密钥。
