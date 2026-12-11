import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { buildDriverDistribution } from '../scripts/build-driver-distribution.mjs';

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
