// The local Node server uses scrypt from node:crypto. Workers swap in a
// portable implementation (Web Crypto PBKDF2) through configureAuthCrypto.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const day = 86_400_000;
const sessionLifetime = 7 * day;
const invitationLifetime = 2 * day;
const token = () => randomBytes(32).toString('base64url');
// Web Crypto hashing is asynchronous on Workers; Node's sync digest stays the default.
let digest = value => createHash('sha256').update(value).digest('hex');
// Equality for setup keys. Hashing here is synchronous on Node; Workers use
// the configured digest, so this helper is only used where digest is sync.
const constantEqual = (a, b) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
const publicUser = ({ id, name, email, role }) => ({ id, name, email, role });
const passwordCost = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
let hashing = 0;

const nodeDerive = promisify(scrypt);
let derivePassword = (password, salt) => nodeDerive(password, salt, 32, passwordCost);
let comparePassword = (candidate, expected) => timingSafeEqual(candidate, expected);
let randomSalt = () => randomBytes(16);
let compareSecret = constantEqual;

// Replace the password primitives when running outside Node. The callback
// receives functions that create a salt and derive and compare 32-byte keys.
export function configureAuthCrypto({ salt, derive, compare, hash, compareSecret: compareSecretImpl }) {
  if (salt) randomSalt = salt;
  if (derive) derivePassword = derive;
  if (compare) comparePassword = compare;
  if (hash) digest = hash;
  if (compareSecretImpl) compareSecret = compareSecretImpl;
}

// Bound the number of concurrent, memory-intensive scrypt jobs, even with
// many distinct client addresses. Never hold a DB transaction across await.
async function hashPassword(password, salt, fail) {
  if (hashing >= 4) fail(503, 'Sign-in is busy. Please try again shortly.', 'auth_busy');
  hashing++;
  try {
    return await derivePassword(password, salt);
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

const defaultPolicy = { operator: 'SRM AP research workspace', contactEmail: '', retentionDays: 365 };
function setting(db, key) {
  return db.prepare('SELECT value FROM workspace_settings WHERE key=?').get(key)?.value;
}
function putSetting(db, key, value) {
  db.prepare(`INSERT INTO workspace_settings(key,value) VALUES(?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(key, String(value));
}
function signupSettings(db) {
  const signupDomains = (setting(db, 'signup_domains') || '').split(',').map(value => value.trim()).filter(Boolean);
  return {
    openSignup: setting(db, 'open_signup') === '1',
    googleSignup: setting(db, 'google_signup') === '1',
    libraryPrivate: setting(db, 'library_private') === '1',
    signupDomains,
  };
}
function policySettings(db) {
  const days = Number(setting(db, 'retention_days'));
  return {
    operator: setting(db, 'policy_operator') || defaultPolicy.operator,
    contactEmail: setting(db, 'policy_contact') || defaultPolicy.contactEmail,
    retentionDays: Number.isInteger(days) && days >= 30 && days <= 3650 ? days : defaultPolicy.retentionDays,
    updatedAt: setting(db, 'policy_updated_at') || null,
  };
}
function cleanDomains(value, fail) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const domains = (raw ? raw.split(/[\s,]+/u) : []).filter(Boolean).map(domain => domain.replace(/^@/u, ''));
  if (domains.length > 20 || domains.join(',').length > 500)
    fail(400, 'Enter up to 20 allowed email domains.');
  for (const domain of domains) {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(domain) || domain.length > 253)
      fail(400, 'Enter allowed email domains like srmap.edu.in.');
  }
  return [...new Set(domains)];
}

// Hosts with synchronous transaction support (Node SQLite, Durable Object
// SQLite) provide db.transactionSync; the default keeps the original behavior.
function atomic(db, work) {
  if (db.transactionSync) return db.transactionSync(work);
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
  const salt = randomSalt();
  const hash = await hashPassword(password, salt, reject);
  await atomic(db, () => {
    const result = db.prepare('UPDATE users SET salt=?, password_hash=? WHERE id=? AND email=?')
      .run(salt, hash, row.id, email);
    if (result.changes !== 1) throw new Error('Account changed. Try again.');
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.id);
  });
}

// Worker email recovery uses the same password rules and configured key derivation as login.
export async function changePasswordWithToken(db, key, password, fail) {
  validPassword(password, fail);
  const lookup = db.prepare('SELECT user_id FROM password_resets WHERE digest=? AND used_at IS NULL AND expires_at>?');
  const invalid = () => fail(400, 'This reset link is invalid or has expired.', 'invalid_reset');
  if (!lookup.get(key, Date.now())) invalid();
  const salt = randomSalt();
  const hash = await hashPassword(password, salt, fail);
  atomic(db, () => {
    // Recheck after async hashing so concurrent requests cannot consume a link twice.
    const row = lookup.get(key, Date.now());
    if (!row) invalid();
    db.prepare('UPDATE users SET salt=?, password_hash=? WHERE id=?').run(salt, hash, row.user_id);
    db.prepare('DELETE FROM password_resets WHERE user_id=?').run(row.user_id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.user_id);
  });
  return { ok: true };
}

export function initAuth(db, { secure, setupKey, limit, google, emailRecovery = false, onInvitation }) {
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
    CREATE TABLE IF NOT EXISTS workspace_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;
  `);
  // Legacy cookie names retained so existing sessions survive the Findingfold rename.
  const cookieName = secure ? '__Host-margin' : 'margin_session';
  const dummySalt = randomSalt();
  const dummyPassword = randomBytes(32);
  const needsSetup = () => !db.prepare('SELECT 1 FROM users LIMIT 1').get();
  const account = email => db.prepare('SELECT id FROM users WHERE email=?').get(email);
  // Node exposes headers as an object; the Fetch API uses a Headers instance.
  const header = (req, name) => typeof req.headers.get === 'function' ? req.headers.get(name) : req.headers[name];
  const sid = req => {
    const pair = header(req, 'cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(cookieName + '='));
    const secret = pair?.slice(cookieName.length + 1);
    if (!secret || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return '';
    return digest(secret);
  };
  async function lookup(req) {
    const hash = await sid(req);
    if (!hash) return null;
    const user = db.prepare(`SELECT u.id, u.name, u.email, u.role FROM users u
      JOIN sessions s ON s.user_id = u.id WHERE s.digest=? AND s.expires_at>?
      AND NOT EXISTS (SELECT 1 FROM account_suspensions a WHERE a.user_id=u.id)`)
      .get(hash, Date.now());
    // JSON renders undefined as {}, so a signed-out session must be explicit null.
    return user ?? null;
  }

  function cookie(res, secret) {
    const age = secret ? sessionLifetime / 1000 : 0;
    const value = [
      cookieName + '=' + secret, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + age,
      ...(secure ? ['Secure'] : []),
    ].join('; ');
    if (typeof res.setHeader === 'function') res.setHeader('Set-Cookie', value);
    else res.headers.append('Set-Cookie', value);
  }
  async function revoke(req) {
    db.prepare('DELETE FROM sessions WHERE digest=?').run(await sid(req));
  }
  // Session writes stay synchronous so they can run inside a transaction; the
  // digests are prepared before the transaction starts.
  function createSession(oldDigest, id, secretDigest) {
    db.prepare('DELETE FROM sessions WHERE digest=?').run(oldDigest);
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
    db.prepare(`DELETE FROM sessions WHERE digest IN
      (SELECT digest FROM sessions WHERE user_id=? ORDER BY expires_at DESC LIMIT -1 OFFSET 11)`).run(id);
    db.prepare('INSERT INTO sessions(digest,user_id,expires_at) VALUES (?,?,?)')
      .run(secretDigest, id, now + sessionLifetime);
  }

  async function handle({ url, req, res, user, body, fail, json: answer }) {
    const path = url.pathname;
    if (path === '/api/session') {
      if (req.method !== 'GET') fail(405, 'Use GET.', 'method_not_allowed');
      return answer({ user, setupRequired: needsSetup() });
    }
    if (path === '/api/auth/config') {
      if (req.method !== 'GET') fail(405, 'Use GET.', 'method_not_allowed');
      const signup = signupSettings(db);
      return answer({ ...(emailRecovery && { emailRecovery }), google: Boolean(google), setupRequired: needsSetup(),
        openSignup: signup.openSignup, googleSignup: signup.googleSignup,
        libraryPrivate: signup.libraryPrivate, signupDomains: signup.signupDomains });
    }
    if (path === '/api/workspace-policy') {
      if (req.method !== 'GET') fail(405, 'Use GET.', 'method_not_allowed');
      return answer({ policy: policySettings(db) });
    }
    if (path === '/api/admin/dashboard') {
      if (req.method !== 'GET') fail(405, 'Use GET.', 'method_not_allowed');
      if (!user) fail(401, 'Sign in to open the admin dashboard.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only workspace admins can open the admin dashboard.', 'forbidden');
      const users = db.prepare(`SELECT u.id, u.name, u.email, u.role, u.created_at AS createdAt,
          EXISTS(SELECT 1 FROM account_suspensions a WHERE a.user_id=u.id) AS suspended,
          (SELECT count(*) FROM project_members m WHERE m.user_id=u.id) AS projectCount
        FROM users u ORDER BY CASE u.role WHEN 'admin' THEN 0 ELSE 1 END, u.created_at, u.id`).all()
        .map(row => ({ ...row, suspended: Boolean(row.suspended) }));
      const invitations = db.prepare(`SELECT i.email, i.expires_at AS expiresAt, u.name AS invitedBy
        FROM invitations i JOIN users u ON u.id=i.invited_by
        WHERE i.expires_at>? ORDER BY i.expires_at, i.email`).all(Date.now());
      const signup = signupSettings(db);
      const policy = policySettings(db);
      return answer({ users, invitations, settings: {
        openSignup: signup.openSignup, googleSignup: signup.googleSignup,
        libraryPrivate: signup.libraryPrivate, signupDomains: signup.signupDomains.join(', '),
        policyOperator: policy.operator, policyContactEmail: policy.contactEmail,
        retentionDays: policy.retentionDays, policyUpdatedAt: policy.updatedAt,
      } });
    }
    if (path.startsWith('/api/auth/google')) {
      if (!google) fail(404, 'College sign-in is not configured.', 'oauth_unavailable');
      // OAuth routes may answer with a redirect header and no JSON body.
      const json = (data, status) => { answer(data, status); return true; };
      return google(req, res, fail, json, url);
    }
    if (!path.startsWith('/api/auth/')) return false;
    if (req.method !== 'POST') fail(405, 'Use POST.', 'method_not_allowed');
    const input = await body();
    if (path === '/api/auth/logout') {
      await revoke(req);
      cookie(res, '');
      return answer({ ok: true });
    }
    if (path === '/api/auth/invite') {
      if (!user) fail(401, 'Sign in to invite a researcher.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only admins can invite researchers.', 'forbidden');
      const email = validEmail(input.email, fail);
      const secret = token();
      const secretDigest = await digest(secret);
      await atomic(db, () => {
        if (account(email)) fail(409, 'This researcher already has an account.', 'already_member');
        db.prepare('DELETE FROM invitations WHERE expires_at<=?').run(Date.now());
        db.prepare(`INSERT INTO invitations(email,digest,invited_by,expires_at) VALUES(?,?,?,?)
          ON CONFLICT(email) DO UPDATE SET digest=excluded.digest, invited_by=excluded.invited_by,
          expires_at=excluded.expires_at`).run(email, secretDigest, user.id, Date.now() + invitationLifetime);
        onInvitation?.(email, secret, user);
      });
      return answer({ token: secret });
    }
    if (path === '/api/auth/signup-settings') {
      if (!user) fail(401, 'Sign in to change signup settings.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only workspace admins can change signup settings.', 'forbidden');
      if (typeof input.openSignup !== 'boolean') fail(400, 'Choose whether self-signup is open.');
      const current = signupSettings(db);
      const googleSignup = input.googleSignup === undefined ? current.googleSignup : input.googleSignup;
      if (typeof googleSignup !== 'boolean') fail(400, 'Choose whether Google self-signup is open.');
      const libraryPrivate = input.libraryPrivate === undefined ? current.libraryPrivate : input.libraryPrivate;
      if (typeof libraryPrivate !== 'boolean') fail(400, 'Choose whether the public library requires sign-in.');
      const signupDomains = cleanDomains(input.signupDomains, fail);
      await atomic(db, () => {
        putSetting(db, 'open_signup', input.openSignup ? '1' : '0');
        putSetting(db, 'google_signup', googleSignup ? '1' : '0');
        putSetting(db, 'library_private', libraryPrivate ? '1' : '0');
        putSetting(db, 'signup_domains', signupDomains.join(','));
      });
      return answer({ openSignup: input.openSignup, googleSignup, libraryPrivate,
        signupDomains: signupDomains.join(', ') });
    }
    if (path === '/api/auth/policy-settings') {
      if (!user) fail(401, 'Sign in to change workspace policies.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only workspace admins can change workspace policies.', 'forbidden');
      const operator = typeof input.operator === 'string' ? input.operator.trim() : '';
      if (!operator || operator.length > 120 || !operator.isWellFormed() || /\p{Cc}/u.test(operator))
        fail(400, 'Enter an operator or workspace name up to 120 characters.');
      const rawContact = typeof input.contactEmail === 'string' ? input.contactEmail.trim() : '';
      const contactEmail = rawContact ? validEmail(rawContact, fail) : '';
      if (!Number.isSafeInteger(input.retentionDays) || input.retentionDays < 30 || input.retentionDays > 3650)
        fail(400, 'Retention review period must be between 30 and 3650 days.');
      const updatedAt = new Date().toISOString();
      await atomic(db, () => {
        putSetting(db, 'policy_operator', operator);
        putSetting(db, 'policy_contact', contactEmail);
        putSetting(db, 'retention_days', input.retentionDays);
        putSetting(db, 'policy_updated_at', updatedAt);
      });
      return answer({ policy: policySettings(db) });
    }
    if (path === '/api/auth/suspend' || path === '/api/auth/reactivate') {
      if (!user) fail(401, 'Sign in to manage researcher access.', 'unauthorized');
      if (user.role !== 'admin') fail(403, 'Only admins can manage researcher access.', 'forbidden');
      const email = validEmail(input.email, fail);
      await atomic(db, () => {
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
      return answer({ ok: true });
    }
    if (path === '/api/auth/login') {
      const email = validEmail(input.email, fail);
      limit('login:' + email, 10, 5 * 60_000);
      const { password } = input;
      if (typeof password !== 'string' || !password || !password.isWellFormed() || [...password].length > 128) {
        fail(400, 'Enter your password.', 'invalid_password');
      }
      const row = db.prepare('SELECT id,name,email,role,salt,password_hash FROM users WHERE email=?').get(email);
      const candidate = await hashPassword(password, row?.salt ?? dummySalt, fail);
      if (!comparePassword(candidate, row?.password_hash ?? dummyPassword) || !row) {
        fail(401, 'Email or password is incorrect.', 'invalid_credentials');
      }
      const secret = token();
      const secretDigest = await digest(secret);
      const oldDigest = await sid(req);
      await atomic(db, () => {
        // An operator reset or suspension must win against a login in flight.
        if (!db.prepare(`SELECT 1 FROM users u WHERE u.id=? AND u.password_hash=?
          AND NOT EXISTS (SELECT 1 FROM account_suspensions a WHERE a.user_id=u.id)`)
          .get(row.id, row.password_hash)) {
          fail(401, 'Email or password is incorrect.', 'invalid_credentials');
        }
        createSession(oldDigest, row.id, secretDigest);
      });
      cookie(res, secret);
      return answer({ user: publicUser(row) });
    }

    if (path === '/api/auth/password') {
      if (!user) fail(401, 'Sign in to change your password.', 'unauthorized');
      const row = db.prepare('SELECT salt, password_hash FROM users WHERE id=?').get(user.id);
      if (!row) fail(401, 'Sign in again to change your password.', 'unauthorized');
      const candidate = await hashPassword(String(input.currentPassword ?? ''), row.salt, fail);
      if (!comparePassword(candidate, row.password_hash)) {
        fail(401, 'Your current password is incorrect.', 'invalid_credentials');
      }
      const password = validPassword(input.newPassword, fail);
      const salt = randomSalt();
      const hash = await hashPassword(password, salt, fail);
      await atomic(db, () => {
        const changed = db.prepare('UPDATE users SET salt=?, password_hash=? WHERE id=? AND password_hash=?')
          .run(salt, hash, user.id, row.password_hash);
        if (changed.changes !== 1) fail(409, 'The account changed. Try again.', 'account_changed');
        // Other devices must sign in again with the new password.
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      });
      cookie(res, '');
      return answer({ ok: true });
    }

    const setup = path === '/api/auth/setup';
    if (!setup && path !== '/api/auth/register') return false;
    const { name, email, password } = newIdentity(input, fail);
    const inviteToken = typeof input.token === 'string' ? input.token.trim() : '';
    const inviteHash = await digest(inviteToken);
    function checkAdmission() {
      if (setup) {
        if (!needsSetup()) fail(409, 'The workspace has already been set up.', 'already_configured');
        if (setupKey && (typeof input.setupKey !== 'string' || !compareSecret(input.setupKey, setupKey))) {
          fail(403, 'The setup key is incorrect.', 'invalid_setup_key');
        }
      } else if (inviteToken) {
        const invited = db.prepare('SELECT 1 FROM invitations WHERE email=? AND digest=? AND expires_at>?')
          .get(email, inviteHash, Date.now());
        if (!invited || account(email)) {
          fail(403, 'The invitation has expired or does not match this email.', 'invalid_invitation');
        }
      } else {
        const signup = signupSettings(db);
        if (!signup.openSignup) fail(403, 'An invitation is required to join this workspace.', 'invitation_required');
        if (account(email)) fail(409, 'This email already has an account.', 'already_member');
        if (signup.signupDomains.length && !signup.signupDomains.some(domain => email.endsWith('@' + domain)))
          fail(403, 'Self-signup is open only for allowed college email domains.', 'email_domain_not_allowed');
      }
    }
    checkAdmission();
    const salt = randomSalt();
    const hash = await hashPassword(password, salt, fail);
    const identity = { id: randomUUID(), name, email, role: setup ? 'admin' : 'member' };
    const secret = token();
    const secretDigest = await digest(secret);
    const oldDigest = await sid(req);
    await atomic(db, () => {
      // Admission may have changed while scrypt ran; consume it exactly once.
      checkAdmission();
      if (!setup && inviteToken) db.prepare('DELETE FROM invitations WHERE digest=?').run(inviteHash);
      db.prepare('INSERT INTO users(id,name,email,role,salt,password_hash,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(identity.id, name, email, identity.role, salt, hash, Date.now());
      createSession(oldDigest, identity.id, secretDigest);
    });
    cookie(res, secret);
    return answer({ user: identity });
  }
  return { lookup, handle, onSessionCreated: createSession };
}
