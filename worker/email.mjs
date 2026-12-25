// Transactional email. Messages are recorded in the workspace database by the
// request that causes them (inside the same transaction), then delivered by a
// scheduled Worker run. Delivery failures are retried with a capped backoff.
const MAX_ATTEMPTS = 5;

export function initEmail(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_outbox (
      id TEXT PRIMARY KEY,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      sent_at INTEGER,
      last_error TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE INDEX IF NOT EXISTS email_pending ON email_outbox(sent_at, created_at);
  `);
}

// Queue a message from inside the caller's transaction.
export function queueEmail(db, { recipient, subject, body }) {
  db.prepare(`INSERT INTO email_outbox (id,recipient,subject,body,created_at)
    VALUES (?,?,?,?,?)`).run(crypto.randomUUID(), recipient, subject, body, Date.now());
}

const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
function render(message) {
  const text=escape(message.body);
  const subject=escape(message.subject);
  const url = text.match(/https?:\/\/[^\s<]+/)?.[0];
  const button = url ? `<p><a href="${url}" style="background:#211e2d;color:#fff;padding:11px 18px;border-radius:7px;text-decoration:none;display:inline-block">Open Findingfold</a></p>` : '';
  return `<!doctype html><html><body style="font-family:Georgia,serif;color:#211e2d;line-height:1.6;max-width:560px;margin:0 auto;padding:24px">
    <h1 style="font-weight:400;font-size:22px">${subject}</h1>
    <div style="white-space:pre-wrap">${text}</div>
    ${button}
    <p style="color:#645f6e;font-size:12px;margin-top:32px">Findingfold · research others can pick up, check, and build on</p>
  </body></html>`;
}

// Deliver due messages. Without an API key the queue is kept so a later run
// (or a local test) can inspect it instead of losing the notification.
export async function deliverEmail(db, { apiKey, from, fetchImpl = fetch, now = Date.now() } = {}) {
  if (!apiKey) return { delivered: 0, pending: true };
  const rows = db.prepare(`SELECT id,recipient,subject,body,attempts FROM email_outbox
    WHERE sent_at IS NULL AND attempts<? ORDER BY created_at LIMIT 20`).all(MAX_ATTEMPTS);
  let delivered = 0;
  for (const message of rows) {
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          from, to: [message.recipient], subject: message.subject,
          text: message.body, html: render(message),
        }),
      });
      if (!response.ok) throw new Error('email_http_' + response.status);
      db.prepare('UPDATE email_outbox SET sent_at=?, attempts=attempts+1 WHERE id=?').run(now, message.id);
      delivered++;
    } catch (error) {
      db.prepare('UPDATE email_outbox SET attempts=attempts+1, last_error=? WHERE id=?')
        .run(String(error.message ?? error).slice(0, 200), message.id);
    }
  }
  // Keep the table bounded: delivered mail and exhausted retries older than a week.
  db.prepare('DELETE FROM email_outbox WHERE (sent_at IS NOT NULL OR attempts>=?) AND created_at<?')
    .run(MAX_ATTEMPTS, now - 7 * 86_400_000);
  return { delivered, pending: false };
}
