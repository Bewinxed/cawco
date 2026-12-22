import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  // A child ended by a signal exits as the shell reports one: 128 plus its number.
  if (result.signal) process.exit(128 + constants.signals[result.signal]);
  if (result.status !== 0) process.exit(result.status);
}

const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
  encoding: 'utf8',
});
if (dirty.trim()) throw new Error('Deploy requires a clean tracked working tree.');

run('git', ['fetch', 'origin', 'main:refs/remotes/origin/main']);
run('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main']);
// The installer this serves sets up a build only when that build takes its
// contract (packages/core/src/install.ts INSTALLER_CONTRACT) and refuses an
// older one, so served before a stable release takes it, it refuses every
// stable install. A tag's contract is its own source's; one from before the
// contract had a number is 1.
const REPO = 'https://github.com/Bewinxed/cawco';
const contractOf = (source) =>
  Number(/export const INSTALLER_CONTRACT = (\d+);/u.exec(source)?.[1] ?? 1);
const latest = await fetch(`${REPO}/releases/latest`, { redirect: 'manual' });
const tag = latest.headers.get('location')?.split('/releases/tag/')[1];
if (!tag) throw new Error(`${REPO}/releases/latest named no stable release (HTTP ${latest.status}).`);
run('git', ['fetch', '--no-tags', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
const stable = contractOf(
  execFileSync('git', ['show', `${tag}:packages/core/src/install.ts`], { encoding: 'utf8' }),
);
const installer = contractOf(readFileSync('../packages/core/src/install.ts', 'utf8'));
if (stable < installer) {
  console.error(
    `Nothing was deployed: this installer needs a stable release with installer contract ${installer}, and the newest stable, ${tag}, has ${stable}. Publish a stable release from this commit or later first.`,
  );
  process.exit(1);
}

const revision = execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], {
  encoding: 'utf8',
}).trim();

run('bun', ['run', 'build']);
writeFileSync('dist/version.txt', `${revision}\n`);

const logDirectory = mkdtempSync(join(tmpdir(), 'cawco-site-wrangler-'));
run('npx', ['wrangler@latest', 'deploy'], {
  env: {
    ...process.env,
    WRANGLER_LOG_PATH: `${logDirectory}/wrangler.log`,
    WRANGLER_SEND_METRICS: 'false',
  },
});
