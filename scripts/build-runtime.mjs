import { createHash, createPrivateKey, sign } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const eventPath = process.env.GITHUB_EVENT_PATH;
if (!eventPath) throw new Error("GITHUB_EVENT_PATH is required for a signed runtime release.");
const event = JSON.parse(await readFile(eventPath, "utf8"));
const release = event.release;
if (event.action !== "published" || release?.draft !== false || release.prerelease !== false || !/^v\d+\.\d+\.\d+$/.test(release.tag_name || "")) {
  throw new Error("Publish a stable core release tagged vMAJOR.MINOR.PATCH.");
}
const cargoToml = await readFile(resolve(root, "Cargo.toml"), "utf8");
const crateVersion = cargoToml.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (release.tag_name !== `v${crateVersion}`) throw new Error("The Core Release tag must match Cargo.toml's package version.");
if (!process.env.CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64) throw new Error("CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64 secret is required.");

const wasmPath = resolve(root, "target/wasm32-unknown-unknown/release/webos.wasm");
const wasm = await readFile(wasmPath);
const outputDir = resolve(root, "dist");
await mkdir(outputDir, { recursive: true });
const assetPath = resolve(outputDir, "core.wasm");
await writeFile(assetPath, wasm);
// Existing v1.0.0 clients require the original URL recorded in the signed manifest.
const repository = crateVersion === "1.0.0" ? "Ben8368/oai-ads-workflow-core" : "Ben8368/WebOS";
const url = `https://github.com/${repository}/releases/download/${release.tag_name}/core.wasm`;
const fields = {
  schemaVersion: 1,
  abiVersion: 1,
  coreVersion: release.tag_name.slice(1),
  tagName: release.tag_name,
  minimumExtensionVersion: "0.1.0",
  publishedAt: new Date(release.published_at).toISOString(),
  wasm: { url, sha256: createHash("sha256").update(wasm).digest("hex"), size: wasm.length },
};
const privateKey = createPrivateKey(Buffer.from(process.env.CORE_RUNTIME_SIGNING_PRIVATE_KEY_B64, "base64").toString("utf8"));
if (privateKey.asymmetricKeyType !== "rsa") throw new Error("Runtime signing key must be RSA PEM.");
const manifestBytes = Buffer.from(`${JSON.stringify(fields, null, 2)}\n`, "utf8");
const signature = sign("RSA-SHA256", manifestBytes, privateKey);
await writeFile(resolve(outputDir, "runtime-manifest.json"), manifestBytes);
await writeFile(resolve(outputDir, "runtime-manifest.sig"), `${signature.toString("base64")}\n`, "ascii");
console.log(`Built signed runtime ${fields.coreVersion} (${fields.wasm.size} bytes)`);
