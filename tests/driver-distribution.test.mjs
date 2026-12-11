import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { assertDriverCatalogUpdate, buildDriverDistribution, buildNextDriverDistribution } from '../scripts/build-driver-distribution.mjs';

test('driver publishing binds immutable signed assets and preserves revocations', async t => {
  const root = await mkdtemp(join(tmpdir(), 'core-driver-signing-'));
  t.after(async () => {
    assert.equal(dirname(root), resolve(tmpdir()));
    await rm(root, { recursive: true, force: true });
  });
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  function document(bytes) {
    const envelope = JSON.parse(bytes);
    const body = Buffer.from(envelope.body, 'base64');
    assert.equal(envelope.keyId, 'core-driver-v1');
    assert.ok(verify('RSA-SHA256', body, publicKey, Buffer.from(envelope.signature, 'base64')));
    return JSON.parse(body);
  }
  const options = { key: privateKey, sequence: 1, output: root };
  const { tag, driver } = await buildDriverDistribution(options);
  const index = join(root, 'drivers.json');
  const file = join(root, tag, 'driver.json');
  const bytes = await readFile(file);
  assert.deepEqual(document(await readFile(index)).driver, driver);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), driver.sha256);
  assert.equal(document(bytes).operation, 'read-search-covers');
  await buildDriverDistribution({ ...options, sequence: 2, revokedDigests: [driver.sha256] });
  assert.deepEqual(await readFile(file), bytes);
  const revoked = document(await readFile(index));
  assert.equal(revoked.driver, null);
  assert.deepEqual(revoked.revokedDigests, [driver.sha256]);
  await assert.rejects(buildDriverDistribution({ ...options, sequence: 0 }), /sequence/);
});

test('a later signed driver index cannot supersede a newer publication if it was signed against an old base', async t => {
  const root = await mkdtemp(join(tmpdir(), 'core-driver-publication-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { privateKey: key, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  async function signed(sequence, base, revokedDigests = []) {
    const output = join(root, 'candidate');
    const { driver } = await buildNextDriverDistribution({ key, sequence, revokedDigests, output }, base);
    return { bytes: await readFile(join(output, 'drivers.json')), sha256: driver.sha256 };
  }
  const first = await signed(1);
  const revoked = await signed(2, first.bytes, [first.sha256]);
  const stale = await signed(3, first.bytes);
  const wrongBase = await signed(4, first.bytes, [first.sha256]);
  const updated = await signed(3, revoked.bytes);

  assert.doesNotThrow(() => assertDriverCatalogUpdate(undefined, first.bytes, publicKey));
  assert.doesNotThrow(() => assertDriverCatalogUpdate(first.bytes, revoked.bytes, publicKey));
  assert.throws(() => assertDriverCatalogUpdate(revoked.bytes, stale.bytes, publicKey), /retain all published revocations/);
  assert.throws(() => assertDriverCatalogUpdate(revoked.bytes, wrongBase.bytes, publicKey), /changed after signing/);
  assert.throws(() => assertDriverCatalogUpdate(revoked.bytes, revoked.bytes, publicKey), /exceed the published sequence/);
  assert.throws(() => assertDriverCatalogUpdate(revoked.bytes, undefined, publicKey), /cannot be removed/);
  const tampered = JSON.parse(updated.bytes);
  tampered.body = JSON.parse(stale.bytes).body;
  assert.throws(() => assertDriverCatalogUpdate(revoked.bytes, JSON.stringify(tampered), publicKey), /signature/);
  assert.doesNotThrow(() => assertDriverCatalogUpdate(revoked.bytes, updated.bytes, publicKey));
  const { driver, revokedDigests } = JSON.parse(Buffer.from(JSON.parse(updated.bytes).body, 'base64'));
  assert.deepEqual(revokedDigests, [first.sha256]);
  assert.equal(driver, null);
});
