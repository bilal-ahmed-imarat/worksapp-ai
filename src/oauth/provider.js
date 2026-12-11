// OAuth 2.1 authorization server + token checks for the MCP endpoint.
// Flow: Claude registers (DCR) -> sends the employee to /authorize -> employee signs in with their
// WorksApp email + password on OUR page -> we sign in to WorksApp as them and keep only the session
// cookies (never the password) -> Claude gets a gateway token (PKCE S256, short-lived, refreshable).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { db, saveStore, hash, randomToken } from './store.js';
import { WorksAppClient, WorksAppError } from '../worksapp/client.js';
import { audit } from '../guard/audit.js';
import { fetchAccess, ACCESS_MAX_AGE_MS } from '../worksapp/permissions.js';

const CODE_TTL_MS = 60_000;
const PENDING_TTL_MS = 10 * 60_000;
const codes = new Map();    // hash(code) -> { grantId, clientId, redirectUri, challenge, exp }
const pending = new Map();  // txn id -> authorize params (for the sign-in form)
const loginFails = new Map(); // key -> [timestamps]
const liveClients = new Map(); // grantId -> WorksAppClient

export class OAuthError extends Error {
  constructor(error, description, status = 400) { super(description); this.error = error; this.status = status; }
}

// ---- metadata ------------------------------------------------------------
export const resourceUrl = () => `${config.publicUrl}/mcp`;

export function protectedResourceMetadata() {
  return {
    resource: resourceUrl(),
    authorization_servers: [config.publicUrl],
    scopes_supported: ['worksapp', 'offline_access'],
    bearer_methods_supported: ['header'],
  };
}

export function authServerMetadata() {
  const u = config.publicUrl;
  return {
    issuer: u,
    authorization_endpoint: `${u}/authorize`,
    token_endpoint: `${u}/token`,
    registration_endpoint: `${u}/register`,
    revocation_endpoint: `${u}/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['worksapp', 'offline_access'],
  };
}

// ---- redirect URIs -------------------------------------------------------
function redirectAllowed(uri) {
  let u;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return true; // local tools (Inspector, mcp-remote)
  return config.allowedRedirectUris.includes(uri);
}

// ---- dynamic client registration (RFC 7591) --------------------------------
export function registerClient(body) {
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 5) throw new OAuthError('invalid_redirect_uri', 'redirect_uris is required (max 5)');
  const bad = uris.find((x) => !redirectAllowed(x));
  if (bad) throw new OAuthError('invalid_redirect_uri', `Redirect URI not allowed: ${bad}`);
  if (Object.keys(db.clients).length > 500) throw new OAuthError('temporarily_unavailable', 'Too many registered clients', 503);
  const client_id = randomToken(16);
  const client = {
    client_id,
    client_name: String(body.client_name || 'MCP client').slice(0, 100),
    redirect_uris: uris,
    created: Date.now(),
  };
  db.clients[client_id] = client;
  saveStore();
  return {
    ...client,
    client_id_issued_at: Math.floor(client.created / 1000),
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

// ---- /authorize ------------------------------------------------------------
// Validates the request and returns a short-lived transaction id for the sign-in form.
export function startAuthorize(q) {
  let client = db.clients[q.client_id];
  // A client registered before a gateway restart/reset (e.g. mcp-remote caches its client id):
  // re-register it on the spot, but only for a redirect address we allow anyway.
  if (!client && /^[A-Za-z0-9_-]{8,64}$/.test(String(q.client_id || '')) && redirectAllowed(String(q.redirect_uri || ''))) {
    client = { client_id: q.client_id, client_name: 'MCP client', redirect_uris: [q.redirect_uri], created: Date.now() };
    db.clients[q.client_id] = client;
    saveStore();
  }
  if (!client) throw new OAuthError('invalid_client', 'Unknown client. Remove and re-add the connector.');
  if (!client.redirect_uris.includes(q.redirect_uri)) throw new OAuthError('invalid_request', 'redirect_uri does not match the registered one');
  // From here on, errors can be sent back to the client's redirect_uri.
  if (q.response_type !== 'code') throw new OAuthError('unsupported_response_type', 'Only response_type=code is supported');
  if (!q.code_challenge || q.code_challenge_method !== 'S256') throw new OAuthError('invalid_request', 'PKCE with S256 is required');
  const txn = randomToken(18);
  pending.set(txn, {
    clientId: client.client_id, clientName: client.client_name,
    redirectUri: q.redirect_uri, state: q.state || '', challenge: q.code_challenge,
    exp: Date.now() + PENDING_TTL_MS,
  });
  return { txn, clientName: client.client_name };
}

export function getPending(txn) {
  const p = pending.get(txn);
  if (!p || p.exp < Date.now()) { pending.delete(txn); return null; }
  return p;
}

function tooManyFails(key) {
  const now = Date.now();
  const recent = (loginFails.get(key) || []).filter((t) => now - t < 15 * 60_000);
  loginFails.set(key, recent);
  return recent.length >= 5;
}
function noteFail(key) { loginFails.set(key, [...(loginFails.get(key) || []), Date.now()]); }

// Signs the employee in to WorksApp. On success returns the redirect URL with the auth code.
export async function completeSignIn(txn, email, password, ip) {
  const p = getPending(txn);
  if (!p) throw new OAuthError('invalid_request', 'This sign-in page expired. Go back to Claude and click Connect again.');
  email = String(email || '').trim().toLowerCase();
  if (!email || !password) return { error: 'Enter your WorksApp email and password.' };
  if (tooManyFails(`ip:${ip}`) || tooManyFails(`email:${email}`)) {
    return { error: 'Too many failed attempts. Wait 15 minutes and try again.' };
  }
  if (config.allowedEmails.length && !config.allowedEmails.includes(email)) {
    noteFail(`ip:${ip}`);
    audit({ user: email, tool: 'oauth.sign_in', kind: 'auth', outcome: 'denied', error: 'not on ALLOWED_EMAILS' });
    return { error: 'This account is not enabled for WorksApp AI yet. Ask your admin.' };
  }

  const client = new WorksAppClient({ email, password });
  let access;
  try {
    await client.login();
    await client.get('/myday/more', { filter: 'today', type: 'p1', offset: 0, limit: 1 }); // proves the session works
    access = await fetchAccess(client); // role + permission names only
  } catch (e) {
    noteFail(`ip:${ip}`); noteFail(`email:${email}`);
    const detail = e.cause?.code ? `${e.message} (${e.cause.code}${e.cause.hostname ? ' ' + e.cause.hostname : ''})` : e.message;
    audit({ user: email, tool: 'oauth.sign_in', kind: 'auth', outcome: 'denied', error: detail });
    console.error('[sign-in]', email, detail);
    if (e instanceof WorksAppError && e.status === 401) return { error: 'Wrong email or password.' };
    if (e.cause?.code) return { error: `The gateway cannot reach WorksApp (${e.cause.code}). Check the internet connection and WORKSAPP_BASE_URL.` };
    return { error: 'Could not sign in to WorksApp. Try again.' };
  }
  client.password = undefined; // never kept

  pending.delete(txn);
  const grantId = randomToken(12);
  db.grants[grantId] = { email, clientId: p.clientId, cookies: client.exportCookies(), access, created: Date.now() };
  saveStore();
  attachClient(grantId, client);

  const code = randomToken(24);
  codes.set(hash(code), { grantId, clientId: p.clientId, redirectUri: p.redirectUri, challenge: p.challenge, exp: Date.now() + CODE_TTL_MS });
  audit({ user: email, tool: 'oauth.sign_in', kind: 'auth', outcome: 'ok', client: p.clientName, role: access.role });

  const back = new URL(p.redirectUri);
  back.searchParams.set('code', code);
  if (p.state) back.searchParams.set('state', p.state);
  back.searchParams.set('iss', config.publicUrl);
  return { redirect: back.toString() };
}

export function errorRedirect(redirectUri, state, err) {
  const back = new URL(redirectUri);
  back.searchParams.set('error', err.error || 'server_error');
  back.searchParams.set('error_description', err.message);
  if (state) back.searchParams.set('state', state);
  return back.toString();
}

// ---- /token ----------------------------------------------------------------
function issueTokens(grantId, clientId) {
  const access = randomToken(32);
  const refresh = randomToken(32);
  const now = Date.now();
  db.access[hash(access)] = { grantId, clientId, exp: now + config.accessTokenTtlSec * 1000 };
  db.refresh[hash(refresh)] = { grantId, clientId, exp: now + config.refreshTokenTtlDays * 86_400_000 };
  saveStore();
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: config.accessTokenTtlSec,
    refresh_token: refresh,
    scope: 'worksapp offline_access',
  };
}

export function exchangeToken(body) {
  const clientId = body.client_id;
  if (!clientId || !db.clients[clientId]) throw new OAuthError('invalid_client', 'Unknown client', 401);

  if (body.grant_type === 'authorization_code') {
    const key = hash(String(body.code || ''));
    const c = codes.get(key);
    codes.delete(key); // single use
    if (!c || c.exp < Date.now()) throw new OAuthError('invalid_grant', 'Code is invalid or expired');
    if (c.clientId !== clientId || c.redirectUri !== body.redirect_uri) throw new OAuthError('invalid_grant', 'Code was issued to another client');
    const verifier = String(body.code_verifier || '');
    const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
    if (!verifier || expected !== c.challenge) throw new OAuthError('invalid_grant', 'PKCE check failed');
    if (!db.grants[c.grantId]) throw new OAuthError('invalid_grant', 'Sign-in was revoked');
    return issueTokens(c.grantId, clientId);
  }

  if (body.grant_type === 'refresh_token') {
    const key = hash(String(body.refresh_token || ''));
    const r = db.refresh[key];
    delete db.refresh[key]; // rotate
    if (!r || r.exp < Date.now() || r.clientId !== clientId || !db.grants[r.grantId]) {
      saveStore();
      throw new OAuthError('invalid_grant', 'Refresh token is invalid or expired');
    }
    return issueTokens(r.grantId, clientId);
  }

  throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
}

export function revokeToken(token) {
  const key = hash(String(token || ''));
  const t = db.access[key] || db.refresh[key];
  if (t) revokeGrant(t.grantId, 'revoked by client');
}

// ---- MCP endpoint auth -------------------------------------------------------
// Returns { grantId, email, worksapp } for a valid bearer token, or null.
export function authenticate(authHeader) {
  const m = /^Bearer\s+(.+)$/i.exec(String(authHeader || ''));
  if (!m) return null;
  const t = db.access[hash(m[1].trim())];
  if (!t || t.exp < Date.now()) return null;
  const g = db.grants[t.grantId];
  if (!g) return null;
  return { grantId: t.grantId, email: g.email, worksapp: getClient(t.grantId) };
}

// The employee's role + permission names, re-read from WorksApp every 6 hours so role changes
// in WorksApp reach Claude without a reconnect. If WorksApp is briefly unreachable we keep the
// last known list; with no list at all we fail closed (the error reaches the caller).
export async function getAccess(grantId) {
  const g = db.grants[grantId];
  if (!g) throw new Error('Sign-in was revoked');
  if (g.access && Date.now() - g.access.at < ACCESS_MAX_AGE_MS) return g.access;
  try {
    const access = await fetchAccess(getClient(grantId));
    if (db.grants[grantId]) { db.grants[grantId].access = access; saveStore(); }
    if (g.access?.role && g.access.role !== access.role) {
      audit({ user: g.email, tool: 'oauth.access', kind: 'auth', outcome: 'ok', error: `role changed ${g.access.role} -> ${access.role}` });
    }
    return access;
  } catch (e) {
    if (g.access && !(e.status === 401)) return g.access;
    throw e;
  }
}

function attachClient(grantId, client) {
  client.onChange = (cookies) => {
    if (db.grants[grantId]) { db.grants[grantId].cookies = cookies; saveStore(); }
  };
  liveClients.set(grantId, client);
}

function getClient(grantId) {
  let c = liveClients.get(grantId);
  if (!c) {
    const g = db.grants[grantId];
    c = new WorksAppClient({ email: g.email, cookies: g.cookies });
    attachClient(grantId, c);
  }
  return c;
}

// Ends a sign-in: removes its tokens and stored WorksApp session.
export function revokeGrant(grantId, reason) {
  const g = db.grants[grantId];
  if (!g) return;
  delete db.grants[grantId];
  for (const table of [db.access, db.refresh]) {
    for (const [k, v] of Object.entries(table)) if (v.grantId === grantId) delete table[k];
  }
  liveClients.delete(grantId);
  saveStore();
  audit({ user: g.email, tool: 'oauth.revoke', kind: 'auth', outcome: 'ok', error: reason });
}

// Housekeeping: drop expired tokens every 10 minutes.
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const table of [db.access, db.refresh]) {
    for (const [k, v] of Object.entries(table)) if (v.exp < now) { delete table[k]; changed = true; }
  }
  for (const [k, v] of codes) if (v.exp < now) codes.delete(k);
  for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
  if (changed) saveStore();
}, 10 * 60_000).unref();
