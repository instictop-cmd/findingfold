// Only restore trusted Findingfold snapshots, never arbitrary SQLite files.
// Use "-" with a non-interactive pipe to move snapshots across Docker's boundary.
import { createReadStream, createWriteStream, chmodSync, linkSync, lstatSync,
  mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';

const args = process.argv.slice(2);
const restore = args[0] === '--restore';
if (restore) args.shift();
const file = args[0];
// Legacy database filename and work-directory prefix are retained for existing installs.
const database = process.env.DB_PATH || join(import.meta.dirname, '..', 'data', 'open-margin.sqlite');

function hasSidecar(path) {
  return ['-wal', '-shm', '-journal'].some(suffix =>
    lstatSync(path + suffix, { throwIfNoEntry: false }));
}

function validateAndRevoke(path) {
  const db = new DatabaseSync(path);
  try {
    // Operate on a private copy only. Return a standalone database with no WAL.
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;');
    if (db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode !== 'delete') {
      throw new Error('Could not make a standalone SQLite file.');
    }
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all().map(row => row.name));
    for (const name of ['users', 'sessions', 'invitations', 'projects', 'project_members',
      'documents', 'document_revisions', 'evidence', 'threads', 'comments', 'tasks', 'snapshots']) {
      if (!tables.has(name)) throw new Error('Missing expected Findingfold tables.');
    }
    if (!db.prepare("SELECT 1 FROM users WHERE role='admin' LIMIT 1").get()) {
      throw new Error('Refusing an uninitialized workspace: no administrator.');
    }
    // Restoring an older copy must not resurrect sessions or pending invitations.
    db.exec('BEGIN IMMEDIATE; DELETE FROM sessions; DELETE FROM invitations; COMMIT;');
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('SQLite integrity or foreign-key check failed.');
    }
  } finally {
    db.close();
  }
  if (hasSidecar(path)) throw new Error('Snapshot still has SQLite sidecars.');
}

async function main() {
  if (args.length !== 1 || !file || (file.startsWith('-') && file !== '-')) {
    throw new Error('Usage: node scripts/backup.mjs [--restore] FILE.sqlite|-');
  }
  if (database === ':memory:') throw new Error('DB_PATH must point to a database on disk.');
  if (file === '-' && (restore ? process.stdin : process.stdout).isTTY) {
    throw new Error('Use a file or redirect the binary stream; do not use a terminal.');
  }
  const dest = restore ? resolve(database) : file === '-' ? null : resolve(file);
  const dir = dirname(dest ?? resolve(database));
  if (dest && (lstatSync(dest, { throwIfNoEntry: false }) || hasSidecar(dest))) {
    throw new Error('Destination or SQLite sidecar already exists. Choose a fresh path.');
  }
  if (restore && file !== '-' && hasSidecar(file)) {
    throw new Error('Restore only a standalone snapshot, not a live database.');
  }
  process.umask(0o077);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const work = mkdtempSync(join(dir, '.margin-backup-'));
  const tmp = join(work, 'snapshot.sqlite');
  try {
    if (restore) {
      await pipeline(file === '-' ? process.stdin : createReadStream(file),
        createWriteStream(tmp, { flags: 'wx', mode: 0o600 }));
    } else {
      const live = new DatabaseSync(resolve(database), { readOnly: true });
      try {
        live.exec('PRAGMA busy_timeout=5000;');
        await backup(live, tmp);
      } finally {
        live.close();
      }
    }
    chmodSync(tmp, 0o600);
    validateAndRevoke(tmp);
    if (dest) {
      // Publish atomically on the same filesystem. Unlike rename, never replace.
      linkSync(tmp, dest);
      console.error(restore ? 'Restored and verified.' : 'Snapshot verified and saved.');
    } else {
      await pipeline(createReadStream(tmp), process.stdout);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(restore ? 'Restore failed:' : 'Backup failed:', error.message);
  process.exitCode = 1;
});
