// Local end-to-end check of the Google Workspace sign-in flow against a fake
// Google endpoint. No real Google account or network access is involved.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const clientId = 'local-test-client';
const clientSecret = 'local-test-secret';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const b64url = value => Buffer.from(value).toString('base64url');

let appOrigin = '';
const claims = {
  iss: 'https://accounts.google.com', aud: clientId, sub: 'google-subject-1',
  email: 'student@college.edu', email_verified: true, name: 'Test Student',
  exp: Math.floor(Date.now() / 1000) + 300,
};
function idToken(overrides = {}) {
  const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ ...claims, ...overrides }));
  const signature = sign('RSA-SHA256', Buffer.from(header + '.' + payload), createPrivateKey(privateKey.export({ format: 'pem', type: 'pkcs8' })));
  return header + '.' + payload + '.' + b64url(signature);
}

const fakeGoogle = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/certs') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ keys: [jwk] }));
  }
  if (url.pathname === '/token' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const params = new URLSearchParams(body);
    assert.equal(params.get('client_id'), clientId);
    assert.equal(params.get('client_secret'), clientSecret);
    assert.ok(params.get('code_verifier'));
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ id_token: idToken() }));
  }
  res.writeHead(404); res.end();
});
await new Promise(resolve => fakeGoogle.listen(0, '127.0.0.1', resolve));
const googleOrigin = 'http://127.0.0.1:' + fakeGoogle.address().port;

const persist = await mkdtemp(join(tmpdir(), 'findingfold-oauth-'));
const child = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', '0',
  '--persist-to', persist,
  '--var', 'SETUP_KEY:local-setup-key-0123456789abcdef',
  '--var', 'GOOGLE_CLIENT_ID:' + clientId,
  '--var', 'GOOGLE_CLIENT_SECRET:' + clientSecret,
  '--var', 'ALLOWED_EMAIL_DOMAINS:college.edu',
  '--var', 'GOOGLE_AUTH_URL:' + googleOrigin + '/auth',
  '--var', 'GOOGLE_TOKEN_URL:' + googleOrigin + '/token',
  '--var', 'GOOGLE_KEYS_URL:' + googleOrigin + '/certs',
  '--var', 'APP_ORIGIN:'],
{ cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
let output = '';
child.stdout.on('data', chunk => { output += chunk; });
child.stderr.on('data', chunk => { output += chunk; });

try {
  appOrigin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('wrangler dev did not start:\n' + output)), 60000);
    const interval = setInterval(() => {
      const match = output.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timer); clearInterval(interval); resolve(match[1]); }
    }, 100);
  });

  // An administrator invites the college address first.
  let adminCookie = '';
  const admin = async (method, path, data, expected = 200) => {
    const headers = { accept: 'application/json', origin: appOrigin, ...(adminCookie && { cookie: adminCookie }) };
    if (data !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(appOrigin + '/api' + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) adminCookie = setCookie.split(';')[0];
    assert.equal(response.status, expected, path + ': ' + await response.clone().text());
    return response;
  };
  await admin('POST', '/auth/setup', { name: 'Admin', email: 'admin@college.edu', password: 'a-long-admin-password', setupKey: 'local-setup-key-0123456789abcdef' });
  await admin('POST', '/auth/invite', { email: 'student@college.edu' });

  // Start the OAuth flow and capture the state cookie.
  const start = await fetch(appOrigin + '/api/auth/google/start', {
    method: 'POST', headers: { origin: appOrigin, 'content-type': 'application/json' }, body: '{}',
    redirect: 'manual',
  });
  assert.equal(start.status, 200);
  const location = new URL((await start.json()).redirect);
  assert.equal(location.origin + location.pathname, googleOrigin + '/auth');
  const state = location.searchParams.get('state');
  const oauthCookie = start.headers.get('set-cookie').split(';')[0];

  const callback = await fetch(appOrigin + '/api/auth/google/callback?code=fake-code&state=' + state,
    { headers: { cookie: oauthCookie }, redirect: 'manual' });
  assert.equal(callback.status, 303);
  const sessionCookie = callback.headers.get('set-cookie').split(';')[0];
  const { user } = await callback.json();
  assert.equal(user.email, 'student@college.edu');
  assert.equal(user.role, 'member');

  // The session works for normal API access.
  const session = await fetch(appOrigin + '/api/session', { headers: { cookie: sessionCookie } });
  assert.equal((await session.json()).user.email, 'student@college.edu');

  // A second flow from a non-college domain is refused even with a valid token.
  claims.email = 'student@other.edu';
  const start2 = await fetch(appOrigin + '/api/auth/google/start', {
    method: 'POST', headers: { origin: appOrigin, 'content-type': 'application/json' }, body: '{}',
    redirect: 'manual',
  });
  const state2 = new URL((await start2.json()).redirect).searchParams.get('state');
  const cookie2 = start2.headers.get('set-cookie').split(';')[0];
  const denied = await fetch(appOrigin + '/api/auth/google/callback?code=fake-code&state=' + state2,
    { headers: { cookie: cookie2 }, redirect: 'manual' });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, 'domain_not_allowed');
  // An uninvited college address is refused while Google self-signup is off.
  // Use a distinct Google subject so it cannot match an identity linked earlier.
  claims.email = 'stranger@college.edu';
  claims.sub = 'google-subject-stranger';
  async function googleSignIn() {
    const start = await fetch(appOrigin + '/api/auth/google/start', {
      method: 'POST', headers: { origin: appOrigin, 'content-type': 'application/json' }, body: '{}',
      redirect: 'manual',
    });
    const state = new URL((await start.json()).redirect).searchParams.get('state');
    const cookie = start.headers.get('set-cookie').split(';')[0];
    return fetch(appOrigin + '/api/auth/google/callback?code=fake-code&state=' + state,
      { headers: { cookie }, redirect: 'manual' });
  }
  const stranger = await googleSignIn();
  assert.equal(stranger.status, 403);
  assert.equal((await stranger.json()).code, 'account_not_invited');

  // With Google self-signup open, an uninvited college account can join.
  await admin('POST', '/auth/signup-settings', { openSignup: false, googleSignup: true, signupDomains: 'college.edu' });
  const auto = await googleSignIn();
  assert.equal(auto.status, 303);
  const autoSession = auto.headers.get('set-cookie').split(';')[0];
  assert.equal((await auto.json()).user.email, 'stranger@college.edu');
  const autoRead = await fetch(appOrigin + '/api/session', { headers: { cookie: autoSession } });
  assert.equal((await autoRead.json()).user.email, 'stranger@college.edu');

  // A domain outside the allowed list is still refused with self-signup on.
  claims.email = 'outsider@other.edu';
  claims.sub = 'google-subject-outsider';
  const outside = await googleSignIn();
  assert.equal(outside.status, 403);
  assert.equal((await outside.json()).code, 'domain_not_allowed');

  console.log('OAuth preflight passed: college-domain sign-in, session creation, domain rejection, invitation gating and domain-restricted Google self-signup.');
} finally {
  child.kill('SIGTERM');
  await new Promise(resolve => child.once('exit', resolve));
  fakeGoogle.close();
  await rm(persist, { recursive: true, force: true });
}
