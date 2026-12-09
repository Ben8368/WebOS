const encoder = new TextEncoder();
const releaseLengthMs = 30 * 24 * 60 * 60 * 1000;
const decodeBase64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

function signedFields(meta) {
  return JSON.stringify({
    schemaVersion: meta.schemaVersion,
    projectName: meta.projectName,
    version: meta.version,
    buildId: meta.buildId,
    releasedAt: meta.releasedAt,
    expiresAt: meta.expiresAt,
    coreApiUrl: meta.coreApiUrl,
  });
}

async function validateRelease(meta, requestOrigin, env) {
  if (!meta || meta.schemaVersion !== 2 || meta.projectName !== "oai-ads-workflow"
    || typeof meta.version !== "string" || !/^\d+\.\d+\.\d+$/.test(meta.version)
    || typeof meta.buildId !== "string" || !/^github-release-\d+$/.test(meta.buildId)
    || typeof meta.signature !== "string" || !meta.signature) {
    return { status: 401, message: "请使用 GitHub Release 发布的签名版本。" };
  }
  const registered = env.RELEASE_WINDOWS?.[meta.version];
  if (typeof registered !== "string") {
    return { status: 403, message: "此版本尚未登记或已停止授权。" };
  }
  const releasedAt = Date.parse(registered);
  const expiresAt = releasedAt + releaseLengthMs;
  if (!Number.isFinite(releasedAt) || Date.parse(meta.releasedAt) !== releasedAt
    || Date.parse(meta.expiresAt) !== expiresAt || meta.coreApiUrl !== requestOrigin) {
    return { status: 401, message: "发布凭证与登记的租期或核心服务地址不符。" };
  }
  const now = Date.now();
  if (now < releasedAt) return { status: 401, message: "此版本尚未生效。" };
  if (now >= expiresAt) return { status: 410, message: `此版本已于 ${meta.expiresAt} 到期，请更新扩展。` };

  let key;
  try {
    const pem = atob(env.BUILD_SIGNING_PUBLIC_KEY_B64);
    const der = decodeBase64(pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, ""));
    key = await crypto.subtle.importKey("spki", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  } catch {
    return { status: 503, message: "核心服务签名公钥配置无效。" };
  }
  let valid;
  try {
    valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, decodeBase64(meta.signature), encoder.encode(signedFields(meta)),
    );
  } catch {
    valid = false;
  }
  if (!valid) return { status: 401, message: "发布凭证签名无效。" };

  const revoked = (env.REVOKED_BUILD_IDS || "").split(",").map(value => value.trim());
  if (revoked.includes(meta.buildId)) return { status: 403, message: "此发布的授权已撤销。" };
  return null;
}

async function checkRepositoryVisibility(env) {
  const slug = env.CORE_GITHUB_REPOSITORY;
  if (typeof slug !== "string" || !/^[\w-]+\/[\w.-]+$/.test(slug)) {
    return { status: 503, message: "核心仓库尚未配置。" };
  }
  const unavailable = { status: 503, message: "暂时无法确认核心仓库公开状态，请稍后重试。" };
  const inaccessible = { status: 403, message: "核心仓库未公开或不可访问，核验任务已停用。" };
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "oai-ads-workflow-core",
  };
  if (env.GITHUB_METADATA_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_METADATA_TOKEN}`;

  try {
    const response = await fetch(`https://api.github.com/repos/${slug}`, {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return inaccessible;
    if (!response.ok) return unavailable;
    const repo = await response.json();
    if (repo?.private === true || ["private", "internal"].includes(repo?.visibility)) return inaccessible;
    if (repo?.private !== false || repo.visibility !== "public") return unavailable;
    return null;
  } catch {
    return unavailable;
  }
}

export async function authorizeRelease(meta, requestOrigin, env) {
  const error = await validateRelease(meta, requestOrigin, env);
  if (error) return error;
  const repositoryError = await checkRepositoryVisibility(env);
  if (repositoryError) return repositoryError;
  if (Date.now() >= Date.parse(meta.expiresAt)) {
    return { status: 410, message: `此版本已于 ${meta.expiresAt} 到期，请更新扩展。` };
  }
  return null;
}
