import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { reportRelease, sha256 as digest } from './release-audit.mjs';

const idPattern = /^[a-z][a-z0-9-]{0,39}$/;
const releaseVersion = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const maxLifetime = 30 * 24 * 60 * 60 * 1000;

function validRevocations(digests) {
  return Array.isArray(digests) && digests.length <= 256
    && new Set(digests).size === digests.length && digests.every(isDigest);
}

export function readAppPublicKey(name, encoded) {
  const key = createPublicKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'rsa' || key.export({ format: 'der', type: 'spki' }).toString('base64') !== encoded) {
    throw new Error(`${name} must contain a canonical RSA SPKI public key.`);
  }
  return key;
}

export function signAppDocument(document, key) {
  if (key.asymmetricKeyType !== 'rsa') throw new Error('An RSA app signing key is required.');
  const body = Buffer.from(JSON.stringify(document));
  return Buffer.from(`${JSON.stringify({
    keyId: 'core-app-v1',
    body: body.toString('base64'),
    signature: sign('RSA-SHA256', body, key).toString('base64'),
  })}\n`);
}

async function buildPackage(id, key, output, publishedApps) {
  const meta = JSON.parse(await readFile(new URL(`../apps/${id}/package.json`, import.meta.url), 'utf8'));
  if (!releaseVersion.test(meta.version) || !releaseVersion.test(meta.minimumHostVersion)
    || typeof meta.title !== 'string' || !meta.title.trim() || meta.title.length > 80
    || typeof meta.description !== 'string' || meta.description.length > 240) throw new Error(`Invalid metadata for ${id}.`);
  const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
  if (dependencyFields.some(name => Object.hasOwn(meta, name)
    && (!meta[name] || typeof meta[name] !== 'object' || Array.isArray(meta[name]) || Object.keys(meta[name]).length))) {
    throw new Error(`App ${id} must ship a self-contained entry under schema version 1.`);
  }
  const { runtime, hostApiVersion = runtime === 'workflow' ? 2 : 1,
    capabilities = runtime === 'workflow' ? ['location.check'] : ['sample.read'] } = meta;
  const workflow = id === 'location-check' && runtime === 'workflow' && hostApiVersion === 2;
  const javascript = id !== 'location-check' && runtime === 'javascript' && [1, 3].includes(hostApiVersion);
  const desktop = ['workspace-settings', 'fetcher'].includes(id) && runtime === 'desktop' && hostApiVersion === 4;
  const allowed = desktop ? [] : workflow ? ['location.check'] : hostApiVersion === 1 ? ['sample.read'] : ['host.capabilities', 'sample.records'];
  if ((!workflow && !javascript && !desktop) || !Array.isArray(capabilities) || new Set(capabilities).size !== capabilities.length
    || capabilities.some(capability => !allowed.includes(capability)) || workflow && capabilities.length !== 1) {
    throw new Error(`Invalid runtime or capabilities for ${id}.`);
  }
  const file = workflow ? 'location-check.json' : desktop ? 'desktop.json' : 'app.js';
  const entry = await readFile(new URL(`../apps/${id}/${file}`, import.meta.url));
  if (desktop && JSON.parse(entry).app !== id) throw new Error(`Invalid desktop entry for ${id}.`);
  const source = hostApiVersion === 3
    ? Buffer.concat([await readFile(new URL('../sdk/sandbox.js', import.meta.url)), Buffer.from('\n'), entry])
    : entry;
  if (!source.length || source.length > 64 * 1024) throw new Error(`Invalid entry size for ${id}.`);
  const manifest = signAppDocument({
    type: 'app-package', schemaVersion: 1, id, version: meta.version,
    minimumHostVersion: meta.minimumHostVersion, hostApiVersion, runtime,
    capabilities, entry: { file, size: source.length, sha256: digest(source) },
  }, key);
  const manifestSha256 = digest(manifest);
  const previous = publishedApps.find(app => app.id === id && app.version === meta.version);
  if (previous && previous.manifestSha256 !== manifestSha256) {
    throw new Error(`Published app ${id} v${meta.version} cannot change bytes. Increase its version.`);
  }
  const tag = `app-${id}-v${meta.version}`;
  const assets = join(output, tag);
  await mkdir(assets, { recursive: true });
  await Promise.all([
    writeFile(join(assets, file), source),
    writeFile(join(assets, 'app-manifest.json'), manifest),
  ]);
  return { tag, entry: { id, version: meta.version, title: meta.title, description: meta.description, manifestSha256 } };
}

async function buildDistribution({
  key, sequence, now = Date.now(), revokedManifestDigests = [], previousCatalogSha256 = null, output,
}, selected, publishedApps = []) {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('A positive catalog sequence is required.');
  if (!validRevocations(revokedManifestDigests)) throw new Error('Invalid revoked manifest digests.');
  if (previousCatalogSha256 !== null && !isDigest(previousCatalogSha256)) throw new Error('Invalid previous app catalog digest.');
  const bundles = await Promise.all(selected.map(pkg => buildPackage(pkg, key, output, publishedApps)));
  const apps = bundles.map(bundle => bundle.entry).filter(entry => !revokedManifestDigests.includes(entry.manifestSha256));
  const catalog = signAppDocument({
    type: 'app-catalog', schemaVersion: 1, sequence,
    issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + maxLifetime).toISOString(),
    previousCatalogSha256, apps, revokedManifestDigests,
  }, key);
  await writeFile(join(output, 'catalog.json'), catalog);
  return bundles;
}

export async function buildAppDistribution(options, publishedApps) {
  const directories = await readdir(new URL('../apps/', import.meta.url), { withFileTypes: true });
  const packages = directories.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  if (packages.length > 16 || packages.some(id => !idPattern.test(id))) throw new Error('Invalid app directory list.');
  return buildDistribution(options, packages, publishedApps);
}

export async function buildSampleDistribution(options) {
  const [{ tag, entry }] = await buildDistribution(options, ['sandbox-sample']);
  return { tag, manifestSha256: entry.manifestSha256 };
}

function readCatalog(text, publicKeys) {
  if (text === undefined) return { sequence: 0, apps: [], revokedManifestDigests: [] };
  const envelope = JSON.parse(text);
  const body = Buffer.from(envelope.body, 'base64');
  const signature = Buffer.from(envelope.signature, 'base64');
  if (envelope.keyId !== 'core-app-v1'
    || !publicKeys.some(key => verify('RSA-SHA256', body, key, signature))) {
    throw new Error('The app catalog signature does not match a trusted app key.');
  }
  const prior = JSON.parse(body);
  if (prior.type !== 'app-catalog' || prior.schemaVersion !== 1 || !Number.isSafeInteger(prior.sequence) || prior.sequence < 1
    || !Array.isArray(prior.apps) || !validRevocations(prior.revokedManifestDigests)) {
    throw new Error('The app catalog has an invalid schema.');
  }
  return prior;
}

export function assertAppCatalogUpdate(previous, next, activeKey, previousKey) {
  if (next === undefined) throw new Error('The published app catalog cannot be removed.');
  const prior = readCatalog(previous, previousKey ? [activeKey, previousKey] : [activeKey]);
  const candidate = readCatalog(next, [activeKey]);
  if (!(candidate.sequence > prior.sequence)) throw new Error('The new catalog sequence must exceed the published sequence.');
  if (prior.revokedManifestDigests.some(digest => !candidate.revokedManifestDigests.includes(digest))) {
    throw new Error('The new app catalog must retain all published revocations. Sign it again.');
  }
  if (candidate.apps.some(app => !isDigest(app?.manifestSha256) || candidate.revokedManifestDigests.includes(app.manifestSha256))) {
    throw new Error('The new app catalog contains an invalid or revoked manifest.');
  }
  if (candidate.previousCatalogSha256 !== (previous === undefined ? null : digest(previous))) {
    throw new Error('The published app catalog changed after signing. Sign it again from current main.');
  }
}

export async function buildNextAppDistribution(options, published, previousPublicKey) {
  const active = createPublicKey(options.key);
  const prior = readCatalog(published, previousPublicKey ? [active, previousPublicKey] : [active]);
  if (!(options.sequence > prior.sequence)) throw new Error('The new catalog sequence must exceed the published sequence.');
  const requested = options.revokedManifestDigests ?? [];
  if (!Array.isArray(requested)) throw new Error('A JSON list of revoked manifest digests is required.');
  return buildAppDistribution({
    ...options, previousCatalogSha256: published === undefined ? null : digest(published),
    revokedManifestDigests: [...new Set([...prior.revokedManifestDigests, ...requested])],
  }, prior.apps);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const encodedKey = process.env.CORE_APP_SIGNING_PRIVATE_KEY_B64;
  if (!encodedKey) throw new Error('CORE_APP_SIGNING_PRIVATE_KEY_B64 is required.');
  const key = createPrivateKey(Buffer.from(encodedKey, 'base64'));
  const encodedPrevious = process.env.CORE_APP_PREVIOUS_PUBLIC_KEY_B64;
  const previous = encodedPrevious ? readAppPublicKey('CORE_APP_PREVIOUS_PUBLIC_KEY_B64', encodedPrevious) : undefined;
  const published = await readFile(new URL('../registry/catalog.json', import.meta.url)).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const sequence = Number(process.env.APP_CATALOG_SEQUENCE);
  const bundles = await buildNextAppDistribution({
    key, sequence,
    revokedManifestDigests: JSON.parse(process.env.APP_CATALOG_REVOKED_DIGESTS || '[]'), output: 'dist/apps',
  }, published, previous);
  await reportRelease({
    kind: '签名应用目录', key: createPublicKey(key), sequence,
    catalogSha256: digest(await readFile('dist/apps/catalog.json')),
    packages: bundles.map(({ tag, entry }) => ({ tag, manifestSha256: entry.manifestSha256 })),
  });
}
