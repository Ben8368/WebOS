import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const keyId = 'core-driver-v1';
const id = 'xhs-search';
const digestPattern = /^[a-f0-9]{64}$/;
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const lifetime = 30 * 24 * 60 * 60 * 1000;

function envelope(document, key) {
  const body = Buffer.from(JSON.stringify(document));
  return Buffer.from(`${JSON.stringify({
    keyId, body: body.toString('base64'), signature: sign('RSA-SHA256', body, key).toString('base64'),
  })}\n`);
}

export async function buildDriverDistribution({ key, sequence, output, now = Date.now(), revokedDigests = [] }) {
  if (key.asymmetricKeyType !== 'rsa' || !Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error('An RSA driver key and positive catalog sequence are required.');
  }
  if (!Array.isArray(revokedDigests) || revokedDigests.length > 256 || new Set(revokedDigests).size !== revokedDigests.length
    || revokedDigests.some(value => typeof value !== 'string' || !digestPattern.test(value))) {
    throw new Error('Invalid revoked driver digests.');
  }
  const definition = JSON.parse(await readFile(new URL('../drivers/xhs-search/driver.json', import.meta.url), 'utf8'));
  const { version, selectors } = definition;
  const validSelector = value => typeof value === 'string' && value.length <= 500 && Boolean(value.trim());
  if (definition.type !== 'site-driver' || definition.schemaVersion !== 1 || definition.id !== id
    || typeof version !== 'string' || !versionPattern.test(version) || definition.origin !== 'https://www.xiaohongshu.com'
    || definition.operation !== 'read-search-covers' || !validSelector(selectors?.card) || !validSelector(selectors?.cover)) {
    throw new Error('Invalid read-only search driver.');
  }
  const asset = envelope({ type: 'site-driver', schemaVersion: 1, id, version,
    origin: definition.origin, operation: definition.operation, selectors: { card: selectors.card, cover: selectors.cover } }, key);
  const sha256 = createHash('sha256').update(asset).digest('hex');
  const driver = { id, version, sha256 };
  const catalog = envelope({
    type: 'driver-catalog', schemaVersion: 1, sequence,
    issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + lifetime).toISOString(),
    driver: revokedDigests.includes(sha256) ? null : driver, revokedDigests,
  }, key);
  const tag = `driver-${id}-v${version}`;
  const directory = join(output, tag);
  await mkdir(directory, { recursive: true });
  await Promise.all([writeFile(join(directory, 'driver.json'), asset), writeFile(join(output, 'drivers.json'), catalog)]);
  return { tag, driver };
}

async function previousCatalog(key) {
  const text = await readFile(new URL('../registry/drivers.json', import.meta.url), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (text === undefined) return { sequence: 0, revokedDigests: [] };
  const envelope = JSON.parse(text);
  const body = Buffer.from(envelope.body, 'base64');
  if (envelope.keyId !== keyId || !verify('RSA-SHA256', body, createPublicKey(key), Buffer.from(envelope.signature, 'base64'))) {
    throw new Error('The current driver catalog signature does not match the driver key.');
  }
  const prior = JSON.parse(body);
  if (prior.type !== 'driver-catalog' || prior.schemaVersion !== 1 || !Number.isSafeInteger(prior.sequence)
    || !Array.isArray(prior.revokedDigests)) throw new Error('Invalid current driver catalog.');
  return prior;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const encodedKey = process.env.CORE_DRIVER_SIGNING_PRIVATE_KEY_B64;
  if (!encodedKey) throw new Error('CORE_DRIVER_SIGNING_PRIVATE_KEY_B64 is required.');
  const key = createPrivateKey(Buffer.from(encodedKey, 'base64'));
  const sequence = Number(process.env.DRIVER_CATALOG_SEQUENCE);
  const prior = await previousCatalog(key);
  if (!(sequence > prior.sequence)) throw new Error('The new catalog sequence must exceed the published sequence.');
  const requested = JSON.parse(process.env.DRIVER_CATALOG_REVOKED_DIGESTS || '[]');
  if (!Array.isArray(requested)) throw new Error('A JSON list of revoked driver digests is required.');
  const { tag, driver } = await buildDriverDistribution({
    key, sequence, revokedDigests: [...new Set([...prior.revokedDigests, ...requested])], output: 'dist/drivers',
  });
  console.log(`Prepared ${tag} (${driver.sha256})`);
}
