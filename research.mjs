// Project membership, not the installation-level account role, controls access.
// Every mutation checks membership inside a transaction after reading the body.
import { createHash, randomUUID } from 'node:crypto';

const stages = ['question', 'researching', 'writing', 'review', 'published'];
const KiB = 1024;
const MiB = 1024 * KiB;
const maxFileBytes = 5 * MiB;
const fileTypes = {
  pdf: 'application/pdf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel', zip: 'application/zip',
};
const roomCaps = {
  members: 100, documents: 64, activeNotebook: MiB, revisions: 2048, notebookHistory: 8 * MiB,
  sources: 160, evidenceText: 768 * KiB, fileBytes: 25 * MiB, threads: 96, comments: 384, discussionText: 2 * MiB,
  tasks: 250, releases: 40, releaseArchive: 8 * MiB,
};
const now = () => new Date().toISOString();
const created = data => ({ data, status: 201 });
const ok = data => ({ data, status: 200 });

export function initResearch(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      question TEXT NOT NULL,
      description TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'question'
        CHECK (stage IN ('question','researching','writing','review','published')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS project_members (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
      PRIMARY KEY (project_id, user_id)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_project_owner
      ON project_members(project_id) WHERE role = 'owner';
    CREATE INDEX IF NOT EXISTS member_projects ON project_members(user_id, project_id);
    CREATE TABLE IF NOT EXISTS project_archives (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      archived_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL CHECK (revision > 0),
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_documents ON documents(project_id);
    CREATE TABLE IF NOT EXISTS document_revisions (
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL CHECK (revision > 0),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      summary TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY (document_id, revision)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS evidence (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      note TEXT NOT NULL,
      stance TEXT NOT NULL DEFAULT 'context' CHECK (stance IN ('supports','challenges','context')),
      author_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      file_name TEXT NOT NULL DEFAULT '',
      file_type TEXT NOT NULL DEFAULT '',
      file_size INTEGER NOT NULL DEFAULT 0,
      file_sha256 TEXT NOT NULL DEFAULT '',
      file_data BLOB
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_evidence ON evidence(project_id, created_at);
    CREATE TABLE IF NOT EXISTS revision_evidence (
      document_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      position INTEGER NOT NULL CHECK (position >= 0),
      evidence_id TEXT NOT NULL REFERENCES evidence(id),
      FOREIGN KEY (document_id, revision) REFERENCES document_revisions(document_id, revision) ON DELETE CASCADE,
      PRIMARY KEY (document_id, revision, position),
      UNIQUE (document_id, revision, evidence_id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS same_project_revision_evidence
      BEFORE INSERT ON revision_evidence
      WHEN (SELECT project_id FROM documents WHERE id=NEW.document_id)
        != (SELECT project_id FROM evidence WHERE id=NEW.evidence_id)
      BEGIN SELECT RAISE(ABORT, 'Evidence must be from the same project'); END;

    CREATE TABLE IF NOT EXISTS threads (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_threads ON threads(project_id, updated_at);
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS thread_comments ON comments(thread_id, created_at);

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('open','done')),
      author_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_tasks ON tasks(project_id, status);

    -- Freeze the publisher name and a positive selection of content at release.
    -- Public reads never need a join to a live project, user or revision.
    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id),
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      author TEXT NOT NULL,
      published_at TEXT NOT NULL,
      document_count INTEGER NOT NULL,
      evidence_count INTEGER NOT NULL,
      content TEXT NOT NULL CHECK (json_valid(content)),
      withdrawn_at TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS project_origins (
      project_id TEXT PRIMARY KEY REFERENCES projects(id),
      source_id TEXT NOT NULL REFERENCES snapshots(id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_origins_source ON project_origins(source_id);
    CREATE TABLE IF NOT EXISTS snapshot_lineage (
      edition_id TEXT PRIMARY KEY REFERENCES snapshots(id),
      prior_id TEXT NOT NULL REFERENCES snapshots(id),
      change_note TEXT NOT NULL,
      CHECK (edition_id != prior_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS snapshot_lineage_prior ON snapshot_lineage(prior_id);
    CREATE TABLE IF NOT EXISTS snapshot_files (
      snapshot_id TEXT NOT NULL REFERENCES snapshots(id),
      evidence_id TEXT NOT NULL,
      source_evidence_id TEXT NOT NULL REFERENCES evidence(id),
      PRIMARY KEY (snapshot_id, evidence_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_snapshots ON snapshots(project_id, published_at);
    CREATE INDEX IF NOT EXISTS public_snapshots ON snapshots(published_at DESC, id)
      WHERE withdrawn_at IS NULL;
    CREATE TRIGGER IF NOT EXISTS immutable_snapshot
      BEFORE UPDATE OF id, project_id, title, summary, author, published_at,
                       document_count, evidence_count, content ON snapshots
      BEGIN SELECT RAISE(ABORT, 'Published content is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS irreversible_withdrawal
      BEFORE UPDATE OF withdrawn_at ON snapshots WHEN OLD.withdrawn_at IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'Snapshot already withdrawn'); END;

    CREATE TABLE IF NOT EXISTS emergency_release_withdrawals (
      snapshot_id TEXT PRIMARY KEY REFERENCES snapshots(id),
      actor_id TEXT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS immutable_emergency_release_withdrawal
      BEFORE UPDATE ON emergency_release_withdrawals
      BEGIN SELECT RAISE(ABORT, 'Emergency withdrawal audit is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS permanent_emergency_release_withdrawal
      BEFORE DELETE ON emergency_release_withdrawals
      BEGIN SELECT RAISE(ABORT, 'Emergency withdrawal audit cannot be deleted'); END;

    CREATE TABLE IF NOT EXISTS ownership_transfers (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id),
      from_user_id TEXT NOT NULL REFERENCES users(id),
      to_user_id TEXT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      resolved_by TEXT REFERENCES users(id),
      CHECK (from_user_id!=to_user_id),
      CHECK (
        (status='pending' AND resolved_at IS NULL AND resolved_by IS NULL) OR
        (status!='pending' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL)
      )
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_ownership_transfer
      ON ownership_transfers(project_id) WHERE status='pending';
    CREATE INDEX IF NOT EXISTS room_ownership_transfers ON ownership_transfers(project_id, created_at DESC, id);
    CREATE TRIGGER IF NOT EXISTS immutable_ownership_offer
      BEFORE UPDATE OF id, project_id, from_user_id, to_user_id, reason, created_at ON ownership_transfers
      BEGIN SELECT RAISE(ABORT, 'Ownership offers are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS final_transfer_resolution
      BEFORE UPDATE ON ownership_transfers WHEN OLD.status!='pending'
      BEGIN SELECT RAISE(ABORT, 'Ownership transfer already resolved'); END;

    -- Contributions are never part of the public snapshot or a project export.
    -- The visible recipient is the project owner; the submitter sees only their
    -- own contribution and its decision. The release is the consent boundary.
    CREATE TABLE IF NOT EXISTS proposals (
      id TEXT PRIMARY KEY,
      snapshot_id TEXT NOT NULL REFERENCES snapshots(id),
      author_id TEXT NOT NULL REFERENCES users(id),
      body TEXT NOT NULL,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
      decision TEXT NOT NULL DEFAULT '',
      decided_at TEXT,
      decided_by TEXT REFERENCES users(id),
      CHECK (
        (status='pending' AND decision='' AND decided_at IS NULL AND decided_by IS NULL) OR
        (status!='pending' AND length(decision)>0 AND decided_at IS NOT NULL AND decided_by IS NOT NULL)
      ),
      UNIQUE (snapshot_id, author_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS author_proposals ON proposals(author_id, created_at DESC, id);
    CREATE INDEX IF NOT EXISTS pending_proposals ON proposals(snapshot_id) WHERE status='pending';
    CREATE TRIGGER IF NOT EXISTS immutable_proposal
      BEFORE UPDATE OF id, snapshot_id, author_id, body, url, created_at ON proposals
      BEGIN SELECT RAISE(ABORT, 'Submitted contribution is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS final_proposal_decision
      BEFORE UPDATE ON proposals WHEN OLD.status!='pending'
      BEGIN SELECT RAISE(ABORT, 'The decision is final'); END;
  `);
  // Additive migration for workspaces created before uploaded evidence existed.
  const evidenceColumns = new Set(db.prepare('PRAGMA table_info(evidence)').all().map(column => column.name));
  for (const [name, definition] of [
    ['file_name', "TEXT NOT NULL DEFAULT ''"],
    ['file_type', "TEXT NOT NULL DEFAULT ''"],
    ['file_size', 'INTEGER NOT NULL DEFAULT 0'],
    ['file_sha256', "TEXT NOT NULL DEFAULT ''"],
    ['file_data', 'BLOB'],
  ]) if (!evidenceColumns.has(name)) db.exec(`ALTER TABLE evidence ADD COLUMN ${name} ${definition}`);
}

function transaction(db, writing, action) {
  // Durable Object SQLite exposes synchronous transactions; other hosts use SQL.
  if (db.transactionSync) return db.transactionSync(action);
  db.exec(writing ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function field(ctx, key, max, { optional = false, preserve = false } = {}) {
  const value = ctx.input[key];
  if (value === undefined && optional) return '';
  if (typeof value !== 'string' || (!optional && !value.trim()))
    ctx.fail(400, `A valid ${key} is required.`);
  if (value.length > max) ctx.fail(400, `${key} cannot exceed ${max} characters.`);
  if (!value.isWellFormed()) ctx.fail(400, `${key} must be valid Unicode text.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
    ctx.fail(400, `${key} contains an unsupported control character.`);
  return preserve ? value : value.trim();
}

function choice(ctx, key, options) {
  if (!options.includes(ctx.input[key])) ctx.fail(400, `Invalid ${key}.`);
  return ctx.input[key];
}

function revisionNumber(ctx, value) {
  if (!Number.isSafeInteger(value) || value < 1) ctx.fail(400, 'A positive integer revision is required.');
  return value;
}

function textBytes(...parts) {
  return parts.reduce((n, part) => n + Buffer.byteLength(part), 0);
}

function withinRoomLimit(ctx, amount, maximum, label) {
  if (amount > maximum) ctx.fail(409, `This project is limited to ${label}.`, 'room_limit');
}

function link(ctx, optional = false) {
  const value = field(ctx, 'url', 2048, { optional });
  if (optional && !value) return '';
  let url;
  try { url = new URL(value); } catch { /* Invalid input is handled below. */ }
  if (!url || !/^https?:\/\//iu.test(value) || !url.hostname || url.username || url.password ||
      /[\s\\]/u.test(value)) ctx.fail(400, 'Use a valid HTTP or HTTPS link without credentials.');
  // Retain the submitted spelling, including any URL-encoded DOI or query.
  return value;
}

function filter(ctx) {
  const q = (ctx.url.searchParams.get('q') || '').trim();
  if (q.length > 180) ctx.fail(400, 'Search is limited to 180 characters.');
  const offset = Number(ctx.url.searchParams.get('offset') || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) ctx.fail(400, 'Invalid offset.');
  return { q, offset };
}

function page(key, rows, offset) {
  return ok({ [key]: rows.slice(0, 100), nextOffset: rows.length > 100 ? offset + 100 : null });
}

const projectSelect = `
  SELECT p.id, p.title, p.question, p.description, p.stage, m.role,
         p.created_at AS createdAt, p.updated_at AS updatedAt, a.archived_at AS archivedAt,
         (SELECT count(*) FROM project_members WHERE project_id=p.id) AS memberCount,
         (SELECT count(*) FROM documents WHERE project_id=p.id) AS documentCount,
         (SELECT count(*) FROM evidence WHERE project_id=p.id) AS evidenceCount,
         (SELECT count(*) FROM threads WHERE project_id=p.id) AS threadCount,
         (SELECT count(*) FROM tasks WHERE project_id=p.id) AS taskCount,
         (SELECT count(*) FROM tasks WHERE project_id=p.id AND status='open') AS openTaskCount,
         (SELECT count(*) FROM snapshots WHERE project_id=p.id AND withdrawn_at IS NULL) AS snapshotCount,
         CASE WHEN m.role='owner' THEN (
           SELECT count(*) FROM proposals pr JOIN snapshots sr ON sr.id=pr.snapshot_id
           WHERE sr.project_id=p.id AND pr.status='pending'
         ) END AS pendingProposalCount
  FROM projects p JOIN project_members m ON m.project_id=p.id
  LEFT JOIN project_archives a ON a.project_id=p.id
  WHERE m.user_id=?`;

function projectDetails({ pendingProposalCount, ...project }) {
  if (project.role === 'owner') return { ...project, pendingProposalCount };
  return project;
}

// A follow-up project points at a fixed release. Resolve the reference at read
// time so withdrawing either publication immediately hides its metadata.
function projectOrigin(db, projectId) {
  const origin = db.prepare(`SELECT s.id, s.title, s.author, s.published_at AS publishedAt
    FROM project_origins o LEFT JOIN snapshots s ON s.id=o.source_id AND s.withdrawn_at IS NULL
    WHERE o.project_id=?`).get(projectId);
  if (!origin) return {};
  return { buildsOn: origin.id ? origin : null };
}

function readProject(ctx) {
  const project = ctx.db.prepare(projectSelect + ' AND p.id=?').get(ctx.user.id, ctx.projectId);
  if (!project) ctx.fail(404, 'Project not found.');
  return { ...projectDetails(project), ...projectOrigin(ctx.db, project.id) };
}

function projects(ctx) {
  const { db, user, method } = ctx;
  if (method === 'GET') {
    const { q, offset } = filter(ctx);
    const requested = ctx.url.searchParams.getAll('stage');
    const stage = requested[0] || '';
    if (requested.length > 1 || (stage && !stages.includes(stage))) ctx.fail(400, 'Invalid project stage.');
    const releases = ctx.url.searchParams.getAll('releases');
    if (releases.length > 1 || (releases.length && !['live', 'none'].includes(releases[0]))) {
      ctx.fail(400, 'Invalid release filter.');
    }
    const rows = db.prepare(projectSelect + `
      AND (?='' OR p.stage=?)
      AND (?='' OR (?='live') = EXISTS (
        SELECT 1 FROM snapshots WHERE project_id=p.id AND withdrawn_at IS NULL
      ))
      AND instr(lower(p.title || char(10) || p.question || char(10) || p.description), lower(?)) > 0
      ORDER BY p.updated_at DESC, p.id LIMIT 101 OFFSET ?`).all(user.id, stage, stage, releases[0] || '', releases[0] || '', q, offset);
    return page('projects', rows.map(projectDetails), offset);
  }
  if (method === 'POST') {
    const sourceId = field(ctx, 'sourceEditionId', 128, { optional: true });
    if (sourceId) {
      const source = db.prepare(`SELECT id FROM snapshots s WHERE id=? AND withdrawn_at IS NULL
        AND COALESCE(json_extract(content,'$.nextCheck'),'')!=''
        AND NOT EXISTS (SELECT 1 FROM project_archives WHERE project_id=s.project_id)`).get(sourceId);
      if (!source) ctx.fail(409, 'This edition is no longer open for follow-ups.');
    }
    const title = field(ctx, 'title', 180);
    const question = field(ctx, 'question', 1000);
    const description = field(ctx, 'description', 5000, { optional: true });
    const id = randomUUID(), at = now();
    db.prepare(`INSERT INTO projects (id,title,question,description,created_at,updated_at)
                VALUES (?,?,?,?,?,?)`).run(id, title, question, description, at, at);
    db.prepare("INSERT INTO project_members (project_id,user_id,role) VALUES (?,?,'owner')").run(id, user.id);
    if (sourceId) db.prepare('INSERT INTO project_origins(project_id,source_id) VALUES (?,?)').run(id, sourceId);
    return created({ project: readProject({ ...ctx, projectId: id }) });
  }
}

const sourceIdsSelect = `(SELECT json_group_array(ref.evidence_id ORDER BY ref.position)
  FROM revision_evidence ref WHERE ref.document_id=r.document_id AND ref.revision=r.revision) AS sourceIds`;

function withSources(row) {
  return { ...row, sourceIds: JSON.parse(row.sourceIds || '[]') };
}

const docSelect = `
  SELECT d.id, r.title, r.body, d.revision, u.name AS author, ${sourceIdsSelect},
         d.created_at AS createdAt, r.created_at AS updatedAt
    FROM documents d JOIN document_revisions r ON r.document_id=d.id AND r.revision=d.revision
    JOIN users u ON u.id=r.author_id WHERE d.project_id=?`;

const revisionSelect = `
  SELECT r.revision, r.title, r.body, r.summary, u.name AS author, r.created_at AS createdAt, ${sourceIdsSelect}
    FROM document_revisions r JOIN users u ON u.id=r.author_id
    JOIN documents d ON d.id=r.document_id
   WHERE d.project_id=? AND d.id=? ORDER BY r.revision DESC`;

const snapshotFields = `id, title, summary, author, published_at AS publishedAt,
                         document_count AS documentCount, evidence_count AS evidenceCount`;

function unpack({ content, ...metadata }) {
  // Older releases stored only the publisher's byline. Never infer credits from today's team.
  const { documents, evidence, nextCheck = '', authors = [metadata.author],
    contributors = [], publishedBy = metadata.author } = JSON.parse(content);
  const publicEvidence = evidence.map(item => item.fileName
    ? { ...item, fileUrl: '/api/snapshots/' + metadata.id + '/evidence/' + item.id + '/file' }
    : item);
  return { ...metadata, authors, contributors, publishedBy,
    documents: documents.map(doc => ({ ...doc, sourceIds: doc.sourceIds ?? [] })), evidence: publicEvidence, nextCheck };
}

function memberList(ctx) {
  return ctx.db.prepare(`
    SELECT u.id, u.id AS userId, u.name, m.role,
           CASE WHEN ?='owner' OR u.id=? THEN u.email ELSE NULL END AS email
      FROM project_members m JOIN users u ON u.id=m.user_id
     WHERE m.project_id=?
     ORDER BY CASE m.role WHEN 'owner' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, u.name, u.id
  `).all(ctx.role, ctx.user.id, ctx.projectId);
}

function dossier(ctx, exporting) {
  const { db, projectId } = ctx;
  const project = readProject(ctx);
  const members = memberList(ctx);
  const documents = db.prepare(docSelect + ' ORDER BY r.created_at DESC, d.id').all(projectId).map(withSources);
  const evidence = db.prepare(`
    SELECT e.id, e.title, e.url, e.note, e.stance, u.name AS author, e.created_at AS createdAt,
           e.file_name AS fileName, e.file_type AS fileType, e.file_size AS fileSize, e.file_sha256 AS fileSha256
      FROM evidence e JOIN users u ON u.id=e.author_id
      WHERE e.project_id=? ORDER BY e.created_at DESC, e.id`).all(projectId).map(item => {
        if (!item.fileSize) {
          const { fileName, fileType, fileSize, fileSha256, ...link } = item;
          return link;
        }
        return { ...item, fileUrl: '/api/projects/' + projectId + '/evidence/' + item.id + '/file' };
      });
  const tasks = db.prepare(`
    SELECT t.id, t.title, t.status, u.name AS author, t.created_at AS createdAt, t.updated_at AS updatedAt
      FROM tasks t JOIN users u ON u.id=t.author_id
      WHERE t.project_id=? ORDER BY t.created_at DESC, t.id`).all(projectId);
  const threads = db.prepare(`
    SELECT t.id, t.title, t.body, u.name AS author, t.created_at AS createdAt, t.updated_at AS updatedAt
      FROM threads t JOIN users u ON u.id=t.author_id
      WHERE t.project_id=? ORDER BY t.updated_at DESC, t.id`).all(projectId);
  const byThread = new Map();
  for (const thread of threads) {
    thread.comments = [];
    byThread.set(thread.id, thread.comments);
  }
  for (const comment of db.prepare(`
    SELECT c.id, c.thread_id AS threadId, c.body, u.name AS author, c.created_at AS createdAt
      FROM comments c JOIN threads t ON t.id=c.thread_id JOIN users u ON u.id=c.author_id
      WHERE t.project_id=? ORDER BY c.created_at, c.rowid`).iterate(projectId)) {
    byThread.get(comment.threadId).push(comment);
  }
  let snapshots = db.prepare(`SELECT ${snapshotFields}, withdrawn_at AS withdrawnAt${exporting ? ', content' : ''}
      FROM snapshots WHERE project_id=? ORDER BY published_at DESC, id`).all(projectId);
  if (ctx.role === 'owner') {
    const audit = db.prepare(`SELECT a.snapshot_id AS id, a.reason FROM emergency_release_withdrawals a
      JOIN snapshots s ON s.id=a.snapshot_id WHERE s.project_id=?`).all(projectId);
    if (audit.length) {
      const reasonById = new Map(audit.map(row => [row.id, row.reason]));
      snapshots = snapshots.map(row => reasonById.has(row.id) ?
        { ...row, emergencyWithdrawalReason: reasonById.get(row.id) } : row);
    }
  }
  const data = { project, members, documents, evidence, tasks, threads, snapshots };
  if (exporting) {
    const revisions = db.prepare(revisionSelect);
    for (const doc of documents) doc.revisions = revisions.all(projectId, doc.id).map(withSources);
    data.snapshots = snapshots.map(unpack);
    data.exportedAt = now();
    data.schemaVersion = 1;
  }
  return ok(data);
}

function editProject(ctx) {
  const { db, input, projectId } = ctx;
  const prev = readProject(ctx);
  if (!['title', 'question', 'description', 'stage'].some(key => Object.hasOwn(input, key)))
    ctx.fail(400, 'Provide at least one project field.');
  const title = input.title === undefined ? prev.title : field(ctx, 'title', 180);
  const question = input.question === undefined ? prev.question : field(ctx, 'question', 1000);
  const description = input.description === undefined ? prev.description : field(ctx, 'description', 5000, { optional: true });
  const stage = input.stage === undefined ? prev.stage : choice(ctx, 'stage', stages);
  db.prepare('UPDATE projects SET title=?, question=?, description=?, stage=?, updated_at=? WHERE id=?')
    .run(title, question, description, stage, now(), projectId);
  return ok({ project: readProject(ctx) });
}

function archiveProject(ctx) {
  const { db, method, projectId, key, operation } = ctx;
  if (key || operation || !['POST', 'DELETE'].includes(method)) return;
  if (ctx.role !== 'owner') ctx.fail(403, 'Only the project owner can archive or reopen a project.');
  const at = now();
  const changed = method === 'POST' ?
    db.prepare('INSERT INTO project_archives (project_id,archived_at) VALUES (?,?) ON CONFLICT DO NOTHING')
      .run(projectId, at) :
    db.prepare('DELETE FROM project_archives WHERE project_id=?').run(projectId);
  if (changed.changes) db.prepare('UPDATE projects SET updated_at=? WHERE id=?').run(at, projectId);
  return ok({ project: readProject(ctx) });
}

function members(ctx) {
  const { db, method, projectId, key, operation } = ctx;
  if (operation) return;
  if (method === 'POST' && !key) {
    const email = field(ctx, 'email', 320).toLowerCase();
    const role = choice(ctx, 'role', ['editor', 'viewer']);
    const target = db.prepare('SELECT id, name, email FROM users WHERE email=? COLLATE NOCASE').get(email);
    if (!target) ctx.fail(404, 'No account with that email yet. Ask them to sign up first.');
    const previous = db.prepare('SELECT role FROM project_members WHERE project_id=? AND user_id=?')
      .get(projectId, target.id);
    if (previous?.role === 'owner') ctx.fail(400, 'The project owner cannot be reassigned.');
    if (!previous) {
      const { count } = db.prepare('SELECT count(*) AS count FROM project_members WHERE project_id=?').get(projectId);
      withinRoomLimit(ctx, count + 1, roomCaps.members, `${roomCaps.members} members`);
    }
    db.prepare(`INSERT INTO project_members (project_id,user_id,role) VALUES (?,?,?)
      ON CONFLICT (project_id,user_id) DO UPDATE SET role=excluded.role WHERE role!='owner'`)
      .run(projectId, target.id, role);
    const member = { ...target, userId: target.id, role };
    return (previous ? ok : created)({ member });
  }
  if (method === 'DELETE' && key) {
    if (key === ctx.user.id) ctx.fail(400, 'The project owner cannot be removed.');
    const result = db.prepare("DELETE FROM project_members WHERE project_id=? AND user_id=? AND role!='owner'")
      .run(projectId, key);
    if (!result.changes) ctx.fail(404, 'Member not found.');
    db.prepare(`UPDATE ownership_transfers SET status='cancelled',resolved_at=?,resolved_by=?
      WHERE project_id=? AND to_user_id=? AND status='pending'`).run(now(), ctx.user.id, projectId, key);
    return ok({ ok: true });
  }
}

const transferSelect = `
  SELECT t.id, f.name AS fromName, r.name AS toName,
         t.from_user_id AS fromUserId, t.to_user_id AS toUserId,
         t.reason, t.status, t.created_at AS createdAt, t.resolved_at AS resolvedAt
  FROM ownership_transfers t JOIN users f ON f.id=t.from_user_id JOIN users r ON r.id=t.to_user_id
  WHERE t.project_id=?`;

function activeTransferMember(db, projectId, id) {
  return db.prepare(`SELECT m.role FROM project_members m WHERE m.project_id=? AND m.user_id=?
    AND NOT EXISTS (SELECT 1 FROM account_suspensions a WHERE a.user_id=m.user_id)`).get(projectId, id);
}

function ownershipTransfers(ctx) {
  const { db, method, projectId, key, operation, user } = ctx;
  if (operation) return;
  const owner = ctx.role === 'owner';
  if (method === 'GET' && !key) {
    const { offset } = filter(ctx);
    const rows = db.prepare(transferSelect + ` AND (? OR t.from_user_id=? OR t.to_user_id=?)
      ORDER BY t.status!='pending', t.created_at DESC, t.id LIMIT 101 OFFSET ?`)
      .all(projectId, Number(owner), user.id, user.id, offset);
    return page('transfers', rows, offset);
  }

  const select = db.prepare(transferSelect + ' AND t.id=?');
  if (method === 'POST' && !key) {
    if (!owner) ctx.fail(403, 'Only the project owner can offer a handoff.');
    const recipient = field(ctx, 'toUserId', 128);
    const reason = field(ctx, 'reason', 2000);
    const target = activeTransferMember(db, projectId, recipient);
    if (!target || !['editor', 'viewer'].includes(target.role))
      ctx.fail(400, 'Choose an active editor or viewer in this project.');
    if (db.prepare("SELECT 1 FROM ownership_transfers WHERE project_id=? AND status='pending'").get(projectId))
      ctx.fail(409, 'Resolve the existing ownership offer first.', 'transfer_pending');
    const id = randomUUID();
    db.prepare(`INSERT INTO ownership_transfers (id,project_id,from_user_id,to_user_id,reason,created_at)
      VALUES (?,?,?,?,?,?)`).run(id, projectId, user.id, recipient, reason, now());
    return created({ transfer: select.get(projectId, id) });
  }

  if (method !== 'PATCH' || !key) return;
  const previous = select.get(projectId, key);
  if (!previous || (!owner && previous.fromUserId !== user.id && previous.toUserId !== user.id))
    ctx.fail(404, 'Ownership offer not found.');

  const status = choice(ctx, 'status', ['accepted', 'declined', 'cancelled']);
  if (status === 'cancelled') {
    if (!owner || previous.fromUserId !== user.id) ctx.fail(403, 'Only the owner who made this offer can cancel it.');
  } else if (previous.toUserId !== user.id) {
    ctx.fail(403, 'Only the recipient can accept or decline this offer.');
  }
  if (previous.status !== 'pending') ctx.fail(409, 'This ownership offer is already resolved.', 'transfer_resolved');
  const at = now();
  if (status === 'accepted') {
    const from = activeTransferMember(db, projectId, previous.fromUserId);
    const to = activeTransferMember(db, projectId, previous.toUserId);
    if (from?.role !== 'owner' || !['editor', 'viewer'].includes(to?.role))
      ctx.fail(409, 'The owner or recipient is no longer an active eligible member.', 'transfer_ineligible');

    // Both updates and the recorded resolution run in one BEGIN IMMEDIATE.
    // The partial unique index bars double ownership, hence demote first.
    const demote = db.prepare("UPDATE project_members SET role='editor' WHERE project_id=? AND user_id=? AND role='owner'")
      .run(projectId, previous.fromUserId);
    const promote = db.prepare("UPDATE project_members SET role='owner' WHERE project_id=? AND user_id=? AND role IN ('editor','viewer')")
      .run(projectId, previous.toUserId);
    if (demote.changes !== 1 || promote.changes !== 1)
      ctx.fail(409, 'The project membership has changed.', 'transfer_ineligible');
    db.prepare('UPDATE projects SET updated_at=? WHERE id=?').run(at, projectId);
  }
  db.prepare("UPDATE ownership_transfers SET status=?,resolved_at=?,resolved_by=? WHERE project_id=? AND id=? AND status='pending'")
    .run(status, at, user.id, projectId, key);
  return ok({ transfer: select.get(projectId, key) });
}

function conflict(ctx) {
  ctx.fail(409, 'The document changed. Review the latest revision before continuing.', 'revision_conflict');
}

function validatedDocumentSources(ctx) {
  const ids = selection(ctx, 'sourceIds');
  if (ids.length) {
    const belongs = ctx.db.prepare('SELECT 1 FROM evidence WHERE project_id=? AND id=?');
    if (!ids.every(id => belongs.get(ctx.projectId, id))) ctx.fail(400, 'A linked source is not in this project.');
  }
  return ids;
}

function checkNotebookCapacity(ctx, previous, title, body, summary) {
  const { db, projectId } = ctx;
  const live = db.prepare(`SELECT count(*) AS count,
    COALESCE(sum(octet_length(r.title)+octet_length(r.body)),0) AS bytes
    FROM documents d JOIN document_revisions r ON r.document_id=d.id AND r.revision=d.revision
    WHERE d.project_id=?`).get(projectId);
  const history = db.prepare(`SELECT count(*) AS count,
    COALESCE(sum(octet_length(r.title)+octet_length(r.body)+octet_length(r.summary)),0) AS bytes
    FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=?`).get(projectId);
  const replaced = previous ? textBytes(previous.title, previous.body) : 0;
  withinRoomLimit(ctx, live.count + (previous ? 0 : 1), roomCaps.documents, `${roomCaps.documents} documents`);
  withinRoomLimit(ctx, live.bytes - replaced + textBytes(title, body), roomCaps.activeNotebook, '1 MiB of current notebook text');
  withinRoomLimit(ctx, history.count + 1, roomCaps.revisions, `${roomCaps.revisions} saved revisions`);
  withinRoomLimit(ctx, history.bytes + textBytes(title, body, summary), roomCaps.notebookHistory, '8 MiB of notebook revision text');
}

function documents(ctx) {
  const { db, method, key, operation, projectId, user, input } = ctx;
  const adding = method === 'POST' && !key;
  const restoring = method === 'POST' && operation === 'restore';
  const editing = method === 'PATCH' && key && !operation;
  const history = method === 'GET' && operation === 'revisions';
  if (!adding && !restoring && !editing && !history) return;

  const id = key || randomUUID();
  const row = key && db.prepare(docSelect + ' AND d.id=?').get(projectId, id);
  if (key && !row) ctx.fail(404, 'Document not found.');
  if (history) return ok({ revisions: db.prepare(revisionSelect).all(projectId, id).map(withSources) });
  const previous = row && withSources(row);

  let title, body, summary, sourceIds;
  if (!adding && revisionNumber(ctx, input.baseRevision) !== previous.revision) conflict(ctx);
  if (restoring) {
    const from = revisionNumber(ctx, input.revision);
    const source = db.prepare(`SELECT r.title, r.body, ${sourceIdsSelect}
      FROM document_revisions r WHERE r.document_id=? AND r.revision=?`).get(id, from);
    if (!source) ctx.fail(404, 'Revision not found.');
    ({ title, body, sourceIds } = withSources(source));
    summary = `Restored revision ${from}`;
  } else {
    if (editing && input.title === undefined && input.body === undefined && input.sourceIds === undefined)
      ctx.fail(400, 'Provide a title, document text, or source references.');
    title = editing && input.title === undefined ? previous.title : field(ctx, 'title', 180);
    body = editing && input.body === undefined ? previous.body :
      field(ctx, 'body', 120000, { optional: true, preserve: true });
    sourceIds = editing && input.sourceIds === undefined ? previous.sourceIds : validatedDocumentSources(ctx);
    summary = field(ctx, 'summary', 500, { optional: true }) || (adding ? 'Initial version' : 'Edited document');
  }

  checkNotebookCapacity(ctx, previous, title, body, summary);
  // Restoring appends a revision. It never mutates history or moves a pointer back.
  const revision = adding ? 1 : previous.revision + 1;
  const at = now();
  if (adding) {
    db.prepare('INSERT INTO documents (id,project_id,revision,created_at) VALUES (?,?,?,?)')
      .run(id, projectId, revision, at);
  } else {
    const result = db.prepare('UPDATE documents SET revision=? WHERE project_id=? AND id=? AND revision=?')
      .run(revision, projectId, id, previous.revision);
    if (!result.changes) conflict(ctx);
  }
  db.prepare(`INSERT INTO document_revisions
              (document_id,revision,title,body,summary,author_id,created_at) VALUES (?,?,?,?,?,?,?)`)
    .run(id, revision, title, body, summary, user.id, at);
  if (sourceIds.length) {
    const addRef = db.prepare('INSERT INTO revision_evidence (document_id,revision,position,evidence_id) VALUES (?,?,?,?)');
    sourceIds.forEach((evidenceId, index) => addRef.run(id, revision, index, evidenceId));
  }
  const document = withSources(db.prepare(docSelect + ' AND d.id=?').get(projectId, id));
  return (adding ? created : ok)({ document });
}

function uploadedFile(ctx) {
  const file = ctx.input.file;
  if (file === undefined || file === null) return null;
  if (typeof file !== 'object' || Array.isArray(file)) ctx.fail(400, 'Upload a valid file.');
  const name = typeof file.name === 'string' ? file.name.trim() : '';
  if (!name || name.length > 180 || !name.isWellFormed() || /[\u0000-\u001f\u007f/\\]/u.test(name))
    ctx.fail(400, 'Choose a file with a valid name up to 180 characters.');
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const type = Object.hasOwn(fileTypes, extension) ? fileTypes[extension] : '';
  if (!type) ctx.fail(400, 'Upload a PDF, image, CSV/TSV/TXT/JSON, Excel, or ZIP file.');
  const data = typeof file.data === 'string' ? file.data : '';
  if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(data))
    ctx.fail(400, 'The uploaded file data is invalid.');
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > maxFileBytes) ctx.fail(413, 'Files can be up to 5 MB.', 'file_too_large');
  return {
    name, type, size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), bytes,
  };
}

function addEvidence(ctx) {
  const { db, user, projectId, input } = ctx;
  const id = randomUUID(), createdAt = now();
  const title = field(ctx, 'title', 180);
  const url = link(ctx, true);
  const file = uploadedFile(ctx);
  if (!url && !file) ctx.fail(400, 'Add a source URL or upload a file.');
  const note = field(ctx, 'note', 5000, { optional: true });
  const stance = input.stance === undefined ? 'context' : choice(ctx, 'stance', ['supports', 'challenges', 'context']);
  const count = db.prepare(`SELECT count(*) AS count,
    COALESCE(sum(octet_length(title)+octet_length(url)+octet_length(note)),0) AS bytes,
    COALESCE(sum(file_size),0) AS fileBytes
    FROM evidence WHERE project_id=?`).get(projectId);
  withinRoomLimit(ctx, count.count + 1, roomCaps.sources, `${roomCaps.sources} sources`);
  withinRoomLimit(ctx, count.bytes + textBytes(title, url, note), roomCaps.evidenceText, '768 KiB of source links and notes');
  if (file) withinRoomLimit(ctx, count.fileBytes + file.size, roomCaps.fileBytes, '25 MiB of uploaded files');
  db.prepare(`INSERT INTO evidence
              (id,project_id,title,url,note,stance,author_id,created_at,file_name,file_type,file_size,file_sha256,file_data)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, projectId, title, url, note, stance, user.id, createdAt,
      file?.name ?? '', file?.type ?? '', file?.size ?? 0, file?.sha256 ?? '', file?.bytes ?? null);
  const evidence = { id, title, url, note, stance, author: user.name, createdAt };
  if (file) Object.assign(evidence, {
    fileName: file.name, fileType: file.type, fileSize: file.size, fileSha256: file.sha256,
    fileUrl: '/api/projects/' + projectId + '/evidence/' + id + '/file',
  });
  return created({ evidence });
}

function filePayload(row, fail) {
  if (!row || !row.data) fail(404, 'File not found.');
  return ok({ file: {
    name: row.name, type: row.type, size: row.size, sha256: row.sha256,
    data: Buffer.from(row.data).toString('base64'),
  } });
}

function evidenceFile(ctx) {
  const row = ctx.db.prepare(`SELECT file_name AS name, file_type AS type, file_size AS size,
      file_sha256 AS sha256, file_data AS data FROM evidence WHERE project_id=? AND id=?`)
    .get(ctx.projectId, ctx.key);
  return filePayload(row, ctx.fail);
}

function snapshotFile(ctx) {
  const row = ctx.db.prepare(`SELECT e.file_name AS name, e.file_type AS type, e.file_size AS size,
      e.file_sha256 AS sha256, e.file_data AS data
    FROM snapshots s JOIN snapshot_files sf ON sf.snapshot_id=s.id
    JOIN evidence e ON e.id=sf.source_evidence_id
    WHERE s.id=? AND s.withdrawn_at IS NULL AND sf.evidence_id=?`).get(ctx.projectId, ctx.key);
  return filePayload(row, ctx.fail);
}

function checkDiscussionCapacity(ctx, newThread, ...text) {
  const { db, projectId } = ctx;
  const threads = db.prepare(`SELECT count(*) AS count, COALESCE(sum(octet_length(title)+octet_length(body)),0) AS bytes
    FROM threads WHERE project_id=?`).get(projectId);
  const replies = db.prepare(`SELECT count(*) AS count, COALESCE(sum(octet_length(c.body)),0) AS bytes
    FROM threads t JOIN comments c ON c.thread_id=t.id WHERE t.project_id=?`).get(projectId);
  if (newThread) withinRoomLimit(ctx, threads.count + 1, roomCaps.threads, `${roomCaps.threads} discussion threads`);
  else withinRoomLimit(ctx, replies.count + 1, roomCaps.comments, `${roomCaps.comments} discussion replies`);
  withinRoomLimit(ctx, threads.bytes + replies.bytes + textBytes(...text), roomCaps.discussionText, '2 MiB of discussion text');
}

function threads(ctx) {
  const { db, user, projectId, key, operation } = ctx;
  const id = randomUUID(), createdAt = now();
  if (!key) {
    const title = field(ctx, 'title', 180);
    const body = field(ctx, 'body', 10000);
    checkDiscussionCapacity(ctx, true, title, body);
    db.prepare(`INSERT INTO threads (id,project_id,title,body,author_id,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?)`).run(id, projectId, title, body, user.id, createdAt, createdAt);
    return created({ thread: { id, title, body, author: user.name, createdAt, updatedAt: createdAt, comments: [] } });
  }
  if (operation === 'comments') {
    const result = db.prepare('UPDATE threads SET updated_at=? WHERE project_id=? AND id=?')
      .run(createdAt, projectId, key);
    if (!result.changes) ctx.fail(404, 'Discussion not found.');
    const body = field(ctx, 'body', 10000);
    checkDiscussionCapacity(ctx, false, body);
    db.prepare('INSERT INTO comments (id,thread_id,body,author_id,created_at) VALUES (?,?,?,?,?)')
      .run(id, key, body, user.id, createdAt);
    return created({ comment: { id, threadId: key, body, author: user.name, createdAt } });
  }
}

function tasks(ctx) {
  const { db, user, method, projectId, key, operation } = ctx;
  if (operation) return;
  const at = now();
  if (method === 'POST' && !key) {
    const id = randomUUID(), title = field(ctx, 'title', 180);
    const { count } = db.prepare('SELECT count(*) AS count FROM tasks WHERE project_id=?').get(projectId);
    withinRoomLimit(ctx, count + 1, roomCaps.tasks, `${roomCaps.tasks} tasks`);
    db.prepare(`INSERT INTO tasks (id,project_id,title,status,author_id,created_at,updated_at)
                VALUES (?,?,?,'open',?,?,?)`).run(id, projectId, title, user.id, at, at);
    return created({ task: { id, title, status: 'open', author: user.name, createdAt: at, updatedAt: at } });
  }
  if (method === 'PATCH' && key) {
    const status = choice(ctx, 'status', ['open', 'done']);
    const result = db.prepare('UPDATE tasks SET status=?, updated_at=? WHERE project_id=? AND id=?')
      .run(status, at, projectId, key);
    if (!result.changes) ctx.fail(404, 'Task not found.');
    const task = db.prepare(`SELECT t.id, t.title, t.status, t.created_at AS createdAt, t.updated_at AS updatedAt,
                                u.name AS author FROM tasks t JOIN users u ON u.id=t.author_id
                              WHERE t.project_id=? AND t.id=?`).get(projectId, key);
    return ok({ task });
  }
}

function selection(ctx, key) {
  const ids = ctx.input[key] === undefined ? [] : ctx.input[key];
  if (!Array.isArray(ids) || ids.length > 100 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !id.length || id.length > 128)) {
    ctx.fail(400, `Select up to 100 distinct items for ${key}.`);
  }
  return ids;
}

function release(ctx) {
  const { input, db, projectId, user } = ctx;
  if (input.confirmPublic !== true) ctx.fail(400, 'Confirm that the selected material can be made public.');
  const title = field(ctx, 'title', 180);
  const summary = field(ctx, 'summary', 3000, { optional: true });
  const nextCheck = field(ctx, 'nextCheck', 1200, { optional: true });
  const priorEditionId = field(ctx, 'priorEditionId', 128, { optional: true });
  const changeNote = field(ctx, 'changeNote', 1400, { optional: true });
  if (priorEditionId) {
    if (!changeNote) ctx.fail(400, 'Explain what changed in this follow-up edition.');
    if (!db.prepare('SELECT 1 FROM snapshots WHERE id=? AND project_id=? AND withdrawn_at IS NULL').get(priorEditionId, projectId))
      ctx.fail(400, 'Choose an active earlier edition from this project.');
  } else if (changeNote) ctx.fail(400, 'Select an earlier edition for this change note.');
  const documentIds = selection(ctx, 'documentIds');
  const evidenceIds = selection(ctx, 'evidenceIds');
  if (!documentIds.length && !evidenceIds.length) ctx.fail(400, 'Select a document or source to publish.');
  const authorIds = input.authorIds === undefined ? [user.id] : selection(ctx, 'authorIds');
  const contributorIds = selection(ctx, 'contributorIds');
  if (!authorIds.length) ctx.fail(400, 'Choose at least one author.');
  if (contributorIds.some(id => authorIds.includes(id))) ctx.fail(400, 'Choose one credit per member.');
  const names = new Map(memberList(ctx).map(member => [member.id, member.name]));
  const creditName = id => {
    if (!names.has(id)) ctx.fail(400, 'Only current project members can be credited. Review the team again.');
    return names.get(id);
  };
  const authors = authorIds.map(creditName), contributors = contributorIds.map(creditName);
  const author = authors.join(', ');
  const archive = db.prepare(`SELECT count(*) AS count, COALESCE(sum(octet_length(content)),0) AS bytes
    FROM snapshots WHERE project_id=?`).get(projectId);
  withinRoomLimit(ctx, archive.count + 1, roomCaps.releases, `${roomCaps.releases} stored releases, including withdrawn editions`);
  const expected = input.documentRevisions;
  if (documentIds.length && (!expected || typeof expected !== 'object' || Array.isArray(expected)))
    ctx.fail(400, 'Review and supply the revision of each selected document.');

  // Never copy a project object, a member record or a private resource ID to a
  // release. Explicit columns here form the complete public content boundary.
  const doc = db.prepare(`SELECT r.title, r.body, r.revision, ${sourceIdsSelect} FROM documents d
    JOIN document_revisions r ON r.document_id=d.id AND r.revision=d.revision
    WHERE d.project_id=? AND d.id=?`);
  const source = db.prepare(`SELECT title, url, note, stance,
      file_name AS fileName, file_type AS fileType, file_size AS fileSize, file_sha256 AS fileSha256
    FROM evidence WHERE project_id=? AND id=?`);
  const publicSourceIds = new Map();
  const fileLinks = [];
  const evidence = evidenceIds.map(id => {
    const row = source.get(projectId, id);
    if (!row) ctx.fail(400, 'A selected source is not in this project.');
    const publicId = randomUUID();
    publicSourceIds.set(id, publicId);
    const item = { id: publicId, title: row.title, url: row.url, note: row.note, stance: row.stance };
    if (row.fileSize) {
      Object.assign(item, { fileName: row.fileName, fileType: row.fileType, fileSize: row.fileSize, fileSha256: row.fileSha256 });
      fileLinks.push({ publicId, sourceId: id });
    }
    return item;
  });
  const documents = documentIds.map(id => {
    const row = doc.get(projectId, id);
    if (!row) ctx.fail(400, 'A selected document is not in this project.');
    if (!Object.hasOwn(expected,id)) ctx.fail(400, 'Supply the reviewed revision of each selected document.');
    if (revisionNumber(ctx, expected[id]) !== row.revision) conflict(ctx);
    if (!row.body.trim()) ctx.fail(400, 'Add text to “' + row.title + '” or remove it from this release.', 'empty_document');
    const publishedRefs = withSources(row).sourceIds.map(sourceId => {
      if (!publicSourceIds.has(sourceId)) {
        ctx.fail(400, 'Explicitly select every source referenced by your selected documents.', 'missing_referenced_evidence');
      }
      return publicSourceIds.get(sourceId);
    });
    return { id: randomUUID(), ...row, sourceIds: publishedRefs };
  });
  if (evidence.some(item => { if (!item.url) return false; const url = new URL(item.url); return url.search || url.hash; }) && input.confirmSourceParams !== true)
    ctx.fail(400, 'Review and confirm complete source URLs that include parameters or fragments.');
  const content = JSON.stringify({ documents, evidence, nextCheck, authors, contributors, publishedBy: user.name });
  const size = textBytes(content);
  if (size > 2 * MiB)
    ctx.fail(413, 'A snapshot can contain up to 2 MiB. Select fewer items.');
  withinRoomLimit(ctx, archive.bytes + size, roomCaps.releaseArchive, '8 MiB of stored release content, including withdrawn editions');
  const id = randomUUID(), publishedAt = now();
  db.prepare(`INSERT INTO snapshots
              (id,project_id,title,summary,author,published_at,document_count,evidence_count,content)
              VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(id, projectId, title, summary, author, publishedAt, documents.length, evidence.length, content);
  if (priorEditionId) db.prepare('INSERT INTO snapshot_lineage(edition_id,prior_id,change_note) VALUES (?,?,?)').run(id, priorEditionId, changeNote);
  const addFile = db.prepare('INSERT INTO snapshot_files(snapshot_id,evidence_id,source_evidence_id) VALUES (?,?,?)');
  for (const link of fileLinks) addFile.run(id, link.publicId, link.sourceId);
  const publicEvidence = evidence.map(item => item.fileName
    ? { ...item, fileUrl: '/api/snapshots/' + id + '/evidence/' + item.id + '/file' }
    : item);
  return created({ snapshot: { id, title, summary, author, authors, contributors, publishedBy: user.name, publishedAt,
    documentCount: documents.length, evidenceCount: evidence.length, documents, evidence: publicEvidence, nextCheck,
    acceptingContributions: Boolean(nextCheck), ...editionLinks(db,id) } });
}

function withdraw(ctx) {
  const { db, projectId, key } = ctx;
  const withdrawnAt = now();
  const result = db.prepare(`UPDATE snapshots SET withdrawn_at=?
    WHERE project_id=? AND id=? AND withdrawn_at IS NULL`).run(withdrawnAt, projectId, key);
  if (!result.changes) ctx.fail(404, 'Active snapshot not found.');
  return ok({ ok: true, withdrawnAt });
}

function emergencyWithdraw(ctx) {
  const { db, user, input, snapshotId } = ctx;
  if (input.confirmEmergency !== true) ctx.fail(400, 'Confirm this emergency public withdrawal.');
  const reason = field(ctx, 'reason', 2000);
  const withdrawnAt = now();
  const result = db.prepare('UPDATE snapshots SET withdrawn_at=? WHERE id=? AND withdrawn_at IS NULL')
    .run(withdrawnAt, snapshotId);
  if (!result.changes) ctx.fail(404, 'Active public release not found.');
  db.prepare('INSERT INTO emergency_release_withdrawals (snapshot_id,actor_id,reason,created_at) VALUES (?,?,?,?)')
    .run(snapshotId, user.id, reason, withdrawnAt);
  return ok({ ok: true, withdrawnAt });
}

const proposalFields = `p.id, p.body, p.url, p.status, p.decision, p.created_at AS createdAt,
                        p.decided_at AS decidedAt, u.name AS author, d.name AS decidedBy`;
const proposalFrom = `
    FROM proposals p
    JOIN snapshots s ON s.id=p.snapshot_id
    JOIN users u ON u.id=p.author_id LEFT JOIN users d ON d.id=p.decided_by`;
const proposalSelect = `SELECT ${proposalFields},
  p.snapshot_id AS snapshotId, s.title AS releaseTitle ${proposalFrom}`;

function contributionHistory(ctx) {
  const { db, user } = ctx;
  const { offset } = filter(ctx);
  const rows = db.prepare(`SELECT ${proposalFields},
      CASE WHEN s.withdrawn_at IS NULL THEN p.snapshot_id END AS snapshotId,
      CASE WHEN s.withdrawn_at IS NULL THEN s.title END AS releaseTitle,
      s.withdrawn_at IS NULL AS releaseAvailable
    ${proposalFrom} WHERE p.author_id=? ORDER BY p.created_at DESC, p.id LIMIT 101 OFFSET ?`).all(user.id, offset);
  return page('proposals', rows.map(row => ({ ...row, releaseAvailable: Boolean(row.releaseAvailable) })), offset);
}

function personalProposals(ctx) {
  const { db, projectId: snapshotId, method, user, input } = ctx;
  const release = db.prepare(`SELECT s.id, a.archived_at AS archivedAt
    FROM snapshots s LEFT JOIN project_archives a ON a.project_id=s.project_id
    WHERE s.id=? AND s.withdrawn_at IS NULL AND COALESCE(json_extract(s.content,'$.nextCheck'),'')!=''`)
    .get(snapshotId);
  if (!release) ctx.fail(404, 'Active check not found.');
  const own = db.prepare(proposalSelect + ' WHERE p.snapshot_id=? AND p.author_id=?');
  const existing = own.get(snapshotId, user.id);
  if (method === 'GET') return ok({ proposals: existing ? [existing] : [] });

  if (release.archivedAt) ctx.fail(409, 'This release is not accepting contributions right now.', 'project_archived');
  if (input.confirmShare !== true) ctx.fail(400, 'Confirm you want to share this contribution with the release owner.');
  const body = field(ctx, 'body', 10000);
  const url = link(ctx, true);
  if (existing) ctx.fail(409, 'You already sent a contribution for this release.', 'proposal_exists');
  const total = db.prepare('SELECT count(*) AS count FROM proposals WHERE snapshot_id=?').get(snapshotId);
  if (total.count >= 100) ctx.fail(409, 'This release has reached its contribution limit.', 'proposal_limit');
  db.prepare(`INSERT INTO proposals (id,snapshot_id,author_id,body,url,created_at)
    VALUES (?,?,?,?,?,?)`).run(randomUUID(), snapshotId, user.id, body, url, now());
  ctx.notify?.({ kind: 'contribution', snapshotId, body });
  return created({ proposal: own.get(snapshotId, user.id) });
}

function ownerProposals(ctx) {
  const { db, projectId, method, key, operation, user } = ctx;
  if (operation || !((method === 'GET' && !key) || (method === 'PATCH' && key))) return;
  if (ctx.role !== 'owner') ctx.fail(403, 'Only the project owner can review contributions.');
  if (method === 'GET') {
    const { offset } = filter(ctx);
    const rows = db.prepare(proposalSelect + ` WHERE s.project_id=?
      ORDER BY p.status!='pending', p.created_at DESC, p.id LIMIT 101 OFFSET ?`).all(projectId, offset);
    return page('proposals', rows, offset);
  }
  const select = db.prepare(proposalSelect + ' WHERE s.project_id=? AND p.id=?');
  const before = select.get(projectId, key);
  if (!before) ctx.fail(404, 'Contribution not found.');
  if (before.status !== 'pending') ctx.fail(409, 'This contribution already has a decision.', 'proposal_decided');
  const status = choice(ctx, 'status', ['accepted', 'declined']);
  const decision = field(ctx, 'decision', 2000);
  db.prepare(`UPDATE proposals SET status=?, decision=?, decided_at=?, decided_by=?
    WHERE id=? AND status='pending'`).run(status, decision, now(), user.id, key);
  ctx.notify?.({ kind: 'decision', proposalId: key, status, decision });
  return ok({ proposal: select.get(projectId, key) });
}

// Edition links are navigation metadata; existing frozen content is never modified.
// Follow only withdrawn nodes beyond the first hop; every active node is an
// endpoint. Never attach an edge note to a bridge, since it can describe a
// withdrawn edition. Bound both path length and total work for old databases.
function editionLinks(db, id) {
  function connected(backward) {
    const enter = backward ? 'edition_id' : 'prior_id';
    const leave = backward ? 'prior_id' : 'edition_id';
    const note = backward ? '?' : 'walk.id';
    const order = backward ? 'walk.depth' : 's.published_at DESC,s.id';
    const goal = backward ? 1 : 25;
    return db.prepare(`WITH RECURSIVE walk(id,project_id,depth) AS (
      SELECT id,project_id,0 FROM snapshots WHERE id=?
      UNION ALL
      SELECT next.id,next.project_id,walk.depth+1
      FROM walk JOIN snapshots here ON here.id=walk.id
      JOIN snapshot_lineage link ON link.${enter}=walk.id
      JOIN snapshots next ON next.id=link.${leave} AND next.project_id=walk.project_id
      WHERE walk.depth<64 AND (walk.depth=0 OR here.withdrawn_at IS NOT NULL)
      ORDER BY 3 LIMIT 128
    )
    SELECT s.id,s.title,s.published_at AS publishedAt,
      CASE WHEN walk.depth=1 THEN edge.change_note END AS changeNote, walk.depth>1 AS bridged
    FROM walk JOIN snapshots s ON s.id=walk.id
    LEFT JOIN snapshot_lineage edge ON edge.edition_id=${note}
    WHERE walk.depth>0 AND s.withdrawn_at IS NULL
    ORDER BY ${order} LIMIT ${goal}`).all(...(backward ? [id,id] : [id]))
      .map(row => ({ ...row, bridged: Boolean(row.bridged) }));
  }
  const projectId = db.prepare('SELECT project_id FROM snapshots WHERE id=?').get(id).project_id;
  const studies = db.prepare(`SELECT s.id,s.title,s.author,s.published_at AS publishedAt
    FROM project_origins o JOIN snapshots s ON s.project_id=o.project_id
    WHERE o.source_id=? AND s.withdrawn_at IS NULL ORDER BY s.published_at DESC,s.id LIMIT 25`).all(id);
  return { priorEdition: connected(true)[0] ?? null, followUpEditions: connected(false),
    ...projectOrigin(db, projectId), ...(studies.length ? { followUpStudies: studies } : {}) };
}

function browse(ctx) {
  const { db, projectId: snapshotId } = ctx;
  // This operational flag changes if an owner pauses the room. The reviewed
  // contents of the frozen release remain unchanged and readable.
  const accepting = `COALESCE(json_extract(content,'$.nextCheck'),'')!=''
    AND NOT EXISTS (SELECT 1 FROM project_archives a WHERE a.project_id=snapshots.project_id)`;
  const typed = row => ({
    ...row, acceptingContributions: Boolean(row.acceptingContributions),
  });
  if (snapshotId) {
    const row = db.prepare(`SELECT ${snapshotFields}, content, ${accepting} AS acceptingContributions FROM snapshots
      WHERE id=? AND withdrawn_at IS NULL`).get(snapshotId);
    if (!row) ctx.fail(404, 'Snapshot not found.');
    return ok({ snapshot: { ...unpack(typed(row)), ...editionLinks(db,snapshotId) } });
  }
  const { q, offset } = filter(ctx);
  const rows = db.prepare(`SELECT ${snapshotFields}, COALESCE(json_extract(content,'$.nextCheck'),'') AS nextCheck,
    ${accepting} AS acceptingContributions FROM snapshots
    WHERE withdrawn_at IS NULL
      ${ctx.url.searchParams.get('open') === '1' ? 'AND (' + accepting + ')' : ''}
      AND instr(lower(title || char(10) || summary || char(10) || author || char(10) || COALESCE(json_extract(content,'$.nextCheck'),'')), lower(?)) > 0
    ORDER BY published_at DESC, id LIMIT 101 OFFSET ?`).all(q, offset);
  return page('snapshots', rows.map(typed), offset);
}

function workspace(ctx) {
  const { db, projectId, method, collection, key, operation } = ctx;
  if (!projectId) return projects(ctx);
  const membership = db.prepare('SELECT role FROM project_members WHERE project_id=? AND user_id=?')
    .get(projectId, ctx.user.id);
  if (!membership) ctx.fail(404, 'Project not found.');
  ctx.role = membership.role;
  if (collection === 'proposals') return ownerProposals(ctx);
  if (collection === 'transfers') return ownershipTransfers(ctx);
  if (collection === 'archive') return archiveProject(ctx);

  if (method === 'GET') {
    if (!collection) return dossier(ctx, false);
    if (collection === 'export' && !key) return dossier(ctx, true);
    if (collection === 'documents') return documents(ctx);
    if (collection === 'evidence' && key && operation === 'file') return evidenceFile(ctx);
    return;
  }

  if (!['owner', 'editor'].includes(ctx.role)) ctx.fail(403, 'You have read-only access to this project.');
  if ((collection === 'members' || collection === 'snapshots') && ctx.role !== 'owner')
    ctx.fail(403, 'Only the project owner can do that.');
  const canChangeWhileArchived = collection === 'members' ||
    (collection === 'snapshots' && method === 'DELETE' && key && !operation);
  if (!canChangeWhileArchived && db.prepare('SELECT 1 FROM project_archives WHERE project_id=?').get(projectId)) {
    ctx.fail(409, 'This project is archived. Ask its owner to reopen it before making changes.', 'project_archived');
  }
  if (!collection && method === 'PATCH') return editProject(ctx);

  let result;
  if (collection === 'members') result = members(ctx);
  if (collection === 'documents') result = documents(ctx);
  if (collection === 'evidence' && method === 'POST' && !key) result = addEvidence(ctx);
  if (collection === 'threads' && method === 'POST') result = threads(ctx);
  if (collection === 'tasks') result = tasks(ctx);
  if (collection === 'snapshots' && method === 'POST' && !key) result = release(ctx);
  if (collection === 'snapshots' && method === 'DELETE' && key && !operation) result = withdraw(ctx);
  if (result) db.prepare('UPDATE projects SET updated_at=? WHERE id=?').run(now(), projectId);
  return result;
}

export async function handleResearch(context) {
  const { db, url, user, req, fail, json, body } = context;
  const method = req.method;
  async function parseInput() {
    const input = await body();
    if (!input || Array.isArray(input) || typeof input !== 'object') fail(400, 'Provide a JSON object.');
    return input;
  }
  const emergency = /^\/api\/admin\/releases\/([a-zA-Z0-9_-]{1,128})\/withdraw$/u.exec(url.pathname);
  if (emergency) {
    if (method !== 'POST') return false;
    if (!user) fail(401, 'Sign in to manage public releases.');
    if (user.role !== 'admin') fail(403, 'Only a workspace admin can perform an emergency withdrawal.');
    const input = await parseInput();
    const result = transaction(db, true, () => emergencyWithdraw({
      db, user, input, snapshotId: emergency[1], fail,
    }));
    json(result.data, result.status);
    return true;
  }
  if (url.pathname === '/api/contributions') {
    if (method !== 'GET') return false;
    if (!user) fail(401, 'Sign in to see your contributions.');
    const result = contributionHistory({ db, url, user, fail });
    json(result.data, result.status);
    return true;
  }
  if (!/^\/api\/(?:projects|snapshots)(?:\/[a-zA-Z0-9_-]{1,128}){0,4}$/u.test(url.pathname)) return false;
  const [, , resource, projectId, collection, key, operation] = url.pathname.split('/');
  // Carry host-provided hooks (for example notifications) into the route context.
  const ctx = { ...context, db, url, user, fail, method, projectId, collection, key, operation };

  let result;
  if (resource === 'snapshots') {
    // The library can be limited to signed-in members while the college pilot runs.
    const privateLibrary = db.prepare("SELECT value FROM workspace_settings WHERE key='library_private'").get()?.value === '1';
    if (privateLibrary && !user) fail(401, 'Sign in to browse this workspace’s library.', 'signin_required');
    if (collection === 'evidence' && key && operation === 'file' && method === 'GET') {
      result = snapshotFile(ctx);
    } else if (collection === 'proposals' && !key && (method === 'GET' || method === 'POST')) {
      if (!user) fail(401, 'Sign in to contribute to a research check.');
      if (method === 'POST') ctx.input = await parseInput();
      result = transaction(db, method === 'POST', () => personalProposals(ctx));
    } else {
      if (method !== 'GET' || collection) return false;
      result = browse(ctx);
    }
  } else {
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) return false;
    if (!user) fail(401, 'Sign in to access your projects.');
    if (method === 'POST' || method === 'PATCH') ctx.input = await parseInput();
    result = transaction(db, method !== 'GET', () => workspace(ctx));
  }
  if (!result) return false;
  if (method === 'GET' && collection === 'export') {
    const value = `attachment; filename="findingfold-${projectId}.json"`;
    if (typeof context.res?.setHeader === 'function') context.res.setHeader('Content-Disposition', value);
    else context.res?.headers?.set?.('Content-Disposition', value);
  }
  json(result.data, result.status);
  return true;
}
