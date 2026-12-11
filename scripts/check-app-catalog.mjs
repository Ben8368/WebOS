import { execFileSync } from 'node:child_process';
import { assertAppCatalogUpdate, readAppPublicKey } from './build-app-distribution.mjs';

const catalogPath = 'registry/catalog.json';

function catalogAt(revision) {
  const path = execFileSync('git', ['ls-tree', '--name-only', revision, '--', catalogPath], { encoding: 'utf8' }).trim();
  return path ? execFileSync('git', ['show', `${revision}:${catalogPath}`]) : undefined;
}

// The first parent of the pull_request test merge is the checked main revision.
const previous = catalogAt(process.argv[2] ?? 'HEAD^1');
const next = catalogAt('HEAD');
if (previous === undefined ? next !== undefined : next === undefined || !previous.equals(next)) {
  const active = process.env.CORE_APP_PUBLIC_KEY_B64;
  if (!active) throw new Error('CORE_APP_PUBLIC_KEY_B64 is required to validate an app catalog change.');
  const previousKey = process.env.CORE_APP_PREVIOUS_PUBLIC_KEY_B64;
  assertAppCatalogUpdate(
    previous, next, readAppPublicKey('CORE_APP_PUBLIC_KEY_B64', active),
    previousKey ? readAppPublicKey('CORE_APP_PREVIOUS_PUBLIC_KEY_B64', previousKey) : undefined,
  );
}
