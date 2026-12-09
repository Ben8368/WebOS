import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { handleCoreRequest } from "../src/api-handler.js";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const origin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const service = "https://core.example.invalid";
const releasedAt = "2026-03-01T12:00:00.000Z";
const expiresAt = "2026-03-31T12:00:00.000Z";
const env = {
  ALLOWED_EXTENSION_ORIGINS: origin,
  BUILD_SIGNING_PUBLIC_KEY_B64: Buffer.from(publicKey.export({ format: "pem", type: "spki" })).toString("base64"),
  CORE_ENABLED: "true",
  CORE_GITHUB_REPOSITORY: "owner/oai-ads-workflow-core",
  RELEASE_WINDOWS: { "0.1.0": releasedAt },
};

function signedMeta(changes = {}) {
  const meta = {
    schemaVersion: 2,
    projectName: "oai-ads-workflow",
    version: "0.1.0",
    buildId: "github-release-42",
    releasedAt,
    expiresAt,
    coreApiUrl: service,
    ...changes,
  };
  return { ...meta, signature: sign("RSA-SHA256", Buffer.from(JSON.stringify(meta)), privateKey).toString("base64") };
}

function post(endpoint, buildMeta, config = env) {
  const request = new Request(`${service}/v1/${endpoint}`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ buildMeta, place: "东京塔", text: "unmatched", token: "LC12345678901234567890" }),
  });
  return handleCoreRequest(request, config);
}

test("visibility gates every endpoint and a public repository restores valid releases", async t => {
  t.mock.method(Date, "now", () => Date.parse(releasedAt));
  const publicRepo = { private: false, visibility: "public" };
  let githubStatus = 200;
  let githubRepo = publicRepo;
  let networkError;
  const github = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.github.com/repos/owner/oai-ads-workflow-core");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    if (networkError) throw networkError;
    return Response.json(githubRepo, { status: githubStatus });
  });
  const meta = signedMeta();
  assert.deepEqual(await (await post("status", meta)).json(), { ready: true, engineReady: true });
  assert.match((await (await post("prompt", meta)).json()).prompt, /东京塔/);
  assert.deepEqual(await (await post("parse", meta)).json(), { results: null });

  githubStatus = 404;
  for (const endpoint of ["status", "prompt", "parse"]) assert.equal((await post(endpoint, meta)).status, 403);
  githubStatus = 200;
  githubRepo = { private: true, visibility: "private" };
  assert.equal((await post("status", meta, { ...env, GITHUB_METADATA_TOKEN: "test-token" })).status, 403);
  assert.equal(github.mock.calls.at(-1).arguments[1].headers.Authorization, "Bearer test-token");
  githubRepo = { private: false, visibility: "internal" };
  assert.equal((await post("status", meta)).status, 403);
  githubRepo = {};
  assert.equal((await post("status", meta)).status, 503);
  githubStatus = 429;
  assert.equal((await post("status", meta)).status, 503);
  githubStatus = 200;
  githubRepo = publicRepo;
  networkError = new Error("offline");
  assert.equal((await post("status", meta)).status, 503);
  networkError = null;
  assert.equal((await post("status", meta)).status, 200);
});

test("the first registered release window cannot be renewed by re-signing the same version", async t => {
  let now = Date.parse(expiresAt) - 1;
  t.mock.method(Date, "now", () => now);
  const github = t.mock.method(globalThis, "fetch", async () => Response.json({ private: false, visibility: "public" }));
  const meta = signedMeta();
  assert.equal((await post("status", meta)).status, 200);
  for (const endpoint of ["status", "prompt", "parse"]) {
    now = Date.parse(expiresAt);
    assert.equal((await post(endpoint, meta)).status, 410);
  }
  const republished = signedMeta({
    buildId: "github-release-43",
    releasedAt: "2026-03-31T12:00:00.000Z",
    expiresAt: "2026-04-30T12:00:00.000Z",
  });
  assert.equal((await post("status", republished)).status, 401);
  assert.equal(github.mock.callCount(), 1);
  now = Date.parse(expiresAt) - 1;
  github.mock.mockImplementationOnce(async () => {
    now = Date.parse(expiresAt);
    return Response.json({ private: false, visibility: "public" });
  });
  assert.equal((await post("status", meta)).status, 410);
});

test("revocation, signature validation and manual shutdown happen before calling GitHub", async t => {
  t.mock.method(Date, "now", () => Date.parse(releasedAt));
  const github = t.mock.method(globalThis, "fetch", () => {
    throw new Error("GitHub must not be called for a rejected release");
  });
  const meta = signedMeta();
  assert.equal((await post("status", { ...meta, buildId: "github-release-43" })).status, 401);
  assert.equal((await post("status", { ...meta, schemaVersion: 1 })).status, 401);
  assert.equal((await post("status", meta, { ...env, REVOKED_BUILD_IDS: meta.buildId })).status, 403);
  assert.equal((await post("status", meta, { ...env, RELEASE_WINDOWS: {} })).status, 403);
  assert.equal((await post("status", meta, { ...env, CORE_ENABLED: "false" })).status, 403);
  assert.equal(github.mock.callCount(), 0);
});
