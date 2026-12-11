#!/usr/bin/env node
// HTTP mode (MCP Streamable HTTP) on 127.0.0.1:<PORT>.
//
// AUTH_MODE=oauth (default): each employee signs in with their own WorksApp account.
//   Needs PUBLIC_URL (https tunnel/server address) and STORE_SECRET. MCP endpoint: <PUBLIC_URL>/mcp
// AUTH_MODE=dev: everyone uses the .env account. For localhost testing only.
import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config, assertConfig } from './config.js';

assertConfig('http');
const { createServer, devContext, VERSION } = await import('./server.js');
const oauthMode = config.authMode !== 'dev';
const oauth = oauthMode ? await import('./oauth/provider.js') : null;
const pages = oauthMode ? await import('./oauth/pages.js') : null;
if (oauthMode) (await import('./oauth/store.js')).loadStore();

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 3100);
const SECRET = (process.env.MCP_PATH_SECRET || '').trim();
const MCP_PATH = !oauthMode && SECRET ? `/mcp/${SECRET}` : '/mcp';
const ALLOWED_HOSTS = new Set(
  [`127.0.0.1:${PORT}`, `localhost:${PORT}`, config.publicUrl ? new URL(config.publicUrl).host : '',
    ...(process.env.ALLOWED_HOSTS || '').split(',')]
    .map((h) => h.trim().toLowerCase()).filter(Boolean),
);

// ---- helpers -------------------------------------------------------------------
const FORM_TARGETS = [
  'http://localhost:*', 'http://127.0.0.1:*',
  ...new Set(config.allowedRedirectUris.map((u) => { try { return new URL(u).origin; } catch { return ''; } }).filter(Boolean)),
].join(' ');
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  ...(String(config.publicUrl || '').startsWith('https://') ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};

// Per-IP limit for the endpoints anyone can reach without a token (register, authorize, token, revoke).
const OPEN_LIMIT = Number(process.env.OPEN_LIMIT_PER_MIN || 30);
const openHits = new Map(); // ip -> [timestamps]
function openLimited(ip) {
  const now = Date.now();
  const recent = (openHits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  openHits.set(ip, recent);
  if (openHits.size > 5000) for (const [k, v] of openHits) if (!v.some((t) => now - t < 60_000)) openHits.delete(k);
  return recent.length > OPEN_LIMIT;
}

function json(res, status, obj, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...SECURITY, ...extra });
  res.end(JSON.stringify(obj));
}
function html(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY,
    'X-Frame-Options': 'DENY',
    // form-action also covers the redirect after sign-in, so it must allow the places we send people back to.
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src ${pages?.SCRIPT_HASH || "'none'"}; form-action 'self' ${FORM_TARGETS}; base-uri 'none'; frame-ancestors 'none'`,
  });
  res.end(body);
}
function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...SECURITY });
  res.end();
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 1_000_000) throw new Error('Request too large'); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  const ct = String(req.headers['content-type'] || '');
  if (ct.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  return JSON.parse(raw);
}
// Behind Nginx every request comes from 127.0.0.1, so trust X-Real-IP only from the local proxy.
const clientIp = (req) => {
  const direct = String(req.socket.remoteAddress || '');
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(direct);
  return String((local && (req.headers['x-real-ip'] || req.headers['cf-connecting-ip'])) || direct);
};
const oauthErr = (res, e) => json(res, e.status || 400, { error: e.error || 'server_error', error_description: e.message });

// ---- MCP ---------------------------------------------------------------------
async function handleMcp(req, res, ctx) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  }
  const body = await readBody(req);
  const server = createServer(ctx);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true }); // stateless
  res.on('close', () => { transport.close(); server.close(); });
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}

// ---- router --------------------------------------------------------------------
const httpServer = http.createServer(async (req, res) => {
  const host = String(req.headers.host || '').toLowerCase();
  if (process.env.LOG_REQUESTS === 'true') console.error(`[req] ${new Date().toISOString()} ${req.method} ${req.url.split('?')[0]}`);
  if (!ALLOWED_HOSTS.has(host)) return json(res, 403, { error: `Host not allowed: ${host}` });
  const url = new URL(req.url, `http://${host}`);
  const p = url.pathname;

  try {
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...CORS, ...SECURITY }); return res.end(); }
    if (p === '/health') return json(res, 200, { ok: true, version: VERSION, mode: oauthMode ? 'oauth' : 'dev' });

    if (!oauthMode) {
      if (p !== MCP_PATH) return json(res, 404, { error: 'Not found' });
      return await handleMcp(req, res, await devContext());
    }

    // OAuth discovery
    if (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp') {
      return json(res, 200, oauth.protectedResourceMetadata());
    }
    if (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/openid-configuration') {
      return json(res, 200, oauth.authServerMetadata());
    }

    if (['/register', '/authorize', '/token', '/revoke'].includes(p) && openLimited(clientIp(req))) {
      return json(res, 429, { error: 'slow_down', error_description: 'Too many requests. Please wait a minute.' }, { 'Retry-After': '60' });
    }

    if (p === '/register' && req.method === 'POST') {
      try { return json(res, 201, oauth.registerClient(await readBody(req))); } catch (e) { return oauthErr(res, e); }
    }

    if (p === '/authorize' && req.method === 'GET') {
      const q = Object.fromEntries(url.searchParams);
      try {
        const { txn, clientName } = oauth.startAuthorize(q);
        return html(res, 200, pages.signInPage({ txn, clientName, q: url.searchParams.toString() }));
      } catch (e) {
        if (['invalid_client'].includes(e.error) || e.message.includes('redirect_uri')) return html(res, 400, pages.errorPage(e.message));
        return redirect(res, oauth.errorRedirect(q.redirect_uri, q.state, e));
      }
    }

    if (p === '/authorize' && req.method === 'POST') {
      const form = await readBody(req);
      let txn = form.txn;
      let pend = oauth.getPending(txn);
      if (!pend && form.q) {
        // Page was open across a gateway restart or longer than 10 minutes: start the same request again.
        try { txn = oauth.startAuthorize(Object.fromEntries(new URLSearchParams(form.q))).txn; pend = oauth.getPending(txn); } catch { pend = null; }
      }
      if (!pend) return html(res, 400, pages.errorPage('This sign-in page expired.'));
      const out = await oauth.completeSignIn(txn, form.email, form.password, clientIp(req));
      if (out.redirect) return html(res, 200, pages.connectedPage(out.redirect)); // "Connected ✓", then back to Claude
      return html(res, 200, pages.signInPage({ txn, clientName: pend.clientName, error: out.error, email: form.email, q: form.q }));
    }

    if (p === '/token' && req.method === 'POST') {
      try { return json(res, 200, oauth.exchangeToken(await readBody(req))); } catch (e) { return oauthErr(res, e); }
    }

    if (p === '/revoke' && req.method === 'POST') {
      oauth.revokeToken((await readBody(req)).token);
      return json(res, 200, {});
    }

    if (p === '/mcp') {
      const who = oauth.authenticate(req.headers.authorization);
      if (!who) {
        return json(res, 401, { error: 'invalid_token', error_description: 'Sign in required' }, {
          'WWW-Authenticate': `Bearer resource_metadata="${config.publicUrl}/.well-known/oauth-protected-resource/mcp"`,
        });
      }
      let access;
      try {
        access = await oauth.getAccess(who.grantId);
      } catch (e) {
        if (e.status === 401) {
          oauth.revokeGrant(who.grantId, 'WorksApp session expired');
          return json(res, 401, { error: 'invalid_token', error_description: 'WorksApp sign-in expired' }, {
            'WWW-Authenticate': `Bearer resource_metadata="${config.publicUrl}/.well-known/oauth-protected-resource/mcp"`,
          });
        }
        console.error('[access]', who.email, e.message);
        return json(res, 503, { jsonrpc: '2.0', error: { code: -32000, message: 'Could not read your WorksApp permissions. Try again in a minute.' }, id: null });
      }
      return await handleMcp(req, res, {
        userKey: who.email,
        worksapp: who.worksapp,
        access,
        onSessionExpired: () => oauth.revokeGrant(who.grantId, 'WorksApp session expired'),
      });
    }

    return json(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error('[http]', e);
    if (!res.headersSent) json(res, 400, { error: 'bad_request' });
  }
});

httpServer.listen(PORT, HOST, () => {
  console.error(`[worksapp-gateway] ${oauthMode ? 'OAuth' : 'DEV (shared .env account)'} mode against ${config.baseUrl}`);
  console.error(`[worksapp-gateway] listening on http://${HOST}:${PORT}`);
  if (oauthMode) console.error(`[worksapp-gateway] connector URL for Claude: ${config.publicUrl}/mcp`);
  else console.error(`[worksapp-gateway] MCP endpoint: http://${HOST}:${PORT}${MCP_PATH}`);
});
