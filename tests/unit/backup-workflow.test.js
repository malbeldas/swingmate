// Guards on the daily backup workflow (infrastructure.md §7, decision-log.md Q-06). The repo is
// public, so a plain dump in an artifact would hand personal data to anyone (BR-TRU-003, SEC-26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wf = readFileSync(new URL('../../.github/workflows/backup-db.yml', import.meta.url), 'utf8');
const steps = wf.split(/\n(?=      - )/);
const stepWith = (text) => steps.findIndex((s) => s.includes(text));

test('Q-06 the backup runs every day and by hand, only from main, never on push or pull requests', () => {
  assert.match(wf, /^\s+schedule:\n\s+- cron: '0 18 \* \* \*'/m);
  assert.match(wf, /^\s+workflow_dispatch:/m);
  assert.doesNotMatch(wf, /^\s+(push|pull_request|pull_request_target|workflow_run):/m);
  assert.match(wf, /if: github\.ref != 'refs\/heads\/main'/);
  assert.match(wf, /^permissions:\n\s+contents: read\n\n/m, 'read-only token, nothing else');
});

test('SEC-26 BR-TRU-003 only the encrypted file is uploaded, and the plain dump is wiped first', () => {
  const dump = stepWith('supabase db dump');
  const encrypt = stepWith('gpg --batch --yes --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512');
  const upload = stepWith('actions/upload-artifact');
  assert.ok(dump > 0 && dump < encrypt && encrypt < upload, 'dump, then encrypt, then upload');
  assert.equal((wf.match(/actions\/upload-artifact/g) ?? []).length, 1, 'one upload only');
  assert.match(steps[encrypt], /shred -u roles\.sql schema\.sql data\.sql/);
  assert.match(steps[upload], /path: \$\{\{ runner\.temp \}\}\/\$\{\{ env\.NAME \}\}\.tar\.gz\.gpg\n/);
  assert.match(steps[upload], /retention-days: 7\n/);
  // The passphrase goes by file descriptor, never on the command line or in the log.
  assert.doesNotMatch(wf, /--passphrase[ =]/);
  assert.doesNotMatch(wf, /echo[^\n]*\$BACKUP_PASSPHRASE/);
  assert.doesNotMatch(wf, /\b(cat|head|tail|less|more|sed|awk)\b[^\n]*\.sql/, 'the dump is never printed');
  for (const line of wf.split('\n').filter((l) => /\bgrep\b[^\n]*\.sql/.test(l))) {
    assert.match(line, /grep -E?q /, `grep on the dump stays quiet: ${line.trim()}`);
  }
});

test('SEC-26 secrets reach only the steps that use them, not third-party actions', () => {
  for (const s of steps.filter((s) => /^\s+- uses:/.test(s))) {
    assert.doesNotMatch(s, /secrets\./, s.split('\n')[0]);
  }
  assert.doesNotMatch(wf.split('steps:')[0], /secrets\./, 'no job-level env with secrets');
});
