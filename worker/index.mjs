// Cloudflare Workers entry point. Static files come from the ASSETS binding;
// every API request is forwarded to the single Workspace Durable Object so the
// per-request security checks stay in one place.
import { checkOrigin, errorResponse, fail, jsonResponse, readBody, requestBodyLimit, securityHeaders } from './http.mjs';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/favicon.ico', ['favicon.svg', 'image/svg+xml']],
  ['/theme.js', ['theme.js', 'text/javascript']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);

export { Workspace } from './workspace.mjs';

export default {
  async fetch(request, env) {
    const headers = securityHeaders(new Headers(), new URL(request.url).protocol === 'https:');
    try {
      const origin = env.APP_ORIGIN ? new URL(env.APP_ORIGIN) : null;
      const url = new URL(request.url);
      if (url.pathname.startsWith('//') || url.pathname.includes('\\')) {
        fail(400, 'Invalid request path.', 'invalid_path');
      }
      const file = files.get(url.pathname);
      if (file) {
        if (!['GET', 'HEAD'].includes(request.method)) fail(405, 'Use GET.', 'method_not_allowed');
        const asset = await env.ASSETS.fetch(new Request(url.origin + '/' + file[0], { method: 'GET' }));
        if (!asset.ok) throw new Error('asset_missing');
        const body = request.method === 'HEAD' ? null : await asset.arrayBuffer();
        headers.set('Content-Type', file[1] + '; charset=utf-8');
        headers.set('Cache-Control', 'no-cache');
        return new Response(body, { status: 200, headers });
      }
      if (!url.pathname.startsWith('/api/')) fail(404, 'Not found.', 'not_found');
      if (!['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) {
        fail(405, 'Unsupported method.', 'method_not_allowed');
      }
      if (!['GET', 'HEAD'].includes(request.method)) {
        checkOrigin(request, origin?.origin);
        await readBody(request.clone(), requestBodyLimit(url, request.method));
      }
      const response = await env.WORKSPACE.get(env.WORKSPACE.idFromName('workspace')).fetch(request);
      response.headers.forEach((value, key) => {
        if (!headers.has(key) || ['content-type', 'set-cookie', 'location'].includes(key)) headers.set(key, value);
      });
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      return errorResponse(error, headers);
    }
  },

  // Every 10 minutes: deliver queued email through the Workspace database.
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(env.WORKSPACE.get(env.WORKSPACE.idFromName('workspace')).deliverQueuedEmail());
  },
};
