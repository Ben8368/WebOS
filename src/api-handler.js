import { makePrompt, parseReply } from "./algorithm.js";
import { authorizeRelease } from "./release-authorization.js";

const jsonResponse = (status, body, cors = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors },
});

function algorithmReady() {
  const token = `LC${"0".repeat(20)}`;
  const prompt = makePrompt("AutoOAI 核心检查", token);
  const images = Array.from({ length: 5 }, (_, index) => ({
    index: index + 1,
    result: "无法确定",
    confidence: "低",
    reason: "核心算法检查",
  }));
  const reply = `${JSON.stringify({ task: token, images })}\nEND_${token}`;
  const parsed = parseReply(reply, token);
  return typeof prompt === "string" && prompt.includes(token)
    && Array.isArray(parsed) && parsed.length === 5;
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_EXTENSION_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

export async function handleCoreRequest(request, env) {
  const cors = corsHeaders(request, env);
  if (!cors) return jsonResponse(403, { message: "扩展来源未授权。" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return jsonResponse(405, { message: "仅支持 POST 请求。" }, cors);
  const url = new URL(request.url);
  if (!["/v1/status", "/v1/prompt", "/v1/parse"].includes(url.pathname)) {
    return jsonResponse(404, { message: "核心服务接口不存在。" }, cors);
  }
  if (env.CORE_ENABLED !== "true") return jsonResponse(403, { message: "核心算法服务已停用。" }, cors);
  if (Number(request.headers.get("Content-Length") || 0) > 300_000) return jsonResponse(413, { message: "请求内容过大。" }, cors);

  let body;
  try { body = await request.json(); }
  catch { return jsonResponse(400, { message: "请求不是有效 JSON。" }, cors); }
  const releaseError = await authorizeRelease(body?.buildMeta, url.origin, env);
  if (releaseError) return jsonResponse(releaseError.status, { message: releaseError.message }, cors);

  if (url.pathname === "/v1/status") {
    return jsonResponse(200, { ready: true, engineReady: algorithmReady() }, cors);
  }
  if (url.pathname === "/v1/prompt") {
    if (typeof body.place !== "string" || !body.place.trim() || body.place.length > 300
      || typeof body.token !== "string" || !/^LC[a-z0-9]{20}$/i.test(body.token)) {
      return jsonResponse(400, { message: "地点或任务编号无效。" }, cors);
    }
    return jsonResponse(200, { prompt: makePrompt(body.place.trim(), body.token) }, cors);
  }
  if (typeof body.text !== "string" || body.text.length > 250_000
    || typeof body.token !== "string" || !/^LC[a-z0-9]{20}$/i.test(body.token)) {
    return jsonResponse(400, { message: "豆包回复或任务编号无效。" }, cors);
  }
  return jsonResponse(200, { results: parseReply(body.text, body.token) }, cors);
}
