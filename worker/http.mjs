// Request pipeline shared by every Worker route. It mirrors the Node server:
// strict origin and JSON checks for mutations, a bounded body and safe errors.

export class RequestError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function fail(status, message, code = 'request_error') {
  throw new RequestError(status, message, code);
}

export function securityHeaders(headers, secure) {
  headers.set('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
    "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'",
    "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '));
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'same-origin');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('Cache-Control', 'no-store');
  if (secure) headers.set('Strict-Transport-Security', 'max-age=31536000');
  return headers;
}

export function checkOrigin(req, origin) {
  const supplied = req.headers.get('origin');
  const expected = origin || 'http://' + req.headers.get('host');
  const site = req.headers.get('sec-fetch-site');
  if (supplied !== expected || (site && site !== 'same-origin')) {
    fail(403, 'Use this workspace’s own address to make changes.', 'origin_required');
  }
}

export const uploadBodyLimit = 8 * 1024 * 1024;
export function requestBodyLimit(url, method) {
  return method === 'POST' && /^\/api\/projects\/[^/]+\/evidence$/u.test(url.pathname) ? uploadBodyLimit : 256 * 1024;
}

export async function readBody(req, sizeLimit = 256 * 1024) {
  const type = req.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(type) ||
      (req.headers.get('content-encoding') && req.headers.get('content-encoding') !== 'identity')) {
    fail(415, 'Send an application/json request.', 'json_required');
  }
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > sizeLimit) fail(413, 'The request is too large.', 'body_too_large');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > sizeLimit) fail(413, 'The request is too large.', 'body_too_large');
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail(400, 'Enter a valid JSON object.', 'invalid_json');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    fail(400, 'Enter a valid JSON object.', 'invalid_json');
  }
  return data;
}

export function jsonResponse(data, status = 200, headers = new Headers()) {
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(error, headers) {
  if (error instanceof RequestError) {
    if (error.retryAfter) headers.set('Retry-After', String(error.retryAfter));
    return jsonResponse({ error: error.message, code: error.code }, error.status, headers);
  }
  // Never log passwords, invite links, researcher data or SQL parameters.
  console.error('Request failed: ' + (error?.stack || error) + ' cause: ' + (error?.cause?.stack || ''));
  return jsonResponse({ error: 'The workspace could not complete this request.', code: 'internal_error' }, 500, headers);
}
