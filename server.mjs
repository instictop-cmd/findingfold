import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initAuth } from './auth.mjs';
import { initResearch, handleResearch } from './research.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
// Legacy database filename retained so existing local installs keep using their data.
const dbPath = process.env.DB_PATH || join(import.meta.dirname, 'data', 'open-margin.sqlite');
const setupKey = process.env.SETUP_KEY || '';
const production = process.env.NODE_ENV === 'production';
const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN) : null;
const external = production || !localHosts.has(host) ||
  (origin && !localHosts.has(origin.hostname.replace(/[\[\]]/g, '')));
if (!Number.isInteger(port) || port < 0 || port > 65535 || (production && !port)) {
  throw new Error('Invalid PORT.');
}
if (origin && (!['http:', 'https:'].includes(origin.protocol) || origin.username ||
    origin.password || origin.pathname !== '/' || origin.search || origin.hash)) {
  throw new Error('APP_ORIGIN must be a single origin without a path or credentials.');
}
if (external && origin?.protocol !== 'https:') {
  throw new Error('Set an HTTPS APP_ORIGIN for production or non-loopback hosting.');
}
if (external && setupKey.trim().length < 32) {
  throw new Error('Set a random SETUP_KEY of at least 32 characters before hosting.');
}
const secure = origin?.protocol === 'https:';

// New database, WAL and journal files must not be world-readable.
process.umask(0o077);
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');

class RequestError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function fail(status, message, code = 'request_error') {
  throw new RequestError(status, message, code);
}

// Hold only bounded, short-lived counters. Deliberately ignore client-supplied
// forwarding headers. The TLS proxy should also limit requests at its edge.
const windows = new Map();
function limit(key, maximum, duration) {
  const now = Date.now();
  let bucket = windows.get(key);
  if (!bucket || bucket.until <= now) {
    if (!bucket && windows.size >= 20_000) fail(429, 'Too many requests. Try again soon.', 'rate_limited');
    bucket = { count: 0, until: now + duration };
    windows.set(key, bucket);
  }
  if (++bucket.count > maximum) {
    const error = new RequestError(429, 'Too many requests. Please try again later.', 'rate_limited');
    error.retryAfter = Math.ceil((bucket.until - now) / 1000);
    throw error;
  }
}
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of windows) if (entry.until <= now) windows.delete(key);
}, 60_000).unref();
const auth = initAuth(db, { secure, setupKey, limit });
initResearch(db);

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/favicon.ico', ['favicon.svg', 'image/svg+xml']],
  ['/theme.js', ['theme.js', 'text/javascript']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);
const policies = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
  "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'",
  "form-action 'self'", "frame-ancestors 'none'",
];
function headers(res) {
  res.setHeader('Content-Security-Policy', policies.join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  // Retain same-origin POST attribution; send no referrer to external sources.
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cache-Control', 'no-store');
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

function checkOrigin(req) {
  const supplied = req.headers.origin;
  const expected = origin?.origin ?? 'http://' + req.headers.host;
  if (supplied !== expected || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    fail(403, 'Use this workspace’s own address to make changes.', 'origin_required');
  }
}
async function readBody(req, sizeLimit = 256 * 1024) {
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(req.headers['content-type'] ?? '') ||
      (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) {
    fail(415, 'Send an application/json request.', 'json_required');
  }
  const tooLarge = () => fail(413, 'The request is too large.', 'body_too_large');
  if (Number(req.headers['content-length'] ?? 0) > sizeLimit) tooLarge();
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > sizeLimit) tooLarge();
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
  } catch {
    fail(400, 'Enter a valid JSON object.', 'invalid_json');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    fail(400, 'Enter a valid JSON object.', 'invalid_json');
  }
  return data;
}

async function serve(req, res) {
  headers(res);
  function json(data, status = 200) {
    const bytes = Buffer.from(JSON.stringify(data));
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.length });
    res.end(bytes);
    return true;
  }
  try {
    if (!origin && !devHosts.has(req.headers.host)) fail(403, 'Use the local workspace address.', 'invalid_host');
    if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
      fail(400, 'Invalid request path.', 'invalid_path');
    }
    const url = new URL(req.url, origin ?? 'http://localhost');
    const file = files.get(url.pathname);
    if (file) {
      if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Use GET.', 'method_not_allowed');
      const bytes = await readFile(join(import.meta.dirname, 'public', file[0]));
      res.writeHead(200, {
        'Content-Type': file[1] + '; charset=utf-8',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-cache',
      });
      return res.end(req.method === 'HEAD' ? undefined : bytes);
    }
    if (!url.pathname.startsWith('/api/')) fail(404, 'Not found.', 'not_found');
    if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      fail(405, 'Unsupported method.', 'method_not_allowed');
    }
    if (url.pathname === '/api/health' && req.method === 'GET') {
      db.prepare('SELECT 1 FROM users LIMIT 1').get();
      return json({ ok: true });
    }
    const peer = req.socket.remoteAddress;
    limit('api:' + peer, 1200, 60_000);
    let input;
    if (req.method !== 'GET') {
      checkOrigin(req);
      limit('write:' + peer, 240, 60_000);
      if (url.pathname.startsWith('/api/auth/')) limit('auth:' + peer, 60, 60_000);
      const upload = req.method === 'POST' && /^\/api\/projects\/[^/]+\/evidence$/u.test(url.pathname);
      input = await readBody(req, upload ? 8 * 1024 * 1024 : undefined);
    }
    const ctx = { db, req, res, url, user: await auth.lookup(req), json, body: async () => input, fail };
    if (await auth.handle(ctx)) return;
    if (await handleResearch(ctx)) return;
    fail(404, 'Not found.', 'not_found');
  } catch (error) {
    if (res.headersSent || res.destroyed) return res.destroy();
    if (!req.complete) {
      res.setHeader('Connection', 'close');
      req.resume();
    }
    if (error instanceof RequestError) {
      if (error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
      return json({ error: error.message, code: error.code }, error.status);
    }
    // Avoid logging passwords, invite links, researcher data, or SQL parameters.
    console.error('Request failed:', error.code ?? error.name);
    return json({ error: 'The workspace could not complete this request.', code: 'internal_error' }, 500);
  }
}

const devHosts = new Set();
const server = createServer({
  requestTimeout: 30_000, headersTimeout: 10_000, keepAliveTimeout: 5_000,
  connectionsCheckingInterval: 5_000, maxHeaderSize: 16_384,
}, serve);
server.maxConnections = 512;
server.maxRequestsPerSocket = 1000;
server.listen(port, host, () => {
  const bound = server.address().port;
  const suffix = bound === 80 ? '' : ':' + bound;
  for (const name of ['localhost', '127.0.0.1', '[::1]']) devHosts.add(name + suffix);
  const address = 'http://' + (host === '::1' ? '[::1]' : host) + suffix;
  console.log('Findingfold listening on ' + (origin?.origin ?? address));
});
function shutdown() {
  server.close(() => db.close());
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
