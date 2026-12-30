// Exercise the shipped HTTP entry point, never a developer's running app or database.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const admin = { name: 'Riya Das', email: 'riya@example.test', password: randomUUID() };
const peer = { name: 'Kim Lee', email: 'kim@example.test', password: randomUUID() };
const study = {
  title: 'Campus microclimates',
  question: 'Does shade change the temperature on the walk to class?',
  description: 'Unpublished field notes from the east path.',
};

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'findingfold-test-'));
  const setupKey = randomUUID();
  const env = {
    NODE_ENV: 'test', PORT: '0', HOST: '127.0.0.1',
    SETUP_KEY: setupKey, DB_PATH: join(dir, 'lab.sqlite'),
  };
  let server, origin;
  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const exited = once(server, 'exit');
    server.kill('SIGTERM');
    const timer = setTimeout(() => server.kill('SIGKILL'), 3500);
    try { await exited; } finally { clearTimeout(timer); }
  }
  async function start(dbPath = env.DB_PATH) {
    env.DB_PATH = dbPath;
    server = spawn(process.execPath, ['server.mjs'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    origin = await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(Error('Startup timed out: ' + output)), 10000);
      server.once('error', error => {
        clearTimeout(deadline);
        reject(error);
      });
      server.once('exit', () => {
        clearTimeout(deadline);
        reject(Error('Server exited before listening: ' + output));
      });
      server.stderr.on('data', chunk => { output += chunk; });
      server.stdout.on('data', chunk => {
        output += chunk;
        const address = output.match(/Findingfold listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
        if (address) {
          clearTimeout(deadline);
          resolve(address[1]);
        }
      });
    });
    const health = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(5000) });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
  }
  t.after(async () => {
    try { await stop(); } finally { await rm(dir, { recursive: true, force: true }); }
  });
  await start();

  function run(script, args, { dbPath = env.DB_PATH, input, status = 0 } = {}) {
    const result = spawnSync(process.execPath, ['scripts/' + script + '.mjs', ...args], {
      cwd: root, env: { DB_PATH: dbPath }, encoding: 'utf8', input, timeout: 10000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
  }

  // Each client keeps its own browser-like session. Every write uses the app's JSON contract.
  function client() {
    let cookie = '';
    async function request(method, path, data, expected = 200) {
      const headers = { accept: 'application/json', ...(cookie && { cookie }) };
      if (method !== 'GET') Object.assign(headers, { origin, 'content-type': 'application/json' });
      const response = await fetch(origin + '/api' + path, {
        method, headers, body: JSON.stringify(data), signal: AbortSignal.timeout(10000),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) {
        assert.match(setCookie, /; HttpOnly/i);
        assert.match(setCookie, /; SameSite=(?:Lax|Strict)/i);
        cookie = setCookie.split(';')[0];
      }
      assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
      assert.match(response.headers.get('cache-control') ?? '', /no-store/i);
      const payload = await response.json();
      const allowed = Array.isArray(expected) ? expected : [expected];
      assert.ok(allowed.includes(response.status),
        method + ' ' + path + ': expected ' + allowed.join(' or ') + ', got ' + response.status +
        (response.ok ? '' : ' ' + JSON.stringify(payload)));
      return Array.isArray(expected) ? { status: response.status, ...payload } : payload;
    }
    return {
      get: (path, status) => request('GET', path, undefined, status),
      post: (path, data, status) => request('POST', path, data, status),
      patch: (path, data, status) => request('PATCH', path, data, status),
      del: (path, status) => request('DELETE', path, {}, status),
    };
  }
  return { client, setupKey, url: path => origin + path, dir, run, start, stop };
}

async function workspace(t) {
  const app = await fixture(t);
  const owner = app.client();
  await owner.post('/auth/setup', { ...admin, setupKey: app.setupKey });
  const { project } = await owner.post('/projects', study, 201);
  const path = '/projects/' + project.id;
  async function invite(role, identity = peer) {
    const { token } = await owner.post('/auth/invite', { email: identity.email });
    const collaborator = app.client();
    const { user } = await collaborator.post('/auth/register', { ...identity, token });
    if (role) await owner.post(path + '/members', { email: user.email, role }, 201);
    return { collaborator, user };
  }
  return { ...app, owner, project, path, invite };
}

// Fill a throwaway room near a normal-use quota without generating bulk HTTP traffic.
function seedNotebook(dir, projectId, authorId, documents) {
  const db = new DatabaseSync(join(dir, 'lab.sqlite'));
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    const add = db.prepare('INSERT INTO documents (id,project_id,revision,created_at) VALUES (?,?,1,?)');
    const first = db.prepare(`INSERT INTO document_revisions
      (document_id,revision,title,body,summary,author_id,created_at) VALUES (?,1,?,?,'Initial version',?,?)`);
    for (const { title, body } of documents) {
      const id = randomUUID(), at = new Date().toISOString();
      add.run(id, projectId, at);
      first.run(id, title, body, authorId, at);
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

test('Production requires an HTTPS origin and a bootstrap key before startup', () => {
  const base = { NODE_ENV: 'production', HOST: '127.0.0.1', DB_PATH: ':memory:', PORT: '3000' };
  for (const [origin, missing] of [['http://127.0.0.1', /APP_ORIGIN/], ['https://example.test', /SETUP_KEY/]]) {
    const result = spawnSync(process.execPath, ['server.mjs'], {
      cwd: root, env: { ...base, APP_ORIGIN: origin }, encoding: 'utf8', timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, missing);
  }
});

test('The app shell serves the local JS and CSS with appropriate content types', async t => {
  const { url } = await fixture(t);
  const page = await fetch(url('/'));
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const html = await page.text();
  assert.match(html, /<title>Findingfold<\/title>/);
  assert.match(html, /<span>Findingfold<\/span>/);
  for (const [file, type] of [['/theme.js', 'text/javascript'], ['/app.js', 'text/javascript'], ['/styles.css', 'text/css'], ['/favicon.svg', 'image/svg+xml']]) {
    assert.ok(html.includes('"' + file + '"'));
    const asset = await fetch(url(file));
    assert.equal(asset.status, 200, file);
    assert.equal(asset.headers.get('content-type').split(';')[0], type);
    assert.ok((await asset.text()).trim().length);
  }
});

test('The local browser client can read auth config with GET', async t => {
  const { url } = await fixture(t);
  const response = await fetch(url('/api/auth/config'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { google: false, setupRequired: true, openSignup: false, googleSignup: false, libraryPrivate: false, signupDomains: [] });
});

test('Admins can manage open signup, the full user list, and public policies', async t => {
  const { owner, client, invite } = await workspace(t);
  const guest = client();
  await guest.post('/auth/register', { name: 'Open Student', email: 'student@srmap.edu.in', password: randomUUID() }, 403);
  assert.equal((await guest.get('/auth/config')).openSignup, false);
  const { collaborator: member } = await invite('editor');
  await member.get('/admin/dashboard', 403);
  await guest.get('/admin/dashboard', 401);
  const initial = await owner.get('/admin/dashboard');
  assert.equal(initial.users.length, 2);
  assert.equal(initial.users.filter(user => user.role === 'admin').length, 1);
  assert.ok(initial.users.every(user => typeof user.suspended === 'boolean' && typeof user.projectCount === 'number'));
  assert.equal(initial.settings.openSignup, false);
  assert.equal(initial.settings.googleSignup, false);

  await member.post('/auth/signup-settings', { openSignup: true, signupDomains: 'srmap.edu.in' }, 403);
  await owner.post('/auth/signup-settings', { openSignup: true, googleSignup: true, signupDomains: '@srmap.edu.in, students.srmap.edu.in' });
  const config = await guest.get('/auth/config');
  assert.equal(config.openSignup, true);
  assert.equal(config.googleSignup, true);
  assert.equal((await owner.get('/admin/dashboard')).settings.googleSignup, true);
  await owner.post('/auth/signup-settings', { openSignup: true, googleSignup: false, signupDomains: '@srmap.edu.in, students.srmap.edu.in' });
  assert.equal((await guest.get('/auth/config')).googleSignup, false);
  await owner.post('/auth/signup-settings', { openSignup: true, signupDomains: '@srmap.edu.in, students.srmap.edu.in' });
  assert.deepEqual(config.signupDomains, ['srmap.edu.in', 'students.srmap.edu.in']);
  await guest.post('/auth/register', { name: 'Outside', email: 'person@example.test', password: randomUUID() }, 403);
  const openStudent = { name: 'Open Student', email: 'student@srmap.edu.in', password: randomUUID() };
  const { user: student } = await guest.post('/auth/register', openStudent);
  assert.equal(student.role, 'member');
  await client().post('/auth/register', { ...openStudent, name: 'Duplicate' }, 409);
  const dashboard = await owner.get('/admin/dashboard');
  assert.equal(dashboard.users.length, 3);
  const row = dashboard.users.find(user => user.email === 'student@srmap.edu.in');
  assert.equal(row.suspended, false);
  assert.equal(row.projectCount, 0);
  await owner.post('/auth/suspend', { email: openStudent.email });
  assert.equal((await owner.get('/admin/dashboard')).users.find(user => user.email === openStudent.email).suspended, true);
  await owner.post('/auth/reactivate', { email: openStudent.email });
  await owner.post('/auth/signup-settings', { openSignup: false, googleSignup: false, signupDomains: '' });
  await client().post('/auth/register', { name: 'Late', email: 'late@srmap.edu.in', password: randomUUID() }, 403);

  const defaults = await guest.get('/workspace-policy');
  assert.equal(defaults.policy.operator, 'SRM AP research workspace');
  assert.equal(defaults.policy.contactEmail, '');
  assert.equal(defaults.policy.retentionDays, 365);
  await member.post('/auth/policy-settings', { operator: 'X', contactEmail: '', retentionDays: 90 }, 403);
  await owner.post('/auth/policy-settings', { operator: 'SRM AP Research Lab', contactEmail: 'research@srmap.edu.in', retentionDays: 180 });
  const updated = await guest.get('/workspace-policy');
  assert.equal(updated.policy.operator, 'SRM AP Research Lab');
  assert.equal(updated.policy.contactEmail, 'research@srmap.edu.in');
  assert.equal(updated.policy.retentionDays, 180);
  assert.ok(updated.policy.updatedAt);
  await owner.post('/auth/policy-settings', { operator: '', contactEmail: '', retentionDays: 180 }, 400);
  await owner.post('/auth/policy-settings', { operator: 'Lab', contactEmail: 'not-an-email', retentionDays: 180 }, 400);
  await owner.post('/auth/policy-settings', { operator: 'Lab', contactEmail: '', retentionDays: 5 }, 400);
});

test('An admin can require sign-in to browse the public library', async t => {
  const { owner, client, path } = await workspace(t);
  const { document } = await owner.post(path + '/documents', { title: 'Public note', body: 'Readable.' }, 201);
  const { snapshot } = await owner.post(path + '/snapshots', {
    title: 'Open edition', documentIds: [document.id], documentRevisions: { [document.id]: 1 }, confirmPublic: true,
  }, 201);
  const visitor = client();
  assert.equal((await visitor.get('/snapshots')).snapshots[0].id, snapshot.id);
  assert.equal((await visitor.get('/snapshots/' + snapshot.id)).snapshot.title, 'Open edition');

  await owner.post('/auth/signup-settings', { openSignup: false, libraryPrivate: true, signupDomains: '' });
  assert.equal((await visitor.get('/auth/config')).libraryPrivate, true);
  const denied = await visitor.get('/snapshots', 401);
  assert.equal(denied.code, 'signin_required');
  await visitor.get('/snapshots/' + snapshot.id, 401);
  const signedIn = await owner.get('/snapshots/' + snapshot.id);
  assert.equal(signedIn.snapshot.title, 'Open edition');
  assert.equal((await owner.get('/snapshots')).snapshots.length, 1);

  await owner.post('/auth/signup-settings', { openSignup: false, libraryPrivate: false, signupDomains: '' });
  assert.equal((await visitor.get('/snapshots')).snapshots[0].id, snapshot.id);
});

test('Uploaded evidence files stay private and follow releases', async t => {
  const { owner, path, invite, client } = await workspace(t);
  const { collaborator: editor } = await invite('editor');
  const { collaborator: outsider } = await invite(undefined, { name: 'Out Sider', email: 'outsider@example.test', password: randomUUID() });
  const api = url => url.replace(/^\/api/u, '');
  const bytes = Buffer.from('route,shade,temperature\neast,shaded,27\nwest,open,30\n');
  const upload = {
    title: 'Field readings CSV', url: '', stance: 'supports', note: 'Synthetic readings from both routes.',
    file: { name: 'readings.csv', type: 'text/csv', data: bytes.toString('base64') },
  };
  await owner.post(path + '/evidence', { title: 'Empty', url: '' }, 400);
  await owner.post(path + '/evidence', { ...upload, file: { name: 'notes.exe', data: bytes.toString('base64') } }, 400);
  await owner.post(path + '/evidence', { ...upload, file: { name: 'data.csv', data: 'not base64!' } }, 400);
  const oversized = await owner.post(path + '/evidence', { ...upload,
    file: { name: 'large.csv', data: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64') } }, 413);
  assert.equal(oversized.code, 'file_too_large');
  const { evidence } = await owner.post(path + '/evidence', upload, 201);
  assert.equal(evidence.fileName, 'readings.csv');
  assert.equal(evidence.fileType, 'text/csv');
  assert.equal(evidence.fileSize, bytes.length);
  assert.equal(evidence.fileSha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(evidence.fileUrl, '/api' + path + '/evidence/' + evidence.id + '/file');

  const detail = await editor.get(path);
  assert.equal(detail.evidence[0].fileName, 'readings.csv');
  assert.equal(detail.evidence[0].fileSize, bytes.length);
  assert.ok(!JSON.stringify(detail).includes(bytes.toString('base64').slice(0, 24)));
  const downloaded = await editor.get(api(evidence.fileUrl));
  assert.equal(downloaded.file.name, 'readings.csv');
  assert.equal(downloaded.file.type, 'text/csv');
  assert.deepEqual(Buffer.from(downloaded.file.data, 'base64'), bytes);
  await outsider.get(api(evidence.fileUrl), 404);
  await client().get(api(evidence.fileUrl), 401);

  const exported = await owner.get(path + '/export');
  assert.equal(exported.evidence[0].fileName, 'readings.csv');
  assert.ok(!JSON.stringify(exported).includes(bytes.toString('base64')));
  const { snapshot } = await owner.post(path + '/snapshots', {
    title: 'Open readings', summary: 'Synthetic file evidence.', evidenceIds: [evidence.id],
    nextCheck: 'Check the noon rows.', confirmPublic: true,
  }, 201);
  assert.equal(snapshot.evidence[0].fileName, 'readings.csv');
  assert.equal(snapshot.evidence[0].fileUrl, '/api/snapshots/' + snapshot.id + '/evidence/' + snapshot.evidence[0].id + '/file');
  assert.ok(!JSON.stringify(snapshot).includes(bytes.toString('base64')));

  const publicPath = '/snapshots/' + snapshot.id;
  const publicRead = await outsider.get(publicPath);
  assert.equal(publicRead.snapshot.evidence[0].fileName, 'readings.csv');
  const publicFile = await outsider.get(api(publicRead.snapshot.evidence[0].fileUrl));
  assert.deepEqual(Buffer.from(publicFile.file.data, 'base64'), bytes);
  await outsider.get(api(evidence.fileUrl), 404);

  await owner.del(path + publicPath);
  await outsider.get(api(publicRead.snapshot.evidence[0].fileUrl), 404);
  const stillPrivate = await owner.get(api(evidence.fileUrl));
  assert.deepEqual(Buffer.from(stillPrivate.file.data, 'base64'), bytes);
});

test('An admin can require sign-in to browse the public library', async t => {
  const { owner, client, path } = await workspace(t);
  const { document } = await owner.post(path + '/documents', { title: 'Public note', body: 'Readable.' }, 201);
  const { snapshot } = await owner.post(path + '/snapshots', {
    title: 'Open edition', documentIds: [document.id], documentRevisions: { [document.id]: 1 }, confirmPublic: true,
  }, 201);
  const visitor = client();
  assert.equal((await visitor.get('/snapshots')).snapshots[0].id, snapshot.id);
  assert.equal((await visitor.get('/snapshots/' + snapshot.id)).snapshot.title, 'Open edition');

  await owner.post('/auth/signup-settings', { openSignup: false, libraryPrivate: true, signupDomains: '' });
  assert.equal((await visitor.get('/auth/config')).libraryPrivate, true);
  const denied = await visitor.get('/snapshots', 401);
  assert.equal(denied.code, 'signin_required');
  await visitor.get('/snapshots/' + snapshot.id, 401);
  const signedIn = await owner.get('/snapshots/' + snapshot.id);
  assert.equal(signedIn.snapshot.title, 'Open edition');
  assert.equal((await owner.get('/snapshots')).snapshots.length, 1);

  await owner.post('/auth/signup-settings', { openSignup: false, libraryPrivate: false, signupDomains: '' });
  assert.equal((await visitor.get('/snapshots')).snapshots[0].id, snapshot.id);
});

test('Uploaded evidence files stay private and follow releases', async t => {
  const { owner, path, invite, client } = await workspace(t);
  const { collaborator: editor } = await invite('editor');
  const { collaborator: outsider } = await invite(undefined, { name: 'Out Sider', email: 'outsider@example.test', password: randomUUID() });
  const api = url => url.replace(/^\/api/u, '');
  const bytes = Buffer.from('route,shade,temperature\neast,shaded,27\nwest,open,30\n');
  const upload = {
    title: 'Field readings CSV', url: '', stance: 'supports', note: 'Synthetic readings from both routes.',
    file: { name: 'readings.csv', type: 'text/csv', data: bytes.toString('base64') },
  };
  await owner.post(path + '/evidence', { title: 'Empty', url: '' }, 400);
  await owner.post(path + '/evidence', { ...upload, file: { name: 'notes.exe', data: bytes.toString('base64') } }, 400);
  await owner.post(path + '/evidence', { ...upload, file: { name: 'data.csv', data: 'not base64!' } }, 400);
  const oversized = await owner.post(path + '/evidence', { ...upload,
    file: { name: 'large.csv', data: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64') } }, 413);
  assert.equal(oversized.code, 'file_too_large');
  const { evidence } = await owner.post(path + '/evidence', upload, 201);
  assert.equal(evidence.fileName, 'readings.csv');
  assert.equal(evidence.fileType, 'text/csv');
  assert.equal(evidence.fileSize, bytes.length);
  assert.equal(evidence.fileSha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(evidence.fileUrl, '/api' + path + '/evidence/' + evidence.id + '/file');

  const detail = await editor.get(path);
  assert.equal(detail.evidence[0].fileName, 'readings.csv');
  assert.equal(detail.evidence[0].fileSize, bytes.length);
  assert.ok(!JSON.stringify(detail).includes(bytes.toString('base64').slice(0, 24)));
  const downloaded = await editor.get(api(evidence.fileUrl));
  assert.equal(downloaded.file.name, 'readings.csv');
  assert.equal(downloaded.file.type, 'text/csv');
  assert.deepEqual(Buffer.from(downloaded.file.data, 'base64'), bytes);
  await outsider.get(api(evidence.fileUrl), 404);
  await client().get(api(evidence.fileUrl), 401);

  const exported = await owner.get(path + '/export');
  assert.equal(exported.evidence[0].fileName, 'readings.csv');
  assert.ok(!JSON.stringify(exported).includes(bytes.toString('base64')));
  const { snapshot } = await owner.post(path + '/snapshots', {
    title: 'Open readings', summary: 'Synthetic file evidence.', evidenceIds: [evidence.id],
    nextCheck: 'Check the noon rows.', confirmPublic: true,
  }, 201);
  assert.equal(snapshot.evidence[0].fileName, 'readings.csv');
  assert.equal(snapshot.evidence[0].fileUrl, '/api/snapshots/' + snapshot.id + '/evidence/' + snapshot.evidence[0].id + '/file');
  assert.ok(!JSON.stringify(snapshot).includes(bytes.toString('base64')));

  const publicPath = '/snapshots/' + snapshot.id;
  const publicRead = await outsider.get(publicPath);
  assert.equal(publicRead.snapshot.evidence[0].fileName, 'readings.csv');
  const publicFile = await outsider.get(api(publicRead.snapshot.evidence[0].fileUrl));
  assert.deepEqual(Buffer.from(publicFile.file.data, 'base64'), bytes);
  await outsider.get(api(evidence.fileUrl), 404);

  await owner.del(path + publicPath);
  await outsider.get(api(publicRead.snapshot.evidence[0].fileUrl), 404);
  const stillPrivate = await owner.get(api(evidence.fileUrl));
  assert.deepEqual(Buffer.from(stillPrivate.file.data, 'base64'), bytes);
});

test('Mutations require both the workspace origin and a JSON request', async t => {
  const { url, client } = await fixture(t);
  const target = url('/api/auth/logout');
  const post = headers => fetch(target, { method: 'POST', headers, body: '{}' });
  const missingOrigin = await post({ 'content-type': 'application/json' });
  assert.equal(missingOrigin.status, 403);
  assert.equal((await missingOrigin.json()).code, 'origin_required');
  const plainText = await post({ origin: url(''), 'content-type': 'text/plain' });
  assert.equal(plainText.status, 415);
  assert.equal((await plainText.json()).code, 'json_required');
  assert.equal((await client().get('/session')).setupRequired, true);
});

test('First run, one-use invitations, session renewal and logout', async t => {
  const { client, setupKey } = await fixture(t);
  const owner = client(), visitor = client();
  assert.deepEqual(await owner.get('/session'), { user: null, setupRequired: true });
  await owner.post('/auth/setup', admin, 403);
  const { user } = await owner.post('/auth/setup', { ...admin, setupKey });
  assert.equal(user.role, 'admin');
  assert.deepEqual(await owner.get('/session'), { user, setupRequired: false });
  await visitor.post('/auth/setup', { ...peer, setupKey }, 409);
  await visitor.post('/auth/invite', { email: peer.email }, 401);
  const old = await owner.post('/auth/invite', { email: peer.email });
  const { token } = await owner.post('/auth/invite', { email: peer.email });
  assert.notEqual(token, old.token);
  await visitor.post('/auth/register', { ...peer, token: old.token }, 403);
  await visitor.post('/auth/register', { ...peer, email: 'other@example.test', token }, 403);
  const member = await visitor.post('/auth/register', { ...peer, token });
  assert.equal(member.user.role, 'member');
  await visitor.post('/auth/invite', { email: 'other@example.test' }, 403);
  await owner.post('/auth/invite', { email: peer.email }, 409);
  await visitor.post('/auth/logout', {});
  assert.equal((await visitor.get('/session')).user, null);
  await visitor.post('/auth/register', { ...peer, token }, 403);
  await visitor.post('/auth/login', { email: peer.email.toUpperCase(), password: peer.password });
  assert.deepEqual((await visitor.get('/session')).user, member.user);
  assert.deepEqual((await owner.get('/session')).user, user);
});

test('An administrator can suspend and reactivate an account without deleting its work', async t => {
  const { owner, path, invite, client } = await workspace(t);
  const { collaborator } = await invite('editor');
  const secondBrowser = client();
  await secondBrowser.post('/auth/login', peer);
  const { document } = await collaborator.post(path + '/documents', {
    title: 'Field report', body: 'Data were logged by the east gate.',
  }, 201);
  const person = { email: peer.email };
  await client().post('/auth/suspend', person, 401);
  await collaborator.post('/auth/suspend', person, 403);
  await collaborator.post('/auth/reactivate', person, 403);
  await owner.post('/auth/suspend', { email: admin.email }, 404);
  await owner.post('/auth/suspend', { email: 'missing@example.test' }, 404);
  assert.deepEqual(await owner.post('/auth/suspend', person), { ok: true });
  assert.deepEqual(await owner.post('/auth/suspend', person), { ok: true });
  assert.equal((await collaborator.get('/session')).user, null);
  assert.equal((await secondBrowser.get('/session')).user, null);
  await collaborator.get(path, 401);
  assert.equal((await collaborator.post('/auth/login', peer, 401)).code, 'invalid_credentials');
  const retained = await owner.get(path);
  assert.equal(retained.documents[0].id, document.id);
  assert.equal(retained.documents[0].author, peer.name);
  assert.equal(retained.members.find(m => m.email === peer.email).role, 'editor');
  assert.equal((await owner.get('/session')).user.role, 'admin');
  assert.deepEqual(await owner.post('/auth/reactivate', person), { ok: true });
  assert.equal((await secondBrowser.get('/session')).user, null);
  await collaborator.post('/auth/login', peer);
  assert.equal((await collaborator.get(path)).project.role, 'editor');
  assert.equal((await collaborator.get(path)).documents[0].body, document.body);
});

test('Membership controls discovery, viewing, editing and revocation independently of site role', async t => {
  const { owner, project, path, client, invite } = await workspace(t);
  assert.equal(project.role, 'owner');
  assert.equal(project.stage, 'question');
  await client().get(path, 401);
  const { collaborator, user } = await invite();
  assert.deepEqual((await collaborator.get('/projects')).projects, []);
  await collaborator.get(path, 404);
  await collaborator.get(path + '/export', 404);
  const member = { email: user.email, role: 'viewer' };
  await owner.post(path + '/members', member, 201);
  assert.equal((await collaborator.get(path)).project.role, 'viewer');
  const shared = await collaborator.get(path + '/export');
  assert.equal(shared.project.id, project.id);
  assert.ok(!JSON.stringify(shared).includes(admin.email));
  assert.ok(JSON.stringify(shared).includes(peer.email));
  await collaborator.post(path + '/tasks', { title: 'Check route' }, 403);
  await owner.post(path + '/members', { ...member, role: 'editor' });
  const update = await collaborator.patch(path, { ...study, stage: 'researching' });
  assert.equal(update.project.stage, 'researching');
  await collaborator.post(path + '/members', member, 403);
  assert.equal((await collaborator.get('/projects?q=microclimates')).projects[0].id, project.id);
  assert.deepEqual((await collaborator.get('/projects?q=volcanoes')).projects, []);
  const { project: personal } = await collaborator.post('/projects', study, 201);
  await owner.get('/projects/' + personal.id, 404);
  await owner.del(path + '/members/' + user.id);
  await collaborator.get(path, 404);
  await collaborator.get(path + '/export', 404);
});

test('Project search applies membership, text and stage filters before paging', async t => {
  const { owner, invite } = await workspace(t);
  const { collaborator } = await invite();
  const sample = { title: 'Canopy observation', question: 'How does cover vary by corridor?' };
  const { project: differentStage } = await owner.post('/projects', sample, 201);
  const { project: privateToPeer } = await collaborator.post('/projects', sample, 201);
  await collaborator.patch('/projects/' + privateToPeer.id, { stage: 'researching' });
  const expected = new Set();
  for (let i = 0; i < 102; i++) {
    const { project } = await owner.post('/projects', { ...sample, title: sample.title + ' ' + (i + 1) }, 201);
    await owner.patch('/projects/' + project.id, { stage: 'researching' });
    expected.add(project.id);
  }
  const filter = '/projects?q=canopy&stage=researching';
  const first = await owner.get(filter);
  assert.equal(first.projects.length, 100);
  assert.equal(first.nextOffset, 100);
  const second = await owner.get(filter + '&offset=' + first.nextOffset);
  assert.equal(second.projects.length, 2);
  assert.equal(second.nextOffset, null);
  const projects = first.projects.concat(second.projects);
  assert.ok(projects.every(project => project.stage === 'researching'));
  assert.deepEqual(new Set(projects.map(p => p.id)), expected);
  assert.deepEqual((await owner.get('/projects?q=canopy&stage=question')).projects.map(p => p.id), [differentStage.id]);
  assert.deepEqual((await owner.get('/projects?q=no-match&stage=researching')).projects, []);
  assert.deepEqual((await collaborator.get(filter)).projects.map(p => p.id), [privateToPeer.id]);
  assert.deepEqual((await collaborator.get(filter + '&offset=100')).projects, []);
  await owner.get('/projects?stage=unknown', 400);
  await owner.get('/projects?releases=other', 400);
  await owner.get('/projects?releases=live&releases=none', 400);
  await owner.get('/projects?offset=-1', 400);
});

test('Concurrent edits have a single winner; restoring an old draft appends a revision', async t => {
  const { owner, path, invite } = await workspace(t);
  const { collaborator } = await invite('editor');
  const draft = { title: 'Route A', body: 'First reading: 30 °C.\n\n  Shade: 27 °C.\n' };
  const { document } = await owner.post(path + '/documents', draft, 201);
  const doc = path + '/documents/' + document.id;
  assert.equal(document.revision, 1);
  const edits = [owner, collaborator].map((author, i) =>
    author.patch(doc, { ...draft, body: 'Reading ' + i, baseRevision: 1, summary: 'Field update' }, [200, 409]));
  const results = await Promise.all(edits);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const winner = results.find(r => r.status === 200).document;
  assert.equal(winner.revision, 2);
  assert.equal((await owner.get(path)).documents[0].body, winner.body);
  await collaborator.post(doc + '/restore', { revision: 1, baseRevision: 1 }, 409);
  const restored = await owner.post(doc + '/restore', { revision: 1, baseRevision: 2 });
  assert.equal(restored.document.body, draft.body);
  assert.equal(restored.document.revision, 3);
  const { revisions } = await collaborator.get(doc + '/revisions');
  assert.deepEqual(revisions.map(r => r.revision).sort(), [1, 2, 3]);
  assert.equal(revisions.find(r => r.revision === 2).body, winner.body);
  const exported = await owner.get(path + '/export');
  assert.equal(exported.documents[0].revisions.length, 3);
});

test('Notebook revision provenance stays room-scoped and maps to selected public evidence', async t => {
  const { owner, path, client } = await workspace(t);
  const { project: other } = await owner.post('/projects', { ...study, title: 'Other location' }, 201);
  const { evidence: remote } = await owner.post('/projects/' + other.id + '/evidence', {
    title: 'Independent measurements', url: 'https://example.test/other',
  }, 201);
  const { evidence: first } = await owner.post(path + '/evidence', {
    title: 'Original ground readings', url: 'https://example.test/ground',
  }, 201);
  const { evidence: second } = await owner.post(path + '/evidence', {
    title: 'Matched instrument readings', url: 'https://example.test/matched',
  }, 201);
  const input = { title: 'Temperature observations', body: 'Conditions varied at two sites.' };
  await owner.post(path + '/documents', { ...input, sourceIds: [remote.id] }, 400);
  assert.deepEqual((await owner.get(path)).documents, []);
  const sourceIds = [second.id, first.id];
  const { document } = await owner.post(path + '/documents', { ...input, sourceIds }, 201);
  const docPath = path + '/documents/' + document.id;
  assert.deepEqual(document.sourceIds, sourceIds);
  const { document: secondRevision } = await owner.patch(docPath, { baseRevision: 1, body: 'Further observations.' });
  assert.deepEqual(secondRevision.sourceIds, sourceIds);
  await owner.patch(docPath, { baseRevision: 2, body: 'References not in this room.', sourceIds: [remote.id] }, 400);
  const { document: cleared } = await owner.patch(docPath, { baseRevision: 2, sourceIds: [], body: 'Fresh hypothesis.' });
  assert.deepEqual(cleared.sourceIds, []);
  const { document: restored } = await owner.post(docPath + '/restore', { revision: 1, baseRevision: 3 });
  assert.equal(restored.revision, 4);
  assert.equal(restored.body, input.body);
  assert.deepEqual(restored.sourceIds, sourceIds);
  const evidenceByRevision = revisions => Object.fromEntries(revisions.map(r => [r.revision, r.sourceIds]));
  const history = (await owner.get(docPath + '/revisions')).revisions;
  assert.deepEqual(evidenceByRevision(history), { 1: sourceIds, 2: sourceIds, 3: [], 4: sourceIds });
  const bundle = await owner.get(path + '/export');
  assert.deepEqual(evidenceByRevision(bundle.documents[0].revisions), evidenceByRevision(history));
  const publish = {
    title: 'Evidence-linked notebook', documentIds: [document.id],
    documentRevisions: { [document.id]: 4 }, confirmPublic: true,
  };
  const invalid = await owner.post(path + '/snapshots', { ...publish, evidenceIds: [first.id] }, 400);
  assert.equal(invalid.code, 'missing_referenced_evidence');
  assert.deepEqual((await owner.get(path)).snapshots, []);
  const { snapshot } = await owner.post(path + '/snapshots', {
    ...publish, evidenceIds: [first.id, second.id],
  }, 201);
  const { snapshot: edition } = await client().get('/snapshots/' + snapshot.id);
  const publicIds = edition.evidence.map(item => item.id);
  assert.equal(edition.evidence[0].title, first.title);
  assert.equal(edition.evidence[1].title, second.title);
  assert.deepEqual(edition.documents[0].sourceIds, publicIds.slice().reverse());
  assert.ok(publicIds.every(id => !sourceIds.includes(id)));
  assert.ok(!JSON.stringify(edition).includes(document.id));
});

test('Incomplete form submissions leave the room and its saved records unchanged', async t => {
  const { owner, path } = await workspace(t);
  const { thread } = await owner.post(path + '/threads', {
    title: 'Observation times', body: 'Which path did we walk first?',
  }, 201);
  const before = await owner.get(path);
  await owner.patch(path, { question: '  ' }, 400);
  await owner.post(path + '/threads/' + thread.id + '/comments', { body: '  ' }, 400);
  await owner.post(path + '/documents', { title: '', body: 'Unfinished' }, 400);
  await owner.post(path + '/evidence', { title: 'Map', url: 'not yet available' }, 400);
  assert.deepEqual(await owner.get(path), before);
  await owner.post(path + '/tasks', { title: 'Check weather' }, 201);
  assert.equal((await owner.get(path)).project.openTaskCount, 1);
});

test('Evidence, discussion, tasks and attribution survive a server restart and export', async t => {
  const { owner, path, invite, stop, start } = await workspace(t);
  const { collaborator } = await invite('editor');
  const source = { title: 'Route log', url: 'https://example.test/log', note: 'Same sensor on both paths.' };
  await collaborator.post(path + '/evidence', source, 201);
  const { thread } = await owner.post(path + '/threads', {
    title: 'Timing', body: 'Were both walks at noon?',
  }, 201);
  const reply = { body: 'No. The second walk began at 13:00.' };
  await collaborator.post(path + '/threads/' + thread.id + '/comments', reply, 201);
  const { task } = await collaborator.post(path + '/tasks', { title: 'Repeat with two sensors' }, 201);
  assert.equal(task.status, 'open');
  await owner.patch(path + '/tasks/' + task.id, { status: 'done' });
  await stop();
  await start();
  const detail = await collaborator.get(path);
  assert.equal(detail.tasks[0].status, 'done');
  assert.equal(detail.evidence[0].note, source.note);
  assert.equal(detail.evidence[0].stance, 'context');
  assert.equal(detail.evidence[0].author, peer.name);
  assert.equal(detail.threads[0].comments[0].body, reply.body);
  assert.equal(detail.threads[0].comments[0].author, peer.name);
  const exported = await owner.get(path + '/export');
  assert.equal(exported.schemaVersion, 1);
  assert.equal(exported.members.length, 2);
  assert.equal(exported.tasks[0].title, task.title);
  assert.equal(exported.evidence[0].url, source.url);
  assert.equal(exported.threads[0].comments[0].body, reply.body);
  assert.ok(!JSON.stringify(exported).includes(peer.password));
});

test('Public snapshots contain only reviewed selections, freeze content and can be withdrawn', async t => {
  const { owner, path, invite, client, project } = await workspace(t);
  const { collaborator } = await invite('editor');
  const reader = client();
  const { document } = await owner.post(path + '/documents', { title: 'Findings', body: 'Draft estimate' }, 201);
  const doc = path + '/documents/' + document.id;
  const current = { title: 'Findings', body: 'Observed difference: 3 °C.', summary: 'Updated readings' };
  await collaborator.patch(doc, { ...current, baseRevision: 1 });
  await owner.post(path + '/documents', { title: 'Equipment costs', body: 'Internal budget' }, 201);
  const source = { title: 'Observations', url: 'https://example.test/table?view=public#notes', note: 'Four routes', stance: 'challenges' };
  const { evidence } = await owner.post(path + '/evidence', source, 201);
  await owner.post(path + '/evidence', { ...source, title: 'Unshared source', note: 'Team only' }, 201);
  await owner.post(path + '/tasks', { title: 'Purchase order' }, 201);
  await owner.post(path + '/threads', { title: 'Private discussion', body: 'Sensor repair' }, 201);
  const publish = {
    title: 'Cooling paths', summary: 'A preliminary comparison.',
    documentIds: [document.id], evidenceIds: [evidence.id],
    documentRevisions: { [document.id]: 2 }, nextCheck: 'Repeat observations with a second reviewer.', confirmPublic: true, confirmSourceParams: true,
  };
  await collaborator.post(path + '/snapshots', publish, 403);
  await owner.post(path + '/snapshots', { ...publish, confirmPublic: false }, 400);
  await owner.post(path + '/snapshots', { ...publish, documentRevisions: undefined }, 400);
  await owner.post(path + '/snapshots', { ...publish, documentRevisions: {} }, 400);
  await owner.post(path + '/snapshots', { ...publish, confirmSourceParams: false }, 400);
  await owner.post(path + '/snapshots', { ...publish, documentRevisions: { [document.id]: 1 } }, 409);
  assert.deepEqual((await reader.get('/snapshots')).snapshots, []);
  const { snapshot } = await owner.post(path + '/snapshots', publish, 201);
  const publicPath = '/snapshots/' + snapshot.id;
  const live = await owner.get('/projects?releases=live&stage=question');
  assert.equal(live.projects[0].snapshotCount, 1);
  assert.deepEqual((await owner.get('/projects?releases=none')).projects, []);
  assert.equal((await reader.get(publicPath)).snapshot.nextCheck, 'Repeat observations with a second reviewer.');
  assert.equal((await reader.get('/snapshots?q=second%20reviewer')).snapshots[0].id, snapshot.id);
  const published = (await reader.get(publicPath)).snapshot;
  assert.equal(published.documents.length, 1);
  assert.equal(published.documents[0].body, current.body);
  assert.equal(published.documents[0].revision, 2);
  assert.equal(published.evidence.length, 1);
  assert.equal(published.evidence[0].note, source.note);
  assert.equal(published.evidence[0].url, source.url);
  assert.equal(published.evidence[0].stance, source.stance);
  const results = await reader.get('/snapshots?q=cooling');
  assert.deepEqual(results.snapshots.map(s => s.id), [snapshot.id]);
  assert.deepEqual((await reader.get('/snapshots?q=glaciers')).snapshots, []);
  const shared = JSON.stringify([published, results]);
  for (const privateField of [project.id, document.id, evidence.id, study.description, study.question,
    admin.email, peer.email, 'Draft estimate', 'Internal budget', 'Team only', 'Sensor repair', 'Purchase order']) {
    assert.ok(!shared.includes(privateField), 'Public data must omit ' + privateField);
  }
  await owner.patch(doc, { ...current, body: 'Revised difference: 1 °C.', baseRevision: 2 });
  assert.deepEqual((await reader.get(publicPath)).snapshot, published);
  await collaborator.del(path + publicPath, 403);
  await owner.del(path + publicPath);
  await reader.get(publicPath, 404);
  assert.deepEqual((await reader.get('/snapshots')).snapshots, []);
  assert.ok((await owner.get(path)).snapshots[0].withdrawnAt);
  assert.deepEqual((await owner.get('/projects?releases=live')).projects, []);
  assert.equal((await owner.get('/projects?releases=none')).projects[0].snapshotCount, 0);
});

test('A release cannot combine material from different rooms or publish an empty selection', async t => {
  const { owner, path, client } = await workspace(t);
  const { project } = await owner.post('/projects', { ...study, title: 'Second location' }, 201);
  const other = '/projects/' + project.id;
  const { document } = await owner.post(path + '/documents', { title: 'Route map', body: 'North gate' }, 201);
  const { evidence } = await owner.post(other + '/evidence', {
    title: 'Tree canopy map', url: 'https://example.test/map', stance: 'supports',
  }, 201);
  const info = { title: 'Field locations', confirmPublic: true };
  await owner.post(path + '/snapshots', info, 400);
  await owner.post(path + '/snapshots', {
    ...info, documentIds: [document.id], evidenceIds: [evidence.id],
  }, 400);
  assert.deepEqual((await owner.get(path)).snapshots, []);
  assert.deepEqual((await client().get('/snapshots')).snapshots, []);
  const { snapshot } = await owner.post(other + '/snapshots', { ...info, evidenceIds: [evidence.id] }, 201);
  assert.equal(snapshot.documentCount, 0);
  assert.equal(snapshot.evidenceCount, 1);
  assert.equal(snapshot.evidence[0].stance, 'supports');
});

test('A reader can respond to a public next check privately and get the owner’s decision', async t => {
  const { owner, project, path, client, invite } = await workspace(t);
  const { collaborator: author } = await invite();
  const another = { name: 'Dev Rao', email: 'dev@example.test', password: randomUUID() };
  const { collaborator: unrelated } = await invite(undefined, another);
  const third = { name: 'Nia Roy', email: 'nia@example.test', password: randomUUID() };
  const { collaborator: editor } = await invite('editor', third);
  const visitor = client();
  async function expectPending(count) {
    const detail = (await owner.get(path)).project;
    const listed = (await owner.get('/projects')).projects.find(p => p.id === project.id);
    assert.equal(detail.pendingProposalCount, count);
    assert.equal(listed.pendingProposalCount, count);
    const editorView = (await editor.get(path)).project;
    const editorList = (await editor.get('/projects')).projects.find(p => p.id === project.id);
    assert.equal(Object.hasOwn(editorView, 'pendingProposalCount'), false);
    assert.equal(Object.hasOwn(editorList, 'pendingProposalCount'), false);
  }
  const { document } = await owner.post(path + '/documents', {
    title: 'Sampling notes', body: 'Record air temperature under each canopy.',
  }, 201);
  const { snapshot } = await owner.post(path + '/snapshots', {
    title: 'Canopy shade', nextCheck: 'Repeat the walk at noon.', documentIds: [document.id],
    documentRevisions: { [document.id]: 1 }, confirmPublic: true,
  }, 201);
  const publicPath = '/snapshots/' + snapshot.id;
  const incoming = publicPath + '/proposals';
  const ownerQueue = path + '/proposals';
  const proposalInput = {
    body: 'A second noon run agrees with the first readings.',
    url: 'https://example.test/second-walk', confirmShare: true,
  };
  await visitor.post(incoming, proposalInput, 401);
  await visitor.get(incoming, 401);
  await visitor.get('/contributions', 401);
  await author.get(path, 404);
  await author.get(ownerQueue, 404);
  await editor.get(ownerQueue, 403);
  await author.post(incoming, { ...proposalInput, confirmShare: false }, 400);
  assert.deepEqual((await author.get(incoming)).proposals, []);
  assert.deepEqual((await owner.get(ownerQueue)).proposals, []);
  assert.deepEqual((await author.get('/contributions')).proposals, []);
  await expectPending(0);
  const { proposal } = await author.post(incoming, proposalInput, 201);
  assert.equal(proposal.body, proposalInput.body);
  assert.equal(proposal.url, proposalInput.url);
  assert.equal(proposal.status, 'pending');
  await author.post(incoming, proposalInput, 409);
  const own = await author.get(incoming);
  assert.deepEqual(own.proposals.map(p => p.id), [proposal.id]);
  assert.deepEqual((await unrelated.get(incoming)).proposals, []);
  const [receipt] = (await author.get('/contributions')).proposals;
  assert.equal(receipt.id, proposal.id);
  assert.equal(receipt.snapshotId, snapshot.id);
  assert.equal(receipt.releaseTitle, snapshot.title);
  assert.equal(receipt.releaseAvailable, true);
  assert.deepEqual((await unrelated.get('/contributions')).proposals, []);
  assert.deepEqual((await owner.get('/contributions')).proposals, []);
  await expectPending(1);
  const queue = await owner.get(ownerQueue);
  assert.deepEqual(queue.proposals.map(p => p.id), [proposal.id]);
  const decision = 'Keep the paired measurement; it uses the same observation window.';
  await unrelated.patch(ownerQueue + '/' + proposal.id, { status: 'accepted', decision }, 404);
  await owner.patch(ownerQueue + '/' + proposal.id, { status: 'accepted', decision: '' }, 400);
  await owner.patch(ownerQueue + '/' + proposal.id, { status: 'accepted', decision });
  const [reviewed] = (await author.get(incoming)).proposals;
  assert.equal(reviewed.status, 'accepted');
  assert.equal(reviewed.decision, decision);
  await owner.patch(ownerQueue + '/' + proposal.id, { status: 'declined', decision }, 409);
  await expectPending(0);
  const publicPage = await visitor.get(publicPath);
  assert.deepEqual(publicPage.snapshot, snapshot);
  const publicList = await visitor.get('/snapshots');
  const exported = await owner.get(path + '/export');
  const privatePart = JSON.stringify([publicPage, publicList, exported]);
  for (const text of [proposalInput.body, proposalInput.url, decision, peer.email, peer.name, proposal.id]) {
    assert.ok(!privatePart.includes(text), 'Research publication and export must omit proposal details: ' + text);
  }
  const { proposal: pending } = await unrelated.post(incoming, {
    body: 'The reference thermometer could be checked next.', confirmShare: true,
  }, 201);
  assert.equal(pending.url, '');
  await expectPending(1);
  await owner.del(path + publicPath);
  await author.post(incoming, proposalInput, 404);
  await visitor.get(publicPath, 404);
  await author.get(incoming, 404);
  await unrelated.get(incoming, 404);
  await expectPending(1);
  const unrelatedDecision = 'Release withdrawn while the methods are clarified.';
  const { proposal: declined } = await owner.patch(ownerQueue + '/' + pending.id, {
    status: 'declined', decision: unrelatedDecision,
  });
  assert.equal(declined.status, 'declined');
  await expectPending(0);
  const [retained] = (await author.get('/contributions')).proposals;
  const [otherRetained] = (await unrelated.get('/contributions')).proposals;
  assert.equal(retained.id, proposal.id);
  assert.equal(retained.body, proposalInput.body);
  assert.equal(retained.status, 'accepted');
  assert.equal(retained.decision, decision);
  assert.equal(otherRetained.id, pending.id);
  assert.equal(otherRetained.status, 'declined');
  assert.equal(otherRetained.decision, unrelatedDecision);
  for (const item of [retained, otherRetained]) {
    assert.equal(item.releaseAvailable, false);
    assert.equal(item.releaseTitle, null);
    assert.equal(item.snapshotId, null);
  }
  assert.deepEqual((await author.get('/contributions')).proposals.map(p => p.id), [proposal.id]);
  assert.deepEqual((await unrelated.get('/contributions')).proposals.map(p => p.id), [pending.id]);
  assert.deepEqual((await editor.get('/contributions')).proposals, []);
});

test('An archived project permits reads and withdrawals, without new work until the owner reopens it', async t => {
  const { owner, path, client, invite } = await workspace(t);
  const { collaborator: outsider } = await invite();
  const editorIdentity = { name: 'Ani Sen', email: 'ani@example.test', password: randomUUID() };
  const { collaborator: editor } = await invite('editor', editorIdentity);
  const guest = client();
  const { document } = await owner.post(path + '/documents', { title: 'Noon protocol', body: 'Record times.' }, 201);
  const options = {
    title: 'A reproducible canopy check', nextCheck: 'Repeat at noon.',
    documentIds: [document.id], documentRevisions: { [document.id]: 1 }, confirmPublic: true,
  };
  const { snapshot: kept } = await owner.post(path + '/snapshots', options, 201);
  const { snapshot: withdrawn } = await owner.post(path + '/snapshots', { ...options, title: 'Earlier release' }, 201);
  const publicPath = '/snapshots/' + kept.id;
  const inbox = publicPath + '/proposals';
  const response = { body: 'Repeat the check in an exposed corridor.', confirmShare: true };
  const { proposal: earlier } = await outsider.post('/snapshots/' + withdrawn.id + '/proposals', response, 201);
  await editor.post(path + '/archive', {}, 403);
  await outsider.post(path + '/archive', {}, 404);
  assert.equal((await guest.get(publicPath)).snapshot.acceptingContributions, true);
  const { project: archived } = await owner.post(path + '/archive', {});
  assert.ok(archived.archivedAt);
  assert.equal((await owner.post(path + '/archive', {})).project.archivedAt, archived.archivedAt);
  assert.equal((await editor.get(path)).project.archivedAt, archived.archivedAt);
  assert.equal((await editor.get(path + '/export')).documents[0].id, document.id);
  const denied = await editor.patch(path + '/documents/' + document.id, { body: 'Still archived.', baseRevision: 1 }, 409);
  assert.equal(denied.code, 'project_archived');
  await owner.patch(path, { description: 'No edits when archived.' }, 409);
  await owner.post(path + '/tasks', { title: 'Start another walk' }, 409);
  await owner.post(path + '/snapshots', options, 409);
  const { snapshot: readWhileArchived } = await guest.get(publicPath);
  assert.equal(readWhileArchived.acceptingContributions, false);
  assert.deepEqual(readWhileArchived.documents, kept.documents);
  assert.equal((await outsider.post(inbox, response, 409)).code, 'project_archived');
  const archivedReceipt = (await outsider.get('/snapshots/' + withdrawn.id + '/proposals')).proposals[0];
  assert.equal(archivedReceipt.id, earlier.id);
  await owner.patch(path + '/proposals/' + earlier.id, { status: 'declined', decision: 'Sampling location moved.' });
  await owner.del(path + '/snapshots/' + withdrawn.id);
  await guest.get('/snapshots/' + withdrawn.id, 404);
  const privateReceipt = (await outsider.get('/contributions')).proposals[0];
  assert.equal(privateReceipt.status, 'declined');
  assert.equal(privateReceipt.releaseAvailable, false);
  await editor.del(path + '/archive', 403);
  const { project: reopened } = await owner.del(path + '/archive');
  assert.equal(reopened.archivedAt, null);
  assert.equal((await guest.get(publicPath)).snapshot.acceptingContributions, true);
  await outsider.post(inbox, response, 201);
  const { document: updated } = await editor.patch(path + '/documents/' + document.id, { body: 'Add timestamps.', baseRevision: 1 });
  assert.equal(updated.revision, 2);
  assert.equal((await guest.get(publicPath)).snapshot.documents[0].body, document.body);
  await guest.get('/snapshots/' + withdrawn.id, 404);
});

test('Project ownership transfers only by the invited member’s consent, including on an archived room', async t => {
  const { owner, path, client, invite } = await workspace(t);
  const { collaborator: nominee, user } = await invite('editor');
  const person = { name: 'Dana Jou', email: 'dana@example.test', password: randomUUID() };
  const { collaborator: viewer, user: viewerUser } = await invite('viewer', person);
  const unrelated = { name: 'Lu Hib', email: 'lu@example.test', password: randomUUID() };
  const { collaborator: outsider, user: outsiderUser } = await invite(undefined, unrelated);
  const guest = client();
  const { document } = await owner.post(path + '/documents', {
    title: 'Notebook handover', body: 'Pass the methods to the next lead.',
  }, 201);
  const { snapshot } = await owner.post(path + '/snapshots', {
    title: 'Methods record', documentIds: [document.id], documentRevisions: { [document.id]: 1 },
    nextCheck: 'Record observation times for every walk.', confirmPublic: true,
  }, 201);
  const { proposal } = await outsider.post('/snapshots/' + snapshot.id + '/proposals', {
    body: 'I can compare the timestamps from earlier walks.', confirmShare: true,
  }, 201);
  await owner.post(path + '/archive', {});
  const endpoint = path + '/transfers';
  const offer = { toUserId: user.id, reason: 'Kim will steward the next field season.' };
  await guest.get(endpoint, 401);
  await outsider.get(endpoint, 404);
  await outsider.post(endpoint, offer, 404);
  await nominee.post(endpoint, offer, 403);
  await owner.post(endpoint, { ...offer, toUserId: outsiderUser.id }, 400);
  const { transfer: removed } = await owner.post(endpoint, {
    toUserId: viewerUser.id, reason: 'Potential co-lead for next term.',
  }, 201);
  await owner.del(path + '/members/' + viewerUser.id);
  const removedAction = endpoint + '/' + removed.id;
  await viewer.patch(removedAction, { status: 'accepted' }, 404);
  await owner.post(path + '/members', { email: viewerUser.email, role: 'viewer' }, 201);
  await viewer.patch(removedAction, { status: 'accepted' }, 409);
  const { transfer: first } = await owner.post(endpoint, offer, 201);
  assert.equal(first.status, 'pending');
  assert.equal(first.reason, offer.reason);
  assert.equal(first.toUserId, user.id);
  assert.ok(!(await viewer.get(endpoint)).transfers.some(item => item.id === first.id));
  assert.deepEqual((await nominee.get(endpoint)).transfers.map(item => item.id), [first.id]);
  const firstAction = endpoint + '/' + first.id;
  await owner.patch(firstAction, { status: 'accepted' }, 403);
  await nominee.patch(firstAction, { status: 'cancelled' }, 403);
  await viewer.patch(firstAction, { status: 'accepted' }, 404);
  await outsider.patch(firstAction, { status: 'accepted' }, 404);
  await nominee.patch(firstAction, { status: 'declined' });
  assert.equal((await owner.get(path)).project.role, 'owner');
  const { transfer: second } = await owner.post(endpoint, offer, 201);
  await owner.patch(endpoint + '/' + second.id, { status: 'cancelled' });
  const { transfer: third } = await owner.post(endpoint, offer, 201);
  await owner.post(endpoint, offer, 409);
  const { transfer: accepted } = await nominee.patch(endpoint + '/' + third.id, { status: 'accepted' });
  assert.equal(accepted.status, 'accepted');
  assert.equal((await nominee.get(path)).project.role, 'owner');
  assert.ok((await nominee.get(path)).project.archivedAt);
  assert.equal((await owner.get(path)).project.role, 'editor');
  assert.equal((await nominee.get(path + '/proposals')).proposals[0].id, proposal.id);
  await owner.get(path + '/proposals', 403);
  await nominee.patch(path + '/proposals/' + proposal.id, {
    status: 'accepted', decision: 'The timestamps can be compared without reopening the room.',
  });
  const history = list => new Map(list.map(item => [item.id, item.status]));
  const actual = (await nominee.get(endpoint)).transfers;
  assert.deepEqual(history(actual), new Map([
    [removed.id, 'cancelled'], [first.id, 'declined'], [second.id, 'cancelled'], [third.id, 'accepted'],
  ]));
  assert.equal((await owner.get(endpoint)).transfers.find(item => item.id === third.id).status, 'accepted');
  await owner.del(path + '/snapshots/' + snapshot.id, 403);
  await nominee.del(path + '/snapshots/' + snapshot.id);
  await guest.get('/snapshots/' + snapshot.id, 404);
  assert.equal((await nominee.get(path)).documents[0].id, document.id);
});

test('Emergency release withdrawal grants no private project access to the installation administrator', async t => {
  const { owner: administrator, client, invite } = await workspace(t);
  const { collaborator: researcher } = await invite();
  const other = { name: 'Alex Ye', email: 'alex@example.test', password: randomUUID() };
  const { collaborator: unrelated } = await invite(undefined, other);
  const guest = client();
  const { project } = await researcher.post('/projects', study, 201);
  const path = '/projects/' + project.id;
  const { document } = await researcher.post(path + '/documents', {
    title: 'A public abstract', body: 'Summary of the noon observations.',
  }, 201);
  const { snapshot } = await researcher.post(path + '/snapshots', {
    title: 'Release needing an operator correction', documentIds: [document.id],
    documentRevisions: { [document.id]: 1 }, confirmPublic: true,
  }, 201);
  const published = '/snapshots/' + snapshot.id;
  const emergency = '/admin/releases/' + snapshot.id + '/withdraw';
  const info = { reason: 'The operator received a request to remove these observations.', confirmEmergency: true };
  await guest.post(emergency, info, 401);
  await unrelated.post(emergency, info, 403);
  await researcher.post(emergency, info, 403);
  await administrator.get(path, 404);
  await administrator.post(emergency, { ...info, confirmEmergency: false }, 400);
  await administrator.post(emergency, { ...info, reason: '' }, 400);
  assert.equal((await guest.get(published)).snapshot.title, snapshot.title);
  const result = await administrator.post(emergency, info);
  assert.equal(result.ok, true);
  const response = JSON.stringify(result);
  for (const text of [project.id, project.title, document.id, study.question, study.description, info.reason]) {
    assert.ok(!response.includes(text), 'Emergency withdrawal must not provide private data: ' + text);
  }
  await guest.get(published, 404);
  assert.deepEqual((await guest.get('/snapshots')).snapshots, []);
  await administrator.get(path, 404);
  await administrator.get(path + '/export', 404);
  await administrator.patch(path, { stage: 'review' }, 404);
  const preserved = await researcher.get(path);
  assert.equal(preserved.project.role, 'owner');
  assert.equal(preserved.documents[0].id, document.id);
  assert.ok(preserved.snapshots[0].withdrawnAt);
  assert.equal(preserved.snapshots[0].emergencyWithdrawalReason, info.reason);
  await researcher.post(path + '/members', { email: other.email, role: 'viewer' }, 201);
  const viewerRead = await unrelated.get(path);
  assert.ok(viewerRead.snapshots[0].withdrawnAt);
  assert.ok(!JSON.stringify(viewerRead).includes(info.reason));
  const unavailable = await administrator.post(emergency, info, 404);
  const noRelease = await administrator.post('/admin/releases/' + randomUUID() + '/withdraw', info, 404);
  assert.deepEqual(unavailable, noRelease);
});

test('An online backup restores the chosen point in time without sessions or pending invitations', async t => {
  const { owner, path, client, dir, run, stop, start } = await workspace(t);
  const snapshot = join(dir, 'before-edit.sqlite');
  const restored = join(dir, 'restored.sqlite');
  const { token } = await owner.post('/auth/invite', { email: peer.email });
  const { document } = await owner.post(path + '/documents', { title: 'Map', body: 'North gate' }, 201);
  run('backup', [snapshot]);
  await owner.patch(path + '/documents/' + document.id, { baseRevision: 1, body: 'South gate' });
  run('backup', [snapshot], { status: 1 }); // Do not silently overwrite a good backup.
  assert.equal((await owner.get(path)).documents[0].revision, 2);
  await stop();
  run('backup', ['--restore', snapshot], { dbPath: restored });
  run('backup', ['--restore', snapshot], { dbPath: restored, status: 1 });
  await start(restored);
  assert.equal((await owner.get('/session')).user, null);
  await client().post('/auth/register', { ...peer, token }, 403);
  await owner.post('/auth/login', admin);
  const data = await owner.get(path + '/export');
  assert.equal(data.documents[0].body, 'North gate');
  assert.equal(data.documents[0].revisions.length, 1);
});

test('Operator password recovery revokes all sessions of just the recovered account', async t => {
  const { owner, path, client, invite, run, stop, start } = await workspace(t);
  const { collaborator } = await invite('viewer');
  const secondBrowser = client();
  await secondBrowser.post('/auth/login', admin);
  const replacement = randomUUID();
  await stop();
  run('reset-password', [admin.email], { input: replacement + '\n' });
  await start();
  assert.equal((await owner.get('/session')).user, null);
  assert.equal((await secondBrowser.get('/session')).user, null);
  assert.equal((await collaborator.get(path)).project.role, 'viewer');
  await owner.post('/auth/login', { email: admin.email, password: replacement });
  assert.equal((await owner.get(path)).project.role, 'owner');
});

test('An explicit follow-up links citable editions without changing older content or revealing withdrawn titles', async t => {
  const { owner, path, client } = await workspace(t);
  const reader = client();
  const {document} = await owner.post(path+'/documents',{title:'Initial note',body:'Synthetic difference: 3 degrees.'},201);
  const original=(await owner.post(path+'/snapshots',{title:'Initial public edition',documentIds:[document.id],
    documentRevisions:{[document.id]:1},confirmPublic:true},201)).snapshot;
  await owner.patch(path+'/documents/'+document.id,{title:'Corrected note',body:'Synthetic difference: 1 degree.',baseRevision:1,summary:'Controlled for time'});
  const next={title:'Corrected public edition',documentIds:[document.id],documentRevisions:{[document.id]:2},confirmPublic:true};
  await owner.post(path+'/snapshots',{...next,priorEditionId:original.id},400);
  const other=(await owner.post('/projects',{title:'Unrelated workspace',question:'Which results are independent?'},201)).project;
  const otherPath='/projects/'+other.id;
  const otherDoc=(await owner.post(otherPath+'/documents',{title:'Other document',body:'Other evidence'},201)).document;
  await owner.post(otherPath+'/snapshots',{title:'Cross-room release',documentIds:[otherDoc.id],documentRevisions:{[otherDoc.id]:1},
    confirmPublic:true,priorEditionId:original.id,changeNote:'Not the same room'},400);
  const correction=(await owner.post(path+'/snapshots',{...next,priorEditionId:original.id,changeNote:'Controlled for time of day.'},201)).snapshot;
  assert.equal(correction.priorEdition.id,original.id);
  const previously=(await reader.get('/snapshots/'+original.id)).snapshot;
  assert.equal(previously.documents[0].body,'Synthetic difference: 3 degrees.');
  assert.deepEqual(previously.followUpEditions.map(item=>item.id),[correction.id]);
  assert.equal(previously.followUpEditions[0].changeNote,'Controlled for time of day.');
  await owner.del(path+'/snapshots/'+original.id,200);
  await reader.get('/snapshots/'+original.id,404);
  const after=(await reader.get('/snapshots/'+correction.id)).snapshot;
  assert.equal(after.priorEdition,null);
  assert(!JSON.stringify(after).includes('Initial public edition'));
  assert.equal(after.documents[0].body,'Synthetic difference: 1 degree.');
});

test('Public edition history bridges a withdrawn middle edition without exposing it or rewriting citations', async t => {
  const { owner, path, client } = await workspace(t);
  const reader = client();
  const content = { title: 'Notebook', body: 'First measurement: 3 degrees.' };
  const { document } = await owner.post(path + '/documents', content, 201);
  const documentPath = path + '/documents/' + document.id;
  const publish = async (title, revision, extras = {}) => (await owner.post(path + '/snapshots', {
    title, documentIds: [document.id], documentRevisions: { [document.id]: revision }, confirmPublic: true, ...extras,
  }, 201)).snapshot;
  const getEdition = async id => (await reader.get('/snapshots/' + id)).snapshot;
  const first = await publish('First public measurement', 1);
  const hiddenTitle = 'Interim reserve calculation';
  const hiddenBody = 'A field measurement has not yet been confirmed.';
  const hiddenNote = 'Used a provisional observer schedule.';
  const hiddenSummary = 'Intermediate assumption record.';
  await owner.patch(documentPath, { baseRevision: 1, body: hiddenBody });
  const middle = await publish(hiddenTitle, 2, { priorEditionId: first.id, changeNote: hiddenNote, summary: hiddenSummary });
  const finalNote = 'Report paired measurements only.';
  await owner.patch(documentPath, { baseRevision: 2, body: 'Matched measurement: 1 degree.' });
  const last = await publish('Matched public measurement', 3, { priorEditionId: middle.id, changeNote: finalNote });
  const compareCitation = ({ id, title, publishedAt, author }) => ({ id, title, publishedAt, author });
  assert.equal((await getEdition(first.id)).followUpEditions[0].id, middle.id);
  assert.equal((await getEdition(last.id)).priorEdition.id, middle.id);
  await owner.del(path + '/snapshots/' + middle.id);
  await reader.get('/snapshots/' + middle.id, 404);
  const firstBridged = await getEdition(first.id);
  const lastBridged = await getEdition(last.id);
  assert.deepEqual(firstBridged.followUpEditions.map(({ id, bridged }) => ({ id, bridged })), [{ id: last.id, bridged: true }]);
  assert.equal(firstBridged.followUpEditions[0].changeNote, null);
  assert.equal(lastBridged.priorEdition.id, first.id);
  assert.equal(lastBridged.priorEdition.bridged, true);
  assert.equal(lastBridged.priorEdition.changeNote, null);
  assert.deepEqual(compareCitation(firstBridged), compareCitation(first));
  assert.deepEqual(compareCitation(lastBridged), compareCitation(last));
  assert.deepEqual(firstBridged.documents, first.documents);
  assert.deepEqual(lastBridged.documents, last.documents);
  const page = JSON.stringify([firstBridged, lastBridged, await reader.get('/snapshots')]);
  for (const privateText of [middle.id, hiddenTitle, hiddenBody, hiddenNote, hiddenSummary]) {
    assert.ok(!page.includes(privateText), 'Bridged lineage must not disclose ' + privateText);
  }
});

test('A full room rejects one more notebook page, keeps existing pages readable, and permits normal edits', async t => {
  const { owner, project, path, dir } = await workspace(t);
  const { user } = await owner.get('/session');
  seedNotebook(dir, project.id, user.id, Array.from({ length: 63 }, (_, i) => ({
    title: 'Notebook page ' + (i + 1), body: 'Field notes',
  })));
  const { document } = await owner.post(path + '/documents', { title: 'Notebook page 64', body: 'Last available slot' }, 201);
  const before = await owner.get(path);
  assert.equal(before.documents.length, 64);
  const excess = await owner.post(path + '/documents', { title: 'One extra page', body: 'No slot' }, 409);
  assert.equal(excess.code, 'room_limit');
  assert.deepEqual(await owner.get(path), before);
  const exported = await owner.get(path + '/export');
  assert.equal(exported.documents.length, 64);
  assert.ok(exported.documents.every(doc => doc.revisions.length === 1));
  const base = path + '/documents/' + document.id;
  const { document: revised } = await owner.patch(base, { body: 'Refined note', baseRevision: 1 });
  assert.equal(revised.revision, 2);
  const { project: differentRoom } = await owner.post('/projects', { ...study, title: 'New field season' }, 201);
  const { document: firstThere } = await owner.post('/projects/' + differentRoom.id + '/documents',
    { title: 'New notes', body: 'Room limits are separate.' }, 201);
  assert.equal(firstThere.revision, 1);
});

test('Notebook room byte limits use UTF-8 and reject excess before changing a revision', async t => {
  const { owner, project, path, dir } = await workspace(t);
  const { user } = await owner.get('/session');
  const page = { title: 't', body: 'é'.repeat(5) };
  const bytes = record => Buffer.byteLength(record.title) + Buffer.byteLength(record.body);
  let remaining = 1024 * 1024 - bytes(page);
  const prefills = [];
  while (remaining > 1) {
    const record = { title: 'x', body: 'a'.repeat(Math.min(120000, remaining - 1)) };
    prefills.push(record);
    remaining -= bytes(record);
  }
  assert.equal(remaining, 0);
  seedNotebook(dir, project.id, user.id, prefills);
  const { document } = await owner.post(path + '/documents', page, 201);
  const base = path + '/documents/' + document.id;
  const before = await owner.get(path);
  const excess = await owner.patch(base, { baseRevision: 1, body: 'é'.repeat(6) }, 409);
  assert.equal(excess.code, 'room_limit');
  const after = await owner.get(path);
  assert.deepEqual(after, before);
  const current = after.documents.find(doc => doc.id === document.id);
  assert.equal(current.revision, 1);
  assert.equal(current.body, page.body);
  const exported = (await owner.get(path + '/export')).documents.find(doc => doc.id === document.id);
  assert.deepEqual(exported.revisions.map(r => [r.revision, r.body]), [[1, page.body]]);
  const { document: revised } = await owner.patch(base, { baseRevision: 1, body: 'é'.repeat(4) });
  assert.equal(revised.revision, 2);
});

test('Release credits freeze ordered author and contributor names without exposing member identifiers', async t => {
  const { owner, path, invite, client } = await workspace(t);
  const { user } = await invite('editor');
  const { user: reviewer } = await invite('viewer', { ...peer, name: 'J Lee', email: 'reviewer@example.test' });
  const { members } = await owner.get(path);
  const publisher = members.find(member => member.role === 'owner');
  const { document } = await owner.post(path + '/documents', { title: 'Method', body: 'Record the temperature.' }, 201);
  const release = { title: 'Results', confirmPublic: true, documentIds: [document.id],
    documentRevisions: { [document.id]: 1 }, authorIds: [user.id, publisher.id], contributorIds: [reviewer.id] };
  const endpoint = path + '/snapshots';
  for (const authorIds of [[], [user.id, user.id], [randomUUID()], [reviewer.id]]) {
    await owner.post(endpoint, { ...release, authorIds }, 400);
  }
  const { snapshot } = await owner.post(endpoint, release, 201);
  assert.deepEqual(snapshot.authors, [peer.name, admin.name]);
  assert.equal(snapshot.author, [peer.name, admin.name].join(', '));
  assert.deepEqual(snapshot.contributors, [reviewer.name]);
  assert.equal(snapshot.publishedBy, admin.name);
  for (const member of members) {
    assert.ok(!JSON.stringify(snapshot).includes(member.id));
    assert.ok(!JSON.stringify(snapshot).includes(member.email));
  }
  await owner.del(path + '/members/' + user.id);
  await owner.post(endpoint, release, 400);
  const reader = client();
  assert.deepEqual((await reader.get('/snapshots/' + snapshot.id)).snapshot, snapshot);
  assert.equal((await reader.get('/snapshots?q=Kim')).snapshots[0].author, snapshot.author);
  const { snapshot: next } = await owner.post(endpoint, { ...release, authorIds: [reviewer.id], contributorIds: [] }, 201);
  assert.deepEqual(next.authors, [reviewer.name]);
  assert.equal(next.publishedBy, admin.name);
  assert.deepEqual((await reader.get('/snapshots/' + snapshot.id)).snapshot, snapshot);
});

test('Blank drafts remain editable but cannot be published even with a summary', async t => {
  const { owner, path } = await workspace(t);
  for (const body of ['', '  \t\n ']) {
    const { document } = await owner.post(path + '/documents', { title: 'Untitled draft', body }, 201);
    const result = await owner.post(path + '/snapshots', {
      title: 'Empty release', summary: 'An abstract', confirmPublic: true,
      documentIds: [document.id], documentRevisions: { [document.id]: 1 },
    }, 400);
    assert.equal(result.code, 'empty_document');
  }
  assert.deepEqual((await owner.get(path)).snapshots, []);
});

test('A historical release without credit metadata retains its original single-author citation', async t => {
  const { project, dir, client } = await workspace(t);
  const id = randomUUID();
  const db = new DatabaseSync(join(dir, 'lab.sqlite'));
  try {
    const content = JSON.stringify({ documents: [{ title: 'Method', body: 'First observation.' }], evidence: [] });
    db.prepare(`INSERT INTO snapshots
        (id,project_id,title,summary,author,published_at,document_count,evidence_count,content)
        VALUES (?,?,?, '',?,?,1,0,?)`)
      .run(id, project.id, 'Historical release', 'Lee, Kim', new Date().toISOString(), content);
  } finally { db.close(); }
  const { snapshot } = await client().get('/snapshots/' + id);
  assert.deepEqual(snapshot.authors, ['Lee, Kim']);
  assert.equal(snapshot.publishedBy, 'Lee, Kim');
  assert.deepEqual(snapshot.contributors, []);
});

test('A private follow-up links visible editions without disclosing either workspace', async t => {
  const {owner, path, invite, client} = await workspace(t);
  const {collaborator: student} = await invite();
  const guest = client();
  const doc = (await owner.post(path + '/documents', {title:'Protocol', body:'Compare two paths.'}, 201)).document;
  const source = (await owner.post(path + '/snapshots', {
    title:'Source edition', documentIds:[doc.id], documentRevisions:{[doc.id]:1},
    nextCheck:'Repeat at noon.', confirmPublic:true,
  }, 201)).snapshot;
  const input = {title:'Private repetition', question:'What happens at noon?', sourceEditionId:source.id};
  const {project} = await student.post('/projects', input, 201);
  assert.equal(project.buildsOn.id, source.id);
  const child = '/projects/' + project.id;
  await owner.get(child, 404);
  await student.get(path, 404);
  const publication = '/snapshots/' + source.id;
  const before = (await guest.get(publication)).snapshot;
  assert.equal(before.followUpStudies, undefined);
  const note = (await student.post(child + '/documents', {title:'Run', body:'Measured at noon.'}, 201)).document;
  const follow = (await student.post(child + '/snapshots', {
    title:'Noon results',documentIds:[note.id],documentRevisions:{[note.id]:1},confirmPublic:true,
  }, 201)).snapshot;
  assert.equal(follow.buildsOn.id,source.id);
  const linked = (await guest.get(publication)).snapshot;
  assert.equal(linked.followUpStudies[0].id,follow.id);
  assert.equal(linked.author,before.author);
  assert.ok(!JSON.stringify(linked).includes(project.title));
  await owner.del(path+'/snapshots/'+source.id,200);
  await student.post('/projects',input,409);
  const visible = (await guest.get('/snapshots/'+follow.id)).snapshot;
  assert.equal(visible.buildsOn,null);
  assert.ok(!JSON.stringify(visible).includes(source.title));
});
