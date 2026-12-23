// College Google Workspace sign-in. Only verified accounts in the configured
// college domains are admitted; Google access tokens are never stored.
const GOOGLE_ENDPOINTS = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  keys: 'https://www.googleapis.com/oauth2/v3/certs',
};
const encoder = new TextEncoder();
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const fromB64url = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');

function settingValue(db, key) {
  return db.prepare('SELECT value FROM workspace_settings WHERE key=?').get(key)?.value;
}
// Administrators can allow verified college accounts to join on first Google
// sign-in. Configured domains win; otherwise the deployment's domains apply.
function selfSignupAllowed(db, email, deploymentDomains) {
  if (settingValue(db, 'google_signup') !== '1') return false;
  const configured = (settingValue(db, 'signup_domains') || '')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const allowed = configured.length ? configured : deploymentDomains;
  return allowed.some(domain => email.endsWith('@' + domain.toLowerCase()));
}

function cookieValue(req, name) {
  const pair = req.headers.get('cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(name + '='));
  return pair?.slice(name.length + 1) ?? '';
}

// endpoints is only supplied by the local fake-Google preflight.
export function createGoogleAuth({ db, clientId, clientSecret, allowedDomains, createSession, publicUser, endpoints }) {
  const GOOGLE_AUTH = endpoints?.auth || GOOGLE_ENDPOINTS.auth;
  const GOOGLE_TOKEN = endpoints?.token || GOOGLE_ENDPOINTS.token;
  const GOOGLE_KEYS = endpoints?.keys || GOOGLE_ENDPOINTS.keys;
  const domains = allowedDomains.map(domain => domain.trim().toLowerCase()).filter(Boolean);
  if (!clientId || !clientSecret || !domains.length) return null;

  async function verify(idToken) {
    const [header, payload, signature] = idToken.split('.');
    if (!header || !payload || !signature) throw new Error('invalid_token');
    const { kid, alg } = JSON.parse(new TextDecoder().decode(fromB64url(header)));
    if (alg !== 'RS256') throw new Error('invalid_token');
    const keys = await (await fetch(GOOGLE_KEYS)).json();
    const jwk = keys.keys?.find(key => key.kid === kid);
    if (!jwk) throw new Error('invalid_token');
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(signature), encoder.encode(header + '.' + payload));
    if (!valid) throw new Error('invalid_token');
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (claims.aud !== clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) ||
        claims.exp * 1000 < Date.now() || claims.email_verified !== true) {
      throw new Error('invalid_token');
    }
    const email = String(claims.email ?? '').toLowerCase();
    if (!domains.some(domain => email.endsWith('@' + domain))) throw new Error('domain_not_allowed');
    const name = String(claims.name ?? email.split('@')[0]).replace(/\p{Cc}/gu, '').trim().slice(0, 80) || email.split('@')[0];
    return { email, subject: String(claims.sub), name };
  }

  async function sha256(value) {
    if (!value) return '';
    return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  }

  return async function handle(req, res, fail, json, url) {
    const secure = url.protocol === 'https:';
    const stateCookie = secure ? '__Host-oauth_state' : 'oauth_state';
    const sessionCookie = secure ? '__Host-margin' : 'margin_session';
    if (url.pathname === '/api/auth/google/start') {
      const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
      const challenge = b64url(await crypto.subtle.digest('SHA-256', encoder.encode(state)));
      const target = new URL(GOOGLE_AUTH);
      target.search = new URLSearchParams({
        client_id: clientId, redirect_uri: url.origin + '/api/auth/google/callback',
        response_type: 'code', scope: 'openid email profile', state,
        code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
        hd: domains[0],
      });
      res.headers.append('Set-Cookie',
        `${stateCookie}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`);
      // The browser client reads JSON and navigates itself; a 302 here would
      // be followed cross-origin by fetch and fail the CORS check.
      return json({ redirect: target.toString() });
    }
    if (url.pathname !== '/api/auth/google/callback') fail(404, 'Not found.', 'not_found');
    if (req.method !== 'GET') fail(405, 'Use GET.', 'method_not_allowed');
    const state = url.searchParams.get('state') ?? '';
    const expected = cookieValue(req, stateCookie);
    res.headers.append('Set-Cookie',
      `${stateCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
    if (!state || state !== expected) fail(400, 'Sign-in expired. Try again.', 'oauth_state');
    if (url.searchParams.get('error')) fail(400, 'Google sign-in was cancelled.', 'oauth_cancelled');
    const tokenResponse = await fetch(GOOGLE_TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: url.searchParams.get('code') ?? '', client_id: clientId, client_secret: clientSecret,
        redirect_uri: url.origin + '/api/auth/google/callback',
        grant_type: 'authorization_code', code_verifier: state,
      }),
    });
    if (!tokenResponse.ok) fail(401, 'Google sign-in failed. Try again.', 'oauth_failed');
    const tokens = await tokenResponse.json();
    let identity;
    try { identity = await verify(tokens.id_token); } catch (error) {
      if (error.message === 'domain_not_allowed') fail(403, 'Use your college Google account.', 'domain_not_allowed');
      fail(401, 'Google sign-in could not be verified.', 'oauth_failed');
    }
    let account = db.prepare(`SELECT u.id, u.name, u.email, u.role FROM users u
      LEFT JOIN oauth_identities o ON o.user_id=u.id
      WHERE u.email=? OR (o.provider=? AND o.subject=?)`)
      .get(identity.email, 'google', identity.subject);
    if (!account) {
      // An invitation for this exact college address admits it on first sign-in.
      const invited = db.prepare('SELECT 1 FROM invitations WHERE email=? AND expires_at>?')
        .get(identity.email, Date.now());
      const auto = !invited && selfSignupAllowed(db, identity.email, domains);
      if (!invited && !auto) {
        fail(403, 'No workspace account for this email yet. Ask an administrator for an invitation or to enable college sign-up.', 'account_not_invited');
      }
      const id = crypto.randomUUID();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const passwordHash = crypto.getRandomValues(new Uint8Array(32));
      db.transactionSync(() => {
        db.prepare('INSERT INTO users(id,name,email,role,salt,password_hash,created_at) VALUES(?,?,?,?,?,?,?)')
          .run(id, identity.name, identity.email, 'member', salt, passwordHash, Date.now());
        if (invited) db.prepare('DELETE FROM invitations WHERE email=?').run(identity.email);
        db.prepare(`INSERT INTO oauth_identities(user_id,provider,subject,email,created_at) VALUES(?,?,?,?,?)
          ON CONFLICT(provider,subject) DO UPDATE SET email=excluded.email`)
          .run(id, 'google', identity.subject, identity.email, Date.now());
      });
      account = { id, name: identity.name, email: identity.email, role: 'member' };
    }
    if (db.prepare('SELECT 1 FROM account_suspensions WHERE user_id=?').get(account.id)) {
      fail(403, 'This account is suspended.', 'account_suspended');
    }
    const secret = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const secretDigest = await sha256(secret);
    const oldDigest = await sha256(cookieValue(req, sessionCookie));
    db.transactionSync(() => createSession(oldDigest, account.id, secretDigest));
    db.prepare(`INSERT INTO oauth_identities(user_id,provider,subject,email,created_at) VALUES(?,?,?,?,?)
      ON CONFLICT(provider,subject) DO UPDATE SET email=excluded.email`)
      .run(account.id, 'google', identity.subject, identity.email, Date.now());
    res.headers.append('Set-Cookie',
      `${sessionCookie}=${secret}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure ? '; Secure' : ''}`);
    res.headers.set('Location', '/');
    return json({ user: publicUser(account) }, 303);
  };
}
