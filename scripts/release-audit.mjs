import { createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function reportRelease({ kind, key, ...release }) {
  const keySha256 = sha256(key.export({ format: 'der', type: 'spki' }));
  const record = { kind, commit: process.env.GITHUB_SHA ?? null, keySha256, ...release };
  const json = JSON.stringify(record, null, 2);
  console.log(json);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `\n#### ${kind}\n\n\`\`\`json\n${json}\n\`\`\`\n`);
  }
}
