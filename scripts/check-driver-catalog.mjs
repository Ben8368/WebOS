import { execFileSync } from 'node:child_process';
import { createPublicKey } from 'node:crypto';
import { assertDriverCatalogUpdate } from './build-driver-distribution.mjs';

const catalogPath = 'registry/drivers.json';

function catalogAt(revision) {
  const path = execFileSync('git', ['ls-tree', '--name-only', revision, '--', catalogPath], { encoding: 'utf8' }).trim();
  return path ? execFileSync('git', ['show', `${revision}:${catalogPath}`]) : undefined;
}

// The pull_request checkout is the test merge commit. Its first parent is the
// base revision used by GitHub's strict required status check.
const previous = catalogAt(process.argv[2] ?? 'HEAD^1');
const next = catalogAt('HEAD');
if (previous === undefined ? next !== undefined : next === undefined || !previous.equals(next)) {
  const encoded = process.env.CORE_DRIVER_PUBLIC_KEY_B64;
  if (!encoded) throw new Error('CORE_DRIVER_PUBLIC_KEY_B64 is required to validate a driver catalog change.');
  const key = createPublicKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'rsa' || key.export({ format: 'der', type: 'spki' }).toString('base64') !== encoded) {
    throw new Error('CORE_DRIVER_PUBLIC_KEY_B64 must contain a canonical RSA SPKI public key.');
  }
  assertDriverCatalogUpdate(previous, next, key);
}
