// One Durable Object instance holds the single workspace database. Requests
// are handled one at a time, so the synchronous SQLite logic from auth.mjs and
// research.mjs keeps the same serialized, transactional guarantees it has on
// the Node server.
import { DurableObject } from 'cloudflare:workers';
import { requestPasswordReset, confirmPasswordReset } from './recovery.mjs';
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
      this.emailRecovery = Boolean(env.APP_ORIGIN && env.RESEND_API_KEY && env.MAIL_FROM);
      this.auth = initAuth(this.db, {
        emailRecovery: this.emailRecovery,
        secure: !!env.APP_ORIGIN?.startsWith('https:'), setupKey, limit: () => {},
        onInvitation: (email, secret, inviter) => {
          const origin = env.APP_ORIGIN || '';
          queueEmail(this.db, {
            recipient: email,
            subject: 'You are invited to Findingfold',
            body: `${inviter.name} invited you to the college research workspace.\n\nSign in at ${origin}/#/signin or use your invitation at ${origin}/#/register\n\nInvitation code: ${secret}\n\nThe code expires in 48 hours.`,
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
        if (!this.emailRecovery) fail(503, 'Email recovery is unavailable. Contact your workspace administrator.');
        const reset = await requestPasswordReset(db, origin.origin, input);
        json(reset);
        return response;
      }
      if (url.pathname === '/api/auth/password-reset/confirm' && request.method === 'POST') {
        const confirmed = await confirmPasswordReset(db, input);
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
