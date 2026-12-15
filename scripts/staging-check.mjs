// Run only against a staging workspace you operate. No cookies, redirects,
// authenticated queries or writes; never print returned data or headers.
import { request } from 'node:https';

function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const [input, ...extra] = process.argv.slice(2);
  let base;
  try { base = new URL(input); }
  catch { throw new Error('Usage: node scripts/staging-check.mjs https://research.example.org'); }
  requireCheck(!extra.length && base.protocol === 'https:' &&
    (input === base.origin || input === base.origin + '/'),
    'Supply the exact canonical HTTPS origin with no path, credentials, query or fragment.');

  const check = (path, method = 'GET') => new Promise((resolve, reject) => {
    const req = request(new URL(path, base), { method, rejectUnauthorized: true,
      signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json, text/html' },
      agent: false }, async res => {
      try {
        requireCheck(res.statusCode === 200, path + ': expected HTTP 200; redirects are not followed.');
        const headers = res.headers;
        const age = headers['strict-transport-security']?.match(/(?:^|;)\s*max-age=(\d+)\s*(?:;|$)/i)?.[1];
        requireCheck(Number(age) >= 31_536_000, path + ': expected at least one year of HSTS.');
        const csp = (headers['content-security-policy'] || '').split(';').map(item => item.trim());
        for (const rule of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'"]) {
          requireCheck(csp.includes(rule), path + ': required content security directive missing: ' + rule);
        }
        requireCheck(headers['x-content-type-options'] === 'nosniff', path + ': expected nosniff.');
        requireCheck(!headers['set-cookie'], path + ': anonymous check unexpectedly set a cookie.');
        if (method === 'HEAD') {
          requireCheck(/^text\/html\b/i.test(headers['content-type'] || ''), path + ': expected HTML.');
          res.resume();
          resolve(null);
          return;
        }
        requireCheck(/^application\/json\b/i.test(headers['content-type'] || ''), path + ': expected JSON.');
        requireCheck((headers['cache-control'] || '').split(',').some(part => part.trim().toLowerCase() === 'no-store'),
          path + ': expected Cache-Control: no-store.');
        const chunks = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          requireCheck(size <= 16384, path + ': response exceeded 16 KiB.');
          chunks.push(chunk);
        }
        let json;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { throw new Error(path + ': response is not valid JSON.'); }
        resolve(json);
      } catch (error) {
        res.destroy();
        reject(error);
      }
    });
    req.once('error', error => reject(new Error(path + ': HTTPS request failed (' + (error.code ?? error.name) + ').')));
    req.end();
  });

  await check('/', 'HEAD');
  const health = await check('/api/health');
  requireCheck(health?.ok === true && Object.keys(health).length === 1, '/api/health: unexpected result.');
  const session = await check('/api/session');
  requireCheck(session?.user === null && session?.setupRequired === false && Object.keys(session).length === 2,
    '/api/session: expected an initialized workspace and a signed-out session.');
  console.log('Staging HTTPS smoke passed: trusted TLS, required headers, healthy initialized workspace, signed-out session.');
}

main().catch(error => {
  console.error('Staging smoke failed:', error.message);
  process.exitCode = 1;
});
