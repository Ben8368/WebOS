import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { reportRelease } from "./release-audit.mjs";

const assetNames = ["core.wasm", "runtime-manifest.json", "runtime-manifest.sig"];
const [wasmName, manifestName, signatureName] = assetNames;

export async function publishRuntime(tag, dist, publicKey, gh, previousPublicKey) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) throw new Error("A stable release tag is required.");
  const bundle = new Map(await Promise.all(assetNames.map(async name => [name, await readFile(join(dist, name))])));
  const wasm = bundle.get(wasmName);
  const manifestBytes = bundle.get(manifestName);
  const signature = Buffer.from(bundle.get(signatureName).toString("ascii").trim(), "base64");
  const trustedKeys = previousPublicKey ? [publicKey, previousPublicKey] : [publicKey];
  const signer = trustedKeys.find(key => key.asymmetricKeyType === "rsa" && verify("RSA-SHA256", manifestBytes, key, signature));
  if (!signer) {
    throw new Error("The staged manifest signature does not match the runtime public key.");
  }
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  if (manifest.tagName !== tag || manifest.coreVersion !== tag.slice(1)
    || manifest.wasm?.size !== wasm.length || manifest.wasm.sha256 !== createHash("sha256").update(wasm).digest("hex")) {
    throw new Error("The staged runtime bundle does not match the release tag or Wasm.");
  }

  async function checkPublishedAssets(names, directory) {
    if (!names.length) return;
    await mkdir(directory);
    await gh("download", tag, "--dir", directory, ...names.flatMap(name => ["--pattern", name]));
    for (const name of names) {
      if (!bundle.get(name).equals(await readFile(join(directory, name)))) {
        throw new Error(`Release asset ${name} differs from the signed bundle. Publish a new version or restore the original build.`);
      }
    }
  }

  const assets = JSON.parse(await gh("view", tag, "--json", "assets")).assets;
  const existing = new Set(assets.map(asset => asset.name));
  const scratch = await mkdtemp(join(tmpdir(), "core-publish-"));
  try {
    await checkPublishedAssets(assetNames.filter(name => existing.has(name)), join(scratch, "before"));
    for (const name of assetNames) {
      if (!existing.has(name)) await gh("upload", tag, join(dist, name));
    }
    await checkPublishedAssets(assetNames, join(scratch, "after"));
    return { signer, assets: Object.fromEntries(assetNames.map(name => [name, createHash("sha256").update(bundle.get(name)).digest("hex")])) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tag = process.env.RELEASE_TAG;
  const repo = process.env.GITHUB_REPOSITORY;
  const publicKeyB64 = process.env.CORE_RUNTIME_PUBLIC_KEY_B64;
  if (!repo) throw new Error("GITHUB_REPOSITORY is required.");
  if (!publicKeyB64) throw new Error("CORE_RUNTIME_PUBLIC_KEY_B64 is required.");
  const publicKey = createPublicKey({ key: Buffer.from(publicKeyB64, "base64"), format: "der", type: "spki" });
  function gh(...args) {
    return execFileSync("gh", ["release", ...args, "--repo", repo], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
  }
  const previous = process.env.RESTORED_SIGNED_BUNDLE === "true" && process.env.CORE_RUNTIME_PREVIOUS_PUBLIC_KEY_B64;
  const previousKey = previous ? createPublicKey({ key: Buffer.from(previous, "base64"), format: "der", type: "spki" }) : undefined;
  const { signer, assets } = await publishRuntime(tag, "dist", publicKey, gh, previousKey);
  await reportRelease({ kind: "Core Wasm 发布复核", key: signer, tag, assets });
}
