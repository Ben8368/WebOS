import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { assertAppCatalogUpdate, buildAppDistribution, buildNextAppDistribution, buildSampleDistribution, signAppDocument } from '../scripts/build-app-distribution.mjs';

const readBody = bytes => JSON.parse(Buffer.from(JSON.parse(bytes).body, 'base64'));

test('signed catalog binds the versioned app assets and omits a revoked version', async t => {
  const root = await mkdtemp(join(tmpdir(), 'core-app-signing-'));
  t.after(async () => {
    assert.equal(dirname(root), resolve(tmpdir()));
    await rm(root, { recursive: true, force: true });
  });
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  function document(bytes) {
    const envelope = JSON.parse(bytes);
    const body = Buffer.from(envelope.body, 'base64');
    assert.equal(envelope.keyId, 'core-app-v1');
    assert.ok(verify('RSA-SHA256', body, publicKey, Buffer.from(envelope.signature, 'base64')));
    return JSON.parse(body);
  }
  const options = { key: privateKey, sequence: 1, now: Date.parse('2026-01-01T00:00:00.000Z'), output: root };
  const { tag, manifestSha256 } = await buildSampleDistribution(options);
  const catalogFile = join(root, 'catalog.json');
  const packageFile = join(root, tag, 'app-manifest.json');
  const [index, manifest, source] = await Promise.all([readFile(catalogFile), readFile(packageFile), readFile(join(root, tag, 'app.js'))]);
  const catalog = document(index);
  const pkg = document(manifest);
  assert.equal(catalog.type, 'app-catalog');
  assert.equal(catalog.sequence, 1);
  assert.equal(catalog.apps[0].manifestSha256, hash(manifest));
  assert.equal(pkg.version, catalog.apps[0].version);
  assert.equal(pkg.type, 'app-package');
  assert.equal(pkg.runtime, 'javascript');
  assert.equal(pkg.hostApiVersion, 1);
  assert.deepEqual(pkg.capabilities, ['sample.read']);
  assert.deepEqual(pkg.entry, { file: 'app.js', size: source.length, sha256: hash(source) });

  await buildSampleDistribution({ ...options, sequence: 2, revokedManifestDigests: [manifestSha256] });
  assert.deepEqual(await readFile(packageFile), manifest);
  const revoked = document(await readFile(catalogFile));
  assert.equal(revoked.sequence, 2);
  assert.deepEqual(revoked.apps, []);
  assert.deepEqual(revoked.revokedManifestDigests, [manifestSha256]);
  await assert.rejects(buildSampleDistribution({ ...options, sequence: 0 }), /sequence/);

  const bundles = await buildAppDistribution({ ...options, sequence: 3, revokedManifestDigests: [manifestSha256] });
  assert.deepEqual(bundles.map(bundle => bundle.entry.id), ['fetcher', 'host-capabilities', 'location-check', 'sandbox-sample', 'workspace-settings']);
  const [download, capabilities, location, , files] = bundles;
  assert.deepEqual(document(await readFile(catalogFile)).apps, [download.entry, capabilities.entry, location.entry, files.entry]);
  const sdkSource = await readFile(join(root, capabilities.tag, 'app.js'));
  const sdkPackage = document(await readFile(join(root, capabilities.tag, 'app-manifest.json')));
  assert.equal(sdkPackage.hostApiVersion, 3);
  assert.deepEqual(sdkPackage.capabilities, ['host.capabilities', 'sample.records']);
  assert.equal(sdkPackage.entry.sha256, hash(sdkSource));
  assert.match(sdkSource.toString(), /function runAutoOaiApp/);
  const locationPath = join(root, location.tag);
  const locationManifest = await readFile(join(locationPath, 'app-manifest.json'));
  const locationSource = await readFile(join(locationPath, 'location-check.json'));
  assert.equal(location.entry.manifestSha256, hash(locationManifest));
  const signedLocation = document(locationManifest);
  assert.equal(signedLocation.id, 'location-check');
  assert.equal(signedLocation.hostApiVersion, 2);
  assert.equal(signedLocation.runtime, 'workflow');
  assert.deepEqual(signedLocation.capabilities, ['location.check']);
  assert.deepEqual(signedLocation.entry, { file: 'location-check.json', size: locationSource.length, sha256: hash(locationSource) });
  assert.equal(JSON.parse(locationSource).workflow.recover, 'collect-reply');
});

test('app key rotation verifies the prior catalog, carries revocations forward and requires new package versions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'core-app-rotation-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const old = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const next = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const unrelated = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const firstRevocation = '1'.repeat(64);
  const secondRevocation = '2'.repeat(64);
  const original = join(root, 'original');
  await buildAppDistribution({ key: old.privateKey, sequence: 4, output: original, revokedManifestDigests: [firstRevocation] });
  const published = await readFile(join(original, 'catalog.json'));
  const options = { key: next.privateKey, sequence: 5, output: join(root, 'reused') };

  await assert.rejects(buildNextAppDistribution(options, published), /signature/);
  await assert.rejects(buildNextAppDistribution(options, published, unrelated.publicKey), /signature/);
  await assert.rejects(buildNextAppDistribution(options, published, old.publicKey), /Increase its version/);

  const prior = JSON.parse(Buffer.from(JSON.parse(published).body, 'base64'));
  const olderVersion = signAppDocument({ ...prior, apps: prior.apps.map(app => ({ ...app, version: '0.0.1' })) }, old.privateKey);
  await assert.rejects(buildNextAppDistribution({ ...options, sequence: 4 }, olderVersion, old.publicKey), /exceed the published sequence/);
  const output = join(root, 'rotated');
  await buildNextAppDistribution({ ...options, output, revokedManifestDigests: [secondRevocation] }, olderVersion, old.publicKey);
  const signed = JSON.parse(await readFile(join(output, 'catalog.json')));
  const body = Buffer.from(signed.body, 'base64');
  const signature = Buffer.from(signed.signature, 'base64');
  assert.ok(verify('RSA-SHA256', body, next.publicKey, signature));
  assert.equal(verify('RSA-SHA256', body, old.publicKey, signature), false);
  const catalog = JSON.parse(body);
  assert.equal(catalog.sequence, 5);
  assert.deepEqual(catalog.revokedManifestDigests, [firstRevocation, secondRevocation]);
  assert.equal(catalog.apps.length, prior.apps.length);
  const rotated = await readFile(join(output, 'catalog.json'));
  assertAppCatalogUpdate(olderVersion, rotated, next.publicKey, old.publicKey);
  assert.throws(() => assertAppCatalogUpdate(olderVersion, rotated, next.publicKey), /signature/);
  const signedByOld = signAppDocument(catalog, old.privateKey);
  assert.throws(() => assertAppCatalogUpdate(olderVersion, signedByOld, next.publicKey, old.publicKey), /signature/);
  await buildNextAppDistribution({ ...options, sequence: 6, output }, rotated);
});

test('app catalog publication rejects stale signed catalogs and preserves all published revocations', async t => {
  const output = await mkdtemp(join(tmpdir(), 'core-app-publish-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const catalogFile = join(output, 'catalog.json');
  async function build(sequence, published, revokedManifestDigests) {
    await buildNextAppDistribution({ key: privateKey, sequence, output, revokedManifestDigests }, published);
    return readFile(catalogFile);
  }

  const first = await build(1, undefined);
  assertAppCatalogUpdate(undefined, first, publicKey);
  const firstDocument = readBody(first);
  assert.equal(firstDocument.previousCatalogSha256, null);
  delete firstDocument.previousCatalogSha256;
  const legacy = signAppDocument(firstDocument, privateKey);
  const revoked = firstDocument.apps[0].manifestSha256;
  const emergency = await build(2, legacy, [revoked]);
  assertAppCatalogUpdate(legacy, emergency, publicKey);

  const stale = await build(3, legacy);
  assertAppCatalogUpdate(legacy, stale, publicKey);
  assert.throws(() => assertAppCatalogUpdate(emergency, stale, publicKey), /retain all published revocations/);
  const staleWithRevocations = await build(3, legacy, [revoked]);
  assert.throws(() => assertAppCatalogUpdate(emergency, staleWithRevocations, publicKey), /changed after signing/);
  assert.throws(() => assertAppCatalogUpdate(emergency, undefined, publicKey), /cannot be removed/);
  assert.throws(() => assertAppCatalogUpdate(emergency, emergency, publicKey), /exceed the published sequence/);

  const fresh = await build(3, emergency);
  assert.deepEqual(readBody(fresh).revokedManifestDigests, [revoked]);
  assertAppCatalogUpdate(emergency, fresh, publicKey);
});
