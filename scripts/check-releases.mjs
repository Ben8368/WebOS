import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const day = 24 * 60 * 60 * 1000;
const hongKongTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Hong_Kong",
  dateStyle: "short",
  timeStyle: "medium",
  hourCycle: "h23",
});
const config = JSON.parse(readFileSync(new URL("../runtime-config.json", import.meta.url), "utf8"));

function getRelease(repository, path) {
  const json = execFileSync("gh", ["api", `repos/Ben8368/${repository}/releases/${path}`], { encoding: "utf8" });
  const release = JSON.parse(json);
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) {
    throw new Error(`Expected a stable release for ${repository}.`);
  }
  return release;
}

function requireAssets(release, names) {
  const assets = new Set(release.assets.filter(asset => asset.state === "uploaded" && asset.size > 0).map(asset => asset.name));
  for (const name of names) {
    if (!assets.has(name)) throw new Error(`${release.tag_name} is missing ${name}.`);
  }
}

if (!/^\d+\.\d+\.\d+$/.test(config.latestCoreVersion)) throw new Error("Invalid latestCoreVersion.");
const runtime = getRelease("WebOS", `tags/v${config.latestCoreVersion}`);
requireAssets(runtime, ["core.wasm", "runtime-manifest.json", "runtime-manifest.sig"]);

const extension = getRelease("WebKernel", "latest");
const version = extension.tag_name.slice(1);
const artifactName = version === "0.1.0" ? "AutoOAI" : "WebVPS";
requireAssets(extension, [`${artifactName}-${extension.tag_name}.zip`]);
const releasedAt = new Date(extension.published_at).toISOString();
const expiresAt = Date.parse(releasedAt) + 30 * day;
const remaining = expiresAt - Date.now();
const summary = `已核对 Core ${runtime.tag_name} 发布资产。MV3 ${extension.tag_name} 授权到期时间为 ${hongKongTime.format(expiresAt)} 香港时间 (UTC+8)。`;
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
if (config.releaseWindows[version] !== releasedAt) {
  throw new Error(`Register releaseWindows["${version}"] as "${releasedAt}" using the first published timestamp.`);
}
if (remaining <= 0) throw new Error("The latest stable MV3 release lease has expired.");
if (remaining <= 7 * day) console.log("::warning::The latest stable MV3 release lease expires within 7 days.");
