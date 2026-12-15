// Recovery requires direct filesystem access. Stop the app and verify the
// account holder before running this command against the intended database.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { DatabaseSync } from 'node:sqlite';
import { Writable } from 'node:stream';
import { resetPassword } from '../auth.mjs';

async function readSecret() {
  if (!process.stdin.isTTY) {
    const parts = [];
    let bytes = 0;
    for await (const part of process.stdin) {
      bytes += part.length;
      if (bytes > 514) throw new Error('Supply one password line, at most 128 characters.');
      parts.push(part);
    }
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(parts));
    return text.replace(/\r?\n$/, '');
  }
  // Read a terminal line with editing enabled but no echo or history.
  const silent = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 });
  const controller = new AbortController();
  input.on('SIGINT', () => controller.abort());
  input.on('close', () => controller.abort());
  const ask = label => {
    process.stderr.write(label);
    return input.question('', { signal: controller.signal });
  };
  try {
    const first = await ask('New password (hidden): ');
    const second = await ask('\nRepeat password (hidden): ');
    if (second !== first) throw new Error('Passwords do not match.');
    return first;
  } finally {
    input.close();
    process.stderr.write('\n');
  }
}

async function main() {
  const [email, ...extra] = process.argv.slice(2);
  if (!email || extra.length || !email.includes('@')) {
    throw new Error('Usage: node scripts/reset-password.mjs researcher@example.org (password via stdin only)');
  }
  process.umask(0o077);
  // Legacy database filename retained so existing local installs can be recovered in place.
  const path = process.env.DB_PATH || join(import.meta.dirname, '..', 'data', 'open-margin.sqlite');
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('No existing workspace database found. Check DB_PATH.');
  }
  const password = await readSecret();
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    await resetPassword(db, email, password);
  } finally {
    db.close();
  }
  console.log('Password reset. All sessions for this account were revoked.');
}

main().catch(error => {
  console.error(error.name === 'AbortError' ? 'Reset cancelled.' : error.message);
  process.exitCode = 1;
});
