import { queueEmail } from './email.mjs';
import { fail } from './http.mjs';
import { changePasswordWithToken } from '../auth.mjs';

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
async function digest(token) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
}

export async function requestPasswordReset(db, origin, input) {
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !email.includes('@')) fail(400, 'Enter your account email.', 'invalid_email');
  const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  const key = await digest(secret);
  db.transactionSync(() => {
    const now = Date.now();
    db.prepare('DELETE FROM password_resets WHERE expires_at<=?').run(now);
    const account = db.prepare('SELECT id FROM users WHERE email=?').get(email);
    if (!account) return;
    // Bound outstanding messages without cancelling a link already in transit.
    const pending = db.prepare('SELECT COUNT(*) AS count, MAX(expires_at) AS latest FROM password_resets WHERE user_id=?').get(account.id);
    if (pending.count >= 3 || pending.latest > now + 29 * 60_000) return;
    db.prepare('INSERT INTO password_resets(digest,user_id,expires_at) VALUES(?,?,?)')
      .run(key, account.id, now + 30 * 60_000);
    queueEmail(db, {
      recipient: email,
      subject: 'Reset your Findingfold password',
      body: `Open this link within 30 minutes to choose a new Findingfold password.\n\n${origin}/#/reset?token=${secret}\n\nIf you did not request this, ignore this message.`,
    });
  });
  return { ok: true };
}

export async function confirmPasswordReset(db, input) {
  if (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token))
    fail(400, 'This reset link is invalid or has expired.', 'invalid_reset');
  return changePasswordWithToken(db, await digest(input.token), input.password, fail);
}
