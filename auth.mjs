import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const day = 86_400_000;
const sessionLifetime = 7 * day;
const invitationLifetime = 2 * day;
const token = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const constantEqual = (a, b) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
const publicUser = ({ id, name, email, role }) => ({ id, name, email, role });
const passwordCost = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
let hashing = 0;

// Bound the number of concurrent, memory-intensive scrypt jobs, even with
// many distinct client addresses. Never hold a DB transaction across await.
async function hashPassword(password, salt, fail) {
  if (hashing >= 4) fail(503, 'Sign-in is busy. Please try again shortly.', 'auth_busy');
  hashing++;
  try {
    return await derive(password, salt, 32, passwordCost);
  } finally {
    hashing--;
  }
}

function validEmail(value, fail) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !email.isWellFormed() ||
      !/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(email)) {
    fail(400, 'Enter a valid email address.', 'invalid_email');
  }
  return email;
}

function validPassword(password, fail) {
  const length = typeof password === 'string' ? [...password].length : 0;
  if (length < 12 || length > 128 || !password.trim() || !password.isWellFormed() ||
      /[\0\r\n]/.test(password)) {
    fail(400, 'Choose a password of 12 to 128 characters.', 'invalid_password');
  }
  return password;
}

function newIdentity(input, fail) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || !name.isWellFormed() || [...name].length > 80 || /\p{Cc}/u.test(name)) {
    fail(400, 'Enter a name of up to 80 characters.', 'invalid_name');
  }
  return { name, email: validEmail(input.email, fail), password: validPassword(input.password, fail) };
}

function atomic(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    work();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Operator-only: not registered as an HTTP endpoint.
export async function resetPassword(db, email, password) {
  const reject = (_status, message) => { throw new Error(message); };
  email = validEmail(email, reject);
  validPassword(password, reject);
  const row = db.prepare('SELECT id FROM users WHERE email=?').get(email);
  if (!row) throw new Error('No matching account in this workspace.');
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt, reject);
  atomic(db, () => {
    const result = db.prepare('UPDATE users SET salt=?, password_hash=? WHERE id=? AND email=?')
      .run(salt, hash, row.id, email);
    if (result.changes !== 1) throw new Error('Account changed. Try again.');
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.id);
  });
}

export function initAuth(db, { secure, setupKey, limit }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin','member')),
      salt BLOB NOT NULL,
      password_hash BLOB NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS session_lookup ON sessions(user_id, expires_at);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
    -- Additive migration: prior accounts remain active without altering users.
    CREATE TABLE IF NOT EXISTS account_suspensions (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      suspended_by TEXT NOT NULL REFERENCES users(id),
      suspended_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS invitations (
      email TEXT PRIMARY KEY,
      digest TEXT UNIQUE NOT NULL,
      invited_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS invitation_expiry ON invitations(expires_at);
  `);
  // Legacy cookie names retained so existing sessions survive the Findingfold rename.
  const cookieName = secure ? '__Host-margin' : 'margin_session';
  const dummySalt = randomBytes(16);
  const dummyPassword = randomBytes(32);
  const needsSetup = () => !db.prepare('SELECT 1 FROM users LIMIT 1').get();
  const account = email => db.prepare('SELECT id FROM users WHERE email=?').get(email);
  const sid = req => {
    const pair = req.headers.cookie?.split(';').map(c => c.trim()).find(c => c.startsWith(cookieName + '='));
    const secret = pair?.slice(cookieName.length + 1);
    return secret && /^[A-Za-z0-9_-]{43}$/.test(secret) ? digest(secret) : '';
  };
  function lookup(req) {
    const hash = sid(req);
    if (!hash) return null;
    return db.prepare(`SELECT u.id, u.name, u.email, u.role FROM users u
      JOIN sessions s ON s.user_id = u.id WHERE s.digest=? AND s.expires_at>?
      AND NOT EXISTS (SELECT 1 FROM account_suspensions a WHERE a.user_id=u.id)`)
      .get(hash, Date.now()) ?? null;
  }

  function cookie(res, secret) {
    const age = secret ? sessionLifetime / 1000 : 0;
    res.setHeader('Set-Cookie', [
      cookieName + '=' + secret, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + age,
      ...(secure ? ['Secure'] : []),
    ].join('; '));
  }
  function revoke(req) {
    db.prepare('DELETE FROM sessions WHERE digest=?').run(sid(req));
  }
  function createSession(req, id, secret) {
    revoke(req);
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    db.prepare(`DELETE FROM sessions WHERE digest IN
      (SELECT digest FROM sessions WHERE user_id=? ORDER BY expires_at DESC LIMIT -1 OFFSET 11)`).run(id);
    db.prepare('INSERT INTO sessions(digest,user_id,expires_at) VALUES (?,?,?)')
      .run(digest(secret), id, now + sessionLifetime);
  }

  async function handle({ url, req, res, user, body, fail, json }) {
    const path = url.pathname;
    if (path === '/api/session') {
      if (req.method !== 'GET') fail(405, 'Use GET.', 'method_not_allowed');
      return json({ user, setupRequired: needsSetup() });
    }
    if (!path.startsWith('/api/auth/')) return false;
    if (req.method !== 'POST') fail(405, 'Use POST.', 'method_not_allowed');
    const input = await body();
    if (path === '/api/auth/logout') {
      revoke(req);
      cookie(res, '');
      return json({ ok: true });
    }
    if (path === '/api/auth/invite') {
      if (!user) fail(401, 'Sign in to invite a researcher.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only admins can invite researchers.', 'forbidden');
      const email = validEmail(input.email, fail);
      const secret = token();
      atomic(db, () => {
        if (account(email)) fail(409, 'This researcher already has an account.', 'already_member');
        db.prepare('DELETE FROM invitations WHERE expires_at<=?').run(Date.now());
        db.prepare(`INSERT INTO invitations(email,digest,invited_by,expires_at) VALUES(?,?,?,?)
          ON CONFLICT(email) DO UPDATE SET digest=excluded.digest, invited_by=excluded.invited_by,
          expires_at=excluded.expires_at`).run(email, digest(secret), user.id, Date.now() + invitationLifetime);
      });
      return json({ token: secret });
    }
    if (path === '/api/auth/suspend' || path === '/api/auth/reactivate') {
      if (!user) fail(401, 'Sign in to manage researcher access.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only admins can manage researcher access.', 'forbidden');
      const email = validEmail(input.email, fail);
      atomic(db, () => {
        const target = db.prepare("SELECT id FROM users WHERE email=? AND role='member'").get(email);
        if (!target) fail(404, 'No eligible researcher account.', 'researcher_not_found');
        if (path === '/api/auth/suspend') {
          db.prepare(`INSERT INTO account_suspensions(user_id,suspended_by,suspended_at) VALUES(?,?,?)
            ON CONFLICT(user_id) DO NOTHING`).run(target.id, user.id, Date.now());
          db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        } else {
          db.prepare('DELETE FROM account_suspensions WHERE user_id=?').run(target.id);
        }
      });
      return json({ ok: true });
    }
    if (path === '/api/auth/login') {
      const email = validEmail(input.email, fail);
      limit('login:' + digest(email), 10, 5 * 60_000);
      const { password } = input;
      if (typeof password !== 'string' || !password || !password.isWellFormed() || [...password].length > 128) {
        fail(400, 'Enter your password.', 'invalid_password');
      }
      const row = db.prepare('SELECT id,name,email,role,salt,password_hash FROM users WHERE email=?').get(email);
      const candidate = await hashPassword(password, row?.salt ?? dummySalt, fail);
      if (!timingSafeEqual(candidate, row?.password_hash ?? dummyPassword) || !row) {
        fail(401, 'Email or password is incorrect.', 'invalid_credentials');
      }
      const secret = token();
      atomic(db, () => {
        // An operator reset or suspension must win against a login in flight.
        if (!db.prepare(`SELECT 1 FROM users u WHERE u.id=? AND u.password_hash=?
          AND NOT EXISTS (SELECT 1 FROM account_suspensions a WHERE a.user_id=u.id)`)
          .get(row.id, row.password_hash)) {
          fail(401, 'Email or password is incorrect.', 'invalid_credentials');
        }
        createSession(req, row.id, secret);
      });
      cookie(res, secret);
      return json({ user: publicUser(row) });
    }

    const setup = path === '/api/auth/setup';
    if (!setup && path !== '/api/auth/register') return false;
    const { name, email, password } = newIdentity(input, fail);
    const inviteHash = digest(typeof input.token === 'string' ? input.token.trim() : '');
    function checkAdmission() {
      if (setup) {
        if (!needsSetup()) fail(409, 'The workspace has already been set up.', 'already_configured');
        if (setupKey && (typeof input.setupKey !== 'string' || !constantEqual(input.setupKey, setupKey))) {
          fail(403, 'The setup key is incorrect.', 'invalid_setup_key');
        }
      } else {
        const invited = db.prepare('SELECT 1 FROM invitations WHERE email=? AND digest=? AND expires_at>?')
          .get(email, inviteHash, Date.now());
        if (!invited || account(email)) {
          fail(403, 'The invitation has expired or does not match this email.', 'invalid_invitation');
        }
      }
    }
    checkAdmission();
    const salt = randomBytes(16);
    const hash = await hashPassword(password, salt, fail);
    const identity = { id: randomUUID(), name, email, role: setup ? 'admin' : 'member' };
    const secret = token();
    atomic(db, () => {
      // Admission may have changed while scrypt ran; consume it exactly once.
      checkAdmission();
      if (!setup) db.prepare('DELETE FROM invitations WHERE digest=?').run(inviteHash);
      db.prepare('INSERT INTO users(id,name,email,role,salt,password_hash,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(identity.id, name, email, identity.role, salt, hash, Date.now());
      createSession(req, identity.id, secret);
    });
    cookie(res, secret);
    return json({ user: identity });
  }
  return { lookup, handle };
}
