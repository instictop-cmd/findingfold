// Exercise the Cloudflare Workers entry point through `wrangler dev`: real
// workerd runtime, the Workspace Durable Object and the static assets router.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = new URL('../', import.meta.url).pathname;
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');

async function worker(t, extra = {}) {
  const persist = await mkdtemp(join(tmpdir(), 'findingfold-worker-'));
  const vars = Object.entries(extra).flatMap(([key, value]) => ['--var', key + ':' + value]);
  const child = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', '0',
    '--persist-to', persist, ...vars], { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let output = '';
  t.after(async () => {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
    await rm(persist, { recursive: true, force: true });
  });
  const origin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('wrangler dev did not start:\n' + output)), 60000);
    const read = chunk => {
      output += chunk;
      const match = output.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', code => { clearTimeout(timer); reject(new Error('wrangler dev exited ' + code + ':\n' + output)); });
  });
  return { origin, fetch: (path, init) => fetch(origin + path, init) };
}

test('The Worker serves the app shell with security headers and reports health', async t => {
  const { fetch } = await worker(t);
  const page = await fetch('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(await page.text(), /<title>Findingfold<\/title>/);
  for (const file of ['/theme.js', '/app.js', '/styles.css', '/favicon.svg', '/favicon.ico']) {
    const asset = await fetch(file);
    assert.equal(asset.status, 200, file);
    assert.ok((await asset.text()).trim().length, file);
  }
  const config = await fetch('/api/auth/config');
  assert.equal(config.status, 200);
  assert.equal((await config.json()).setupRequired, true);
  const health = await fetch('/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
});

test('Mutations require the workspace origin and a JSON body', async t => {
  const { fetch } = await worker(t);
  const appOrigin = 'https://findingfold.instictop.workers.dev';
  const missing = await fetch('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(missing.status, 403);
  assert.equal((await missing.json()).code, 'origin_required');
  const wrongType = await fetch('/api/auth/login', {
    method: 'POST', headers: { origin: appOrigin, 'content-type': 'text/plain' }, body: '{}',
  });
  assert.equal(wrongType.status, 415);
  assert.equal((await wrongType.json()).code, 'json_required');
});

test('The Google start endpoint answers the browser client with JSON, not a redirect', async t => {
  const { fetch } = await worker(t, {
    GOOGLE_CLIENT_ID: 'local-test-client', GOOGLE_CLIENT_SECRET: 'local-test-secret',
    ALLOWED_EMAIL_DOMAINS: 'srmap.edu.in',
  });
  const appOrigin = 'https://findingfold.instictop.workers.dev';
  // The browser client calls this with fetch and then navigates itself. A 3xx
  // would be followed cross-origin to Google and fail the CORS check.
  const response = await fetch('/api/auth/google/start', {
    method: 'POST', headers: { origin: appOrigin, 'content-type': 'application/json' }, body: '{}',
    redirect: 'manual',
  });
  assert.equal(response.status, 200, 'expected JSON rather than a redirect');
  const data = await response.json();
  assert.match(data.redirect, /^https:\/\/accounts\.google\.com\//);
  assert.match(response.headers.get('set-cookie') ?? '', /oauth_state/);
});
