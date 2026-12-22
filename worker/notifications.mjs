// In-app notifications. Rows are written by request handlers (inside their
// transaction) and read or dismissed by the signed-in account they belong to.
import { queueEmail } from './email.mjs';

export function initNotifications(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      href TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS user_notifications ON notifications(user_id, created_at DESC);
  `);
}

// Notify one account in the app (and optionally by email). The caller runs this
// inside its transaction, so a failed request leaves no notice behind.
export function notify(db, { userId, kind, body, href = '', email = false, origin = '' }) {
  db.prepare('INSERT INTO notifications (id,user_id,kind,body,href,created_at) VALUES (?,?,?,?,?,?)')
    .run(crypto.randomUUID(), userId, kind, body, href, Date.now());
  if (!email) return;
  const account = db.prepare('SELECT email FROM users WHERE id=?').get(userId);
  if (account) {
    queueEmail(db, {
      recipient: account.email,
      subject: 'Findingfold: ' + kind.replaceAll('_', ' '),
      body: body + (href && origin ? '\n\n' + origin + '/' + href : ''),
    });
  }
}

export function handleNotifications(ctx) {
  const { db, url, user, req, fail, json } = ctx;
  const method = req.method;
  if (!url.pathname.startsWith('/api/notifications')) return false;
  if (!user) fail(401, 'Sign in to see notifications.', 'unauthorized');
  const key = url.pathname.slice('/api/notifications'.length).split('/')[1] || '';
  if (method === 'GET' && !key) {
    const rows = db.prepare(`SELECT id,kind,body,href,created_at AS createdAt,read_at AS readAt
      FROM notifications WHERE user_id=? ORDER BY created_at DESC, id LIMIT 50`).all(user.id);
    const unread = db.prepare('SELECT count(*) AS count FROM notifications WHERE user_id=? AND read_at IS NULL')
      .get(user.id).count;
    return json({ notifications: rows, unread }), true;
  }
  if (method === 'POST' && key === 'read') {
    db.prepare('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').run(Date.now(), user.id);
    return json({ ok: true }), true;
  }
  if (method === 'POST' && key) {
    const result = db.prepare('UPDATE notifications SET read_at=? WHERE user_id=? AND id=? AND read_at IS NULL')
      .run(Date.now(), user.id, key);
    if (!result.changes) fail(404, 'Notification not found.', 'notification_not_found');
    return json({ ok: true }), true;
  }
  return false;
}
