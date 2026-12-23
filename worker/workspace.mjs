// One Durable Object instance holds the single workspace database. Requests
// are handled one at a time, so the synchronous SQLite logic from auth.mjs and
// research.mjs keeps the same serialized, transactional guarantees it has on
// the Node server.
import { DurableObject } from 'cloudflare:workers';
import { initAuth } from '../auth.mjs';
import { initResearch, handleResearch } from '../research.mjs';
import { configureWorkerCrypto } from './crypto.mjs';
import { deliverEmail, initEmail, queueEmail } from './email.mjs';
import { createGoogleAuth } from './google.mjs';
import { handleNotifications, initNotifications, notify } from './notifications.mjs';
import { openDoDb } from './do-db.mjs';
import { RequestError, checkOrigin, errorResponse, fail, jsonResponse, readBody, requestBodyLimit, securityHeaders } from './http.mjs';

export class Workspace extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.db = openDoDb(ctx.storage);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      configureWorkerCrypto();
      initResearch(this.db);
      initEmail(this.db);
      initNotifications(this.db);
      this.db.exec(`CREATE TABLE IF NOT EXISTS oauth_identities (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('google')),
        subject TEXT NOT NULL,
        email TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (provider, subject)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS oauth_user ON oauth_identities(user_id);
      -- Single-use emailed password reset tokens (only their digest is stored).
      CREATE TABLE IF NOT EXISTS password_resets (
        digest TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS password_reset_expiry ON password_resets(expires_at);`);
      const setupKey = env.SETUP_KEY || '';
      this.auth = initAuth(this.db, {
        secure: !!env.APP_ORIGIN?.startsWith('https:'), setupKey, limit: () => {},
        onInvitation: (email, secret, inviter) => {
          const origin = env.APP_ORIGIN || '';
          queueEmail(this.db, {
            recipient: email,
            subject: 'You are invited to Findingfold',
            body: `${inviter.name} invited you to the college research workspace.\n\nJoin with your college Google account at ${origin}/#/register\n\nInvitation code: ${secret}\n\nThe code expires in 48 hours.`,
          });
        },
        google: createGoogleAuth({
          db: this.db,
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          allowedDomains: (env.ALLOWED_EMAIL_DOMAINS || '').split(','),
          createSession: (...args) => this.auth.onSessionCreated(...args),
          endpoints: env.GOOGLE_AUTH_URL ? {
            auth: env.GOOGLE_AUTH_URL, token: env.GOOGLE_TOKEN_URL, keys: env.GOOGLE_KEYS_URL,
          } : undefined,
          publicUser: ({ id, name, email, role }) => ({ id, name, email, role }),
        }),
      });
    });
  }

  // Called by the scheduled Worker handler; the outbox lives in this object.
  async deliverQueuedEmail() {
    await this.ready;
    return deliverEmail(this.db, {
      apiKey: this.env.RESEND_API_KEY,
      from: this.env.MAIL_FROM || 'Findingfold <no-reply@example.org>',
    });
  }

  async requestPasswordReset(input) {
    const email = String(input.email ?? '').trim().toLowerCase();
    if (!email || email.length > 254 || !email.includes('@')) fail(400, 'Enter your account email.', 'invalid_email');
    const account = this.db.prepare('SELECT id FROM users WHERE email=?').get(email);
    // Always answer the same way so this endpoint does not reveal accounts.
    if (account) {
      const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
        .then(bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join(''));
      this.db.transactionSync(() => {
        this.db.prepare('DELETE FROM password_resets WHERE expires_at<=?').run(Date.now());
        this.db.prepare('INSERT INTO password_resets(digest,user_id,expires_at) VALUES(?,?,?)')
          .run(digest, account.id, Date.now() + 30 * 60_000);
        queueEmail(this.db, {
          recipient: email,
          subject: 'Reset your Findingfold password',
          body: `A password reset was requested for your account.\n\nOpen this link within 30 minutes:\n${this.env.APP_ORIGIN || ''}/#/reset?token=${secret}\n\nIf you did not ask for this, ignore this message.`,
        });
      });
    }
    return { ok: true };
  }

  async confirmPasswordReset(input) {
    const token = typeof input.token === 'string' ? input.token : '';
    const password = typeof input.password === 'string' ? input.password : '';
    const length = [...password].length;
    if (!token || length < 12 || length > 128 || !password.trim() || /[\0\r\n]/.test(password)) {
      fail(400, 'Choose a password of 12 to 128 characters.', 'invalid_password');
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
      .then(bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join(''));
    const row = this.db.prepare('SELECT user_id FROM password_resets WHERE digest=? AND used_at IS NULL AND expires_at>?')
      .get(digest, Date.now());
    if (!row) fail(400, 'This reset link is invalid or has expired.', 'invalid_reset');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await this.derivePassword(password, salt);
    this.db.transactionSync(() => {
      const changed = this.db.prepare('UPDATE users SET salt=?, password_hash=? WHERE id=?').run(salt, hash, row.user_id);
      if (changed.changes !== 1) fail(400, 'This reset link is no longer usable.', 'invalid_reset');
      this.db.prepare('UPDATE password_resets SET used_at=? WHERE digest=?').run(Date.now(), digest);
      this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.user_id);
    });
    return { ok: true };
  }

  async derivePassword(password, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
    return new Uint8Array(bits);
  }

  async fetch(request) {
    const headers = securityHeaders(new Headers(), new URL(request.url).protocol === 'https:');
    try {
      await this.ready;
      const url = new URL(request.url);
      const origin = this.env.APP_ORIGIN ? new URL(this.env.APP_ORIGIN) : null;
      const db = this.db;
      let response;
      function json(data, status = 200) {
        response = jsonResponse(data, status, headers);
        return true;
      }
      const failWith = (status, message, code) => fail(status, message, code);
      if (!['GET', 'HEAD'].includes(request.method) && !url.pathname.startsWith('/api/')) {
        failWith(404, 'Not found.', 'not_found');
      }
      if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD'].includes(request.method)) {
        failWith(405, 'Unsupported method.', 'method_not_allowed');
      }
      if (url.pathname === '/api/auth/config' && request.method === 'GET') {
        const openSignup = db.prepare("SELECT value FROM workspace_settings WHERE key='open_signup'").get()?.value === '1';
        const signupDomains = (db.prepare("SELECT value FROM workspace_settings WHERE key='signup_domains'").get()?.value || '')
          .split(',').map(value => value.trim()).filter(Boolean);
        json({ google: Boolean(this.env.GOOGLE_CLIENT_ID), setupRequired: !db.prepare('SELECT 1 FROM users LIMIT 1').get(),
          openSignup, signupDomains });
        return response;
      }
      if (url.pathname === '/api/health' && request.method === 'GET') {
        // A fresh workspace has no rows yet; only a missing table is unhealthy.
        db.prepare('SELECT 1 FROM users LIMIT 1').get();
        json({ ok: true });
        return response;
      }
      let input;
      if (!['GET', 'HEAD'].includes(request.method)) {
        checkOrigin(request, origin?.origin);
        input = await readBody(request, requestBodyLimit(url, request.method));
      }
      // Session keys use Web Crypto, so lookup is asynchronous here.
      const user = await this.auth.lookup(request);
      const res = { headers: new Headers() };
      const notifyAccount = notify;
      const notifyEvent = user && (event => {
        if (event.kind === 'contribution') {
          const owner = db.prepare(`SELECT m.user_id AS id FROM snapshots s
            JOIN project_members m ON m.project_id=s.project_id AND m.role='owner' WHERE s.id=?`).get(event.snapshotId);
          if (owner) notifyAccount(db, {

            userId: owner.id, kind: 'contribution',
            body: `${user.name} sent a private contribution on one of your releases.`,
            href: '#/desk', email: true, origin: origin?.origin ?? '',
          });
        }
        if (event.kind === 'decision') {
          const author = db.prepare('SELECT author_id AS id FROM proposals WHERE id=?').get(event.proposalId);
          if (author) notifyAccount(db, {
            userId: author.id, kind: 'decision',
            body: `${user.name} ${event.status} your contribution: ${event.decision}`,
            href: '#/contributions', email: true, origin: origin?.origin ?? '',
          });
        }
      });
      const ctx = { db, req: request, res, url, user, json, body: async () => input, fail: failWith, notify: notifyEvent };
      if (url.pathname === '/api/auth/password-reset/request' && request.method === 'POST') {
        const reset = await this.requestPasswordReset(input);
        json(reset);
        return response;
      }
      if (url.pathname === '/api/auth/password-reset/confirm' && request.method === 'POST') {
        const confirmed = await this.confirmPasswordReset(input);
        json(confirmed);
        return response;
      }
      const handled = (await this.auth.handle(ctx)) ||
        handleNotifications(ctx) ||
        (await handleResearch(ctx));
      if (handled) {
        res.headers.forEach((value, key) => { if (key === 'set-cookie' || !headers.has(key)) response.headers.set(key, value); });
        return response;
      }
      failWith(404, 'Not found.', 'not_found');
    } catch (error) {
      return errorResponse(error, headers);
    }
  }
}

export { RequestError };
