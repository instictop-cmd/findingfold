// The email outbox keeps messages until they are delivered, retries failures,
// and never calls the provider without an API key.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { deliverEmail, initEmail, queueEmail } from '../worker/email.mjs';

function database() {
  const db = new DatabaseSync(':memory:');
  initEmail(db);
  return db;
}

test('Queued email is delivered once and removed from the pending set', async () => {
  const db = database();
  queueEmail(db, { recipient: 'student@college.edu', subject: 'Invitation', body: 'Join at https://example.org/#/register' });
  const calls = [];
  const result = await deliverEmail(db, {
    apiKey: 'test-key', from: 'Findingfold <no-reply@example.org>',
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(result.delivered, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(calls[0].body.to, ['student@college.edu']);
  assert.match(calls[0].body.html, /Open Findingfold/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM email_outbox WHERE sent_at IS NULL').get().n, 0);
  // A second run has nothing left to send.
  assert.equal((await deliverEmail(db, { apiKey: 'test-key', from: 'x@example.org',
    fetchImpl: async () => { throw new Error('should not be called'); } })).delivered, 0);
});

test('A provider failure is retried later, and delivery stops after the attempt limit', async () => {
  const db = database();
  queueEmail(db, { recipient: 'student@college.edu', subject: 'Decision', body: 'Accepted.' });
  const failing = { apiKey: 'test-key', from: 'x@example.org',
    fetchImpl: async () => new Response('nope', { status: 500 }) };
  await deliverEmail(db, failing);
  assert.equal(db.prepare('SELECT attempts, sent_at FROM email_outbox').get().attempts, 1);
  for (let i = 0; i < 10; i++) await deliverEmail(db, failing);
  const row = db.prepare('SELECT attempts, sent_at FROM email_outbox').get();
  assert.equal(row.attempts, 5);
  assert.equal(row.sent_at, null);
});

test('Without an API key nothing is sent or discarded', async () => {
  const db = database();
  queueEmail(db, { recipient: 'student@college.edu', subject: 'Notice', body: 'Hello' });
  const result = await deliverEmail(db, { fetchImpl: async () => { throw new Error('should not be called'); } });
  assert.deepEqual(result, { delivered: 0, pending: true });
  assert.equal(db.prepare('SELECT count(*) AS n FROM email_outbox').get().n, 1);
});
