import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { publishRuntime } from "../scripts/publish-runtime.mjs";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

async function fixture(t) {
  const dist = await mkdtemp(join(tmpdir(), "core-release-test-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  const wasm = Buffer.from("release Wasm");
  const manifest = JSON.stringify({
    tagName: "v1.0.0",
    coreVersion: "1.0.0",
    wasm: { size: wasm.length, sha256: createHash("sha256").update(wasm).digest("hex") },
  });
  const published = new Map();
  const uploads = [];
  await writeFile(join(dist, "core.wasm"), wasm);
  await writeFile(join(dist, "runtime-manifest.json"), manifest);
  const signature = sign("RSA-SHA256", Buffer.from(manifest), privateKey).toString("base64");
  await writeFile(join(dist, "runtime-manifest.sig"), signature);
  return {
    dist,
    published,
    uploads,
    wasm,
    async run({ uploadError, alterDownload } = {}) {
      await publishRuntime("v1.0.0", dist, publicKey, async (command, tag, ...args) => {
        assert.equal(tag, "v1.0.0");
        if (command === "view") {
          return JSON.stringify({ assets: [...published.keys()].map(name => ({ name })) });
        }
        if (command === "upload") {
          const [path] = args;
          const name = basename(path);
          uploads.push(name);
          assert.ok(!published.has(name));
          if (name === uploadError) throw new Error("Upload interrupted");
          published.set(name, await readFile(path));
          return;
        }
        assert.equal(command, "download");
        const [dirFlag, directory, ...patterns] = args;
        assert.equal(dirFlag, "--dir");
        for (let i = 0; i < patterns.length; i += 2) {
          assert.equal(patterns[i], "--pattern");
          const name = patterns[i + 1];
          await writeFile(join(directory, name), name === alterDownload ? "changed" : published.get(name));
        }
      });
    },
  };
}

test("an interrupted publish resumes with the same staged bundle", async t => {
  const release = await fixture(t);
  await assert.rejects(release.run({ uploadError: "runtime-manifest.json" }), /interrupted/);
  assert.deepEqual([...release.published.keys()], ["core.wasm"]);
  release.uploads.length = 0;
  await release.run();
  assert.deepEqual(release.uploads, ["runtime-manifest.json", "runtime-manifest.sig"]);
  assert.deepEqual(release.published.get("core.wasm"), release.wasm);
  release.uploads.length = 0;
  await release.run();
  assert.deepEqual(release.uploads, []);
});

test("a conflicting partial release stops before uploading missing assets", async t => {
  const release = await fixture(t);
  release.published.set("core.wasm", Buffer.from("different Wasm"));
  await assert.rejects(release.run(), /core\.wasm differs/);
  assert.deepEqual(release.uploads, []);
});

test("downloaded assets must match the staged bundle after upload", async t => {
  const release = await fixture(t);
  await assert.rejects(release.run({ alterDownload: "runtime-manifest.sig" }), /runtime-manifest\.sig differs/);
  assert.equal(release.published.size, 3);
});

test("a bundle with a bad signature cannot change the release", async t => {
  const release = await fixture(t);
  await writeFile(join(release.dist, "runtime-manifest.sig"), "invalid");
  await assert.rejects(release.run(), /signature does not match/);
  assert.deepEqual(release.uploads, []);
});
