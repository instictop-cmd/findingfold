// Non-destructive production-mode check. The disposable test proxy is not a
// production configuration and its self-signed certificate is trusted here only.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request as upstreamRequest } from 'node:http';
import { createServer, request as httpsRequest } from 'node:https';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as pause } from 'node:timers/promises';

const host = '127.0.0.1';
const root = new URL('../', import.meta.url);
const random = () => randomBytes(32).toString('hex');
const setupKey = random();
const admin = { name: 'Fixture Administrator', email: 'admin@example.test', password: random() };
const peer = { name: 'Fixture Researcher', email: 'member@example.test', password: random() };
const pending = { name: 'Fixture Pending', email: 'pending@example.test', password: random() };
const dir = await mkdtemp(join(tmpdir(), 'findingfold-preflight-'));
const live = join(dir, 'live.sqlite');
const restored = join(dir, 'restored.sqlite');
const snapshot = join(dir, 'backup.sqlite');
process.umask(0o077);

let app, proxy, origin, cert, upstreamPort;

async function listen(server) {
  server.listen(0, host);
  await once(server, 'listening');
  return server.address().port;
}
const close = server => new Promise((resolve, reject) =>
  server.close(error => error ? reject(error) : resolve()));

function relevantHeaders(headers) {
  const excluded = new Set(['connection', 'keep-alive', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
  for (const token of headers.connection?.split(',') || []) excluded.add(token.trim().toLowerCase());
  return Object.fromEntries(Object.entries(headers).filter(([key]) => !excluded.has(key)));
}
function forward(req, res) {
  const upstream = upstreamRequest({
    hostname: host, port: upstreamPort, path: req.url,
    method: req.method, headers: relevantHeaders(req.headers), agent: false,
    signal: AbortSignal.timeout(5000),
  }, response => {
    res.writeHead(response.statusCode, relevantHeaders(response.headers));
    response.on('error', () => res.destroy());
    response.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end('{"error":"Upstream unavailable"}');
  });
  req.on('error', () => upstream.destroy());
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}
function client() {
  let cookie = '';
  return (path, data, { expected = 200, method = data === undefined ? 'GET' : 'POST',
    from = origin } = {}) => new Promise((resolve, reject) => {
    const body = data === undefined ? undefined : JSON.stringify(data);
    const headers = { Accept: 'application/json' };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) {
      headers.Origin = from;
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = httpsRequest(origin + '/api' + path, {
      method, headers, ca: cert, rejectUnauthorized: true, agent: false,
      signal: AbortSignal.timeout(5000),
    }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        assert.equal(response.statusCode, expected, method + ' ' + path);
        assert.ok(response.headers['strict-transport-security']?.startsWith('max-age='), 'HSTS required');
        assert.ok(response.headers['cache-control']?.includes('no-store'), 'Private responses must not cache');
        const session = response.headers['set-cookie']?.[0];
        if (session) {
          // Legacy cookie name is intentional and kept stable across the rebrand.
          assert.ok(session.startsWith('__Host-margin='), 'Expected __Host- session cookie');
          const attributes = session.split(';').slice(1).map(item => item.trim().toLowerCase());
          for (const expected of ['secure', 'httponly', 'samesite=lax', 'path=/']) {
            assert.ok(attributes.includes(expected), 'Missing cookie attribute: ' + expected);
          }
          assert.ok(!attributes.some(item => item.startsWith('domain=')), 'Cookie must be host-only');
          cookie = session.split(';')[0];
        }
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) { reject(error); }
    });
    req.once('error', reject);
    req.end(body);
  });
}
async function start(dbPath) {
  const probe = createTcpServer();
  upstreamPort = await listen(probe);
  await close(probe);
  // Do not inherit a real workspace origin, key or database configuration.
  app = spawn(process.execPath, ['server.mjs'], { cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { NODE_ENV: 'production', HOST: host, PORT: String(upstreamPort),
      DB_PATH: dbPath, APP_ORIGIN: origin, SETUP_KEY: setupKey },
  });
  await once(app, 'spawn');
  const health = client();
  for (let count = 0; count < 100; count++) {
    if (app.exitCode !== null || app.signalCode !== null) throw new Error('App did not start.');
    try {
      if ((await health('/health')).ok === true) return;
    } catch (error) {
      if (error.actual !== 502) throw error;
    }
    await pause(60);
  }
  throw new Error('Production health timed out.');
}
async function stop() {
  if (!app || app.pid === undefined || app.exitCode !== null || app.signalCode !== null) return;
  const done = once(app, 'exit');
  app.kill('SIGTERM');
  const timer = setTimeout(() => app.kill('SIGKILL'), 5000);
  try {
    const [code, signal] = await done;
    assert.equal(code, 0, 'App did not shut down cleanly: ' + signal);
  } finally { clearTimeout(timer); }
}
async function copyDatabase(mode) {
  const backup = mode === 'save';
  const child = spawn(process.execPath, ['scripts/backup.mjs', ...(backup ? [] : ['--restore']), '-'], {
    cwd: root, env: { DB_PATH: backup ? live : restored },
    stdio: [backup ? 'ignore' : 'pipe', backup ? 'pipe' : 'ignore', 'inherit'],
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
  try {
    const [[code]] = await Promise.all([
      once(child, 'close'),
      backup
        ? pipeline(child.stdout, createWriteStream(snapshot, { flags: 'wx', mode: 0o600 }))
        : pipeline(createReadStream(snapshot), child.stdin),
    ]);
    assert.equal(code, 0, 'Could not ' + (backup ? 'save' : 'restore') + ' the snapshot');
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}
try {
  const keyPath = join(dir, 'local-key.pem');
  const certPath = join(dir, 'local-certificate.pem');
  const openssl = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048',
    '-nodes', '-days', '1', '-subj', '/CN=Findingfold local preflight',
    '-addext', 'subjectAltName=IP:' + host, '-keyout', keyPath, '-out', certPath],
  { stdio: 'ignore', timeout: 10000 });
  if (openssl.error || openssl.status !== 0) {
    throw new Error('Could not generate a disposable certificate. Install OpenSSL with req -addext support.');
  }
  cert = await readFile(certPath);
  proxy = createServer({ key: await readFile(keyPath), cert }, forward);
  origin = 'https://' + host + ':' + await listen(proxy);
  const owner = client(), researcher = client(), visitor = client();

  await start(live);
  assert.equal((await visitor('/session')).setupRequired, true);
  await owner('/auth/setup', { ...admin, setupKey }, { from: 'https://unrelated.example.test', expected: 403 });
  await owner('/auth/setup', { ...admin, setupKey });
  const { token } = await owner('/auth/invite', { email: peer.email });
  assert.ok(token, 'Invitation not issued');
  await researcher('/auth/register', { ...peer, email: pending.email, token }, { expected: 403 });
  await researcher('/auth/register', { ...peer, token });
  await visitor('/auth/register', { ...peer, token }, { expected: 403 });
  const { project } = await owner('/projects', {
    title: 'Preflight draft', question: 'Does the preflight preserve the first draft?',
  }, { expected: 201 });
  const path = '/projects/' + project.id;
  const { document } = await owner(path + '/documents', {
    title: 'Synthetic method', body: 'First method',
  }, { expected: 201 });
  await researcher(path, undefined, { expected: 404 });
  const pendingInvite = await owner('/auth/invite', { email: pending.email });

  await stop();
  await start(live);
  assert.equal((await owner('/session')).user?.role, 'admin');
  assert.equal((await owner(path)).documents[0].revision, 1);
  await copyDatabase('save'); // Streaming backup with the live SQLite process running.
  await owner(path + '/documents/' + document.id, {
    body: 'Second method', baseRevision: 1,
  }, { method: 'PATCH' });
  assert.equal((await owner(path)).documents[0].revision, 2);

  await stop();
  await copyDatabase('restore');
  await start(restored);
  assert.deepEqual(await owner('/session'), { user: null, setupRequired: false });
  await visitor('/auth/register', { ...pending, token: pendingInvite.token }, { expected: 403 });
  await owner('/auth/login', { email: admin.email, password: admin.password });
  const draft = (await owner(path)).documents[0];
  assert.equal(draft.revision, 1);
  assert.equal(draft.body, 'First method');
  console.log('Preflight passed: local production HTTPS, HSTS, secure cookies, origin checks, setup, one-use invites, restart, live backup and credential-safe restore.');
} finally {
  try { await stop(); }
  finally {
    try { if (proxy?.listening) await close(proxy); }
    finally { await rm(dir, { recursive: true, force: true }); }
  }
}
