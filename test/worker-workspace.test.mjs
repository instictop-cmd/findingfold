// Exercise the full Findingfold workflow through the Cloudflare Worker entry
// point (Workspace Durable Object SQLite), not the Node server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const root = new URL('../', import.meta.url).pathname;
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const setupKey = randomUUID();
const admin = { name: 'Riya Das', email: 'riya@example.test', password: randomUUID() };
const peer = { name: 'Kim Lee', email: 'kim@example.test', password: randomUUID() };

test('The Worker runs the full research workflow on Durable Object SQLite', async t => {
  const persist = await mkdtemp(join(tmpdir(), 'findingfold-worker-'));
  // wrangler.toml sets APP_ORIGIN, so mutations must claim that origin.
  const appOrigin = 'https://findingfold.instictop.workers.dev';
  const child = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', '0',
    '--persist-to', persist, '--var', 'SETUP_KEY:' + setupKey,
    '--var', 'RESEND_API_KEY:local-test-only', '--var', 'MAIL_FROM:test@example.test'],
  { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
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

  function client() {
    let cookie = '';
    return async (method, path, data, expected = 200) => {
      const headers = { accept: 'application/json', ...(cookie && { cookie }) };
      if (method !== 'GET') Object.assign(headers, { origin: appOrigin, 'content-type': 'application/json' });
      const response = await fetch(origin + '/api' + path, {
        method, headers, body: data === undefined ? undefined : JSON.stringify(data),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const payload = await response.json();
      assert.equal(response.status, expected, method + ' ' + path + ' ' + JSON.stringify(payload));
      return payload;
    };
  }
  const owner = client(), collaborator = client(), reader = client();
  const outsider = { name: 'Sam Noor', email: 'sam@example.test', password: randomUUID() };

  assert.deepEqual(await owner('GET', '/session'), { user: null, setupRequired: true });
  const { user } = await owner('POST', '/auth/setup', { ...admin, setupKey });
  assert.equal(user.role, 'admin');
  const { project } = await owner('POST', '/projects', {
    title: 'Campus microclimates', question: 'Does shade change the temperature on the walk to class?',
  }, 201);
  const path = '/projects/' + project.id;
  const { token } = await owner('POST', '/auth/invite', { email: peer.email });
  await collaborator('POST', '/auth/register', { ...peer, token });
  await owner('POST', path + '/members', { email: peer.email, role: 'editor' }, 201);

  const { evidence } = await owner('POST', path + '/evidence', {
    title: 'Ground readings', url: 'https://example.test/ground', stance: 'supports',
  }, 201);
  const { document } = await owner('POST', path + '/documents', {
    title: 'Field note', body: 'Shaded path was 3 degrees cooler.', sourceIds: [evidence.id],
  }, 201);
  const { document: revised } = await collaborator('PATCH', path + '/documents/' + document.id, {
    baseRevision: 1, body: 'Shaded path was 1 degree cooler after matching times.', summary: 'Matched times.',
  });
  assert.equal(revised.revision, 2);
  const conflict = await collaborator('PATCH', path + '/documents/' + document.id, {
    baseRevision: 1, body: 'Stale edit',
  }, 409);
  assert.equal(conflict.code, 'revision_conflict');

  const { snapshot } = await owner('POST', path + '/snapshots', {
    title: 'Cooling paths', nextCheck: 'Repeat at noon.', documentIds: [document.id],
    documentRevisions: { [document.id]: 2 }, evidenceIds: [evidence.id], confirmPublic: true,
  }, 201);
  const published = await reader('GET', '/snapshots/' + snapshot.id);
  assert.equal(published.snapshot.documents[0].revision, 2);
  assert.equal(published.snapshot.evidence[0].title, 'Ground readings');
  assert.ok(!JSON.stringify(published).includes('Stale edit'));

  const outsiderInvite = await owner('POST', '/auth/invite', { email: outsider.email });
  await reader('POST', '/auth/register', { ...outsider, token: outsiderInvite.token });
  const { proposal } = await reader('POST', '/snapshots/' + snapshot.id + '/proposals', {
    body: 'The second walk started an hour later.', confirmShare: true,
  }, 201);
  const decision = 'Good catch; the times are matched in the next edition.';
  await owner('PATCH', path + '/proposals/' + proposal.id, { status: 'accepted', decision });
  const receipt = await reader('GET', '/snapshots/' + snapshot.id + '/proposals');
  assert.equal(receipt.proposals[0].decision, decision);

  // The owner and the contributor each get an in-app notice, and the owner can
  // see and dismiss it. Invitations also queue email for the scheduled sender.
  const ownerNotices = await owner('GET', '/notifications');
  assert.ok(ownerNotices.notifications.some(item => item.kind === 'contribution'));
  await owner('POST', '/notifications/read', {});
  assert.equal((await owner('GET', '/notifications')).unread, 0);
  const readerNotices = await reader('GET', '/notifications');
  assert.ok(readerNotices.notifications.some(item => item.kind === 'decision' && item.body.includes(decision)));

  // Password reset: request does not reveal whether an account exists, the
  // emailed token works once, and old sessions are revoked.
  assert.equal((await owner('GET', '/auth/config')).emailRecovery, true);
  await fetch(origin + '/api/auth/password-reset/request', {
    method: 'POST', headers: { origin: appOrigin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'missing@example.test' }),
  }).then(response => assert.equal(response.status, 200));
  await owner('POST', '/auth/password-reset/request', { email: admin.email });
  const replacement = randomUUID();
  await owner('POST', '/auth/password-reset/confirm', { token: 'not-a-real-token', password: replacement }, 400);
  // Read only the disposable local Worker's outbox. Never send a real email.
  const file = (await readdir(persist, { recursive: true })).find(name => name.endsWith('.sqlite') && name.includes('Workspace'));
  assert.ok(file, 'Local workspace storage was not found');
  const db = new DatabaseSync(join(persist, file), { readOnly: true });
  const messages = db.prepare("SELECT body FROM email_outbox WHERE subject='Reset your Findingfold password'").all();
  db.close();
  assert.equal(messages.length, 1);
  const reset = { token: messages[0].body.match(/reset\?token=([a-f0-9]+)/)[1], password: replacement };
  await owner('POST', '/auth/password-reset/confirm', reset);
  assert.equal((await owner('GET', '/session')).user, null);
  await owner('POST', '/auth/password-reset/confirm', reset, 400);
  await owner('POST', '/auth/login', { ...admin, password: replacement });
  assert.equal((await owner('GET', '/session')).user.email, admin.email);

  await owner('DELETE', path + '/snapshots/' + snapshot.id, {});
  await reader('GET', '/snapshots/' + snapshot.id, undefined, 404);
  assert.equal((await reader('GET', '/contributions')).proposals[0].releaseAvailable, false);
  assert.equal((await owner('GET', path)).snapshots[0].withdrawnAt !== null, true);

  // A second Worker instance against the same persisted storage keeps the data.
  const fresh = client();
  await fresh('POST', '/auth/login', admin, 401);
  await fresh('POST', '/auth/login', { ...admin, password: replacement });
  assert.equal((await fresh('GET', path)).documents[0].revision, 2);
});
