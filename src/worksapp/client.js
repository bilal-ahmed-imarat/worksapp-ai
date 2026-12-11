// Talks to WorksApp exactly like the React web app does: a normal Laravel
// web session (session cookie + XSRF token). No changes to WorksApp needed.
//
// Every request is checked against ALLOWED_ROUTES first. Anything not on the
// list (bulk, export, delete, admin...) is refused before it leaves the gateway.

import { config } from '../config.js';

// Method + path pattern. Keep this list short and reviewed.
const ALLOWED_ROUTES = [
  ['GET', /^\/login$/],
  ['POST', /^\/login$/],
  ['GET', /^\/myday\/more$/],                       // My Day list, also used for lead search
  ['GET', /^\/diary\/tasks$/],                      // personal diary to-do notes (NOT lead meetings/calls)
  ['GET', /^\/my-tasks$/],                          // the employee's own meetings + calls ("My Tasks" page), by date
  ['POST', /^\/diary\/tasks\/[0-9a-f-]{36}\/complete$/], // complete one task (by uuid)
  ['POST', /^\/tasks\/store$/],                     // create one task
  ['GET', /^\/myday$/],                            // page HTML: role, permission names, user id, My Day counts + list (nothing else kept)
  ['GET', /^\/more-deals$/],                       // own deals (paged)
  ['GET', /^\/more-clients$/],                     // own clients (paged)
  ['GET', /^\/more-leads$/],                       // own leads (paged)
  ['GET', /^\/more-lead-items$/],                  // own Data Bank items (paged)
  ['GET', /^\/capstone\/inventories$/],            // inventory search (12 per page)
  ['GET', /^\/active\/projects\/list$/],           // active projects
  ['GET', /^\/rebates-data\/more$/],               // own rebates (paged)
];

// HARD DENYLIST (Jadoon, 2026-12-11): the gateway never does bulk activity, whatever the
// employee's WorksApp role allows. Checked BEFORE the allowlist, so a future allowlist
// mistake still cannot reach these. Matches bulk, import/CSV, export/download, delete,
// transfer/share, assign and admin-style routes.
const DENIED_PATTERNS = [
  /bulk/i, /import/i, /csv/i, /export/i, /download/i, /generate-pdf/i,
  /delete|destroy|remove|revert/i, /transfer/i, /share/i, /assign/i,
  /cron/i, /\/(users?|roles|permissions|teams|team-groups|ops|lddr|lead-bank|leads-distribution|configuration[\w-]*|day-structure)(\/|$)/i,
  /^\/(_debugbar|_ignition|development-logs)/i,
];

const CACHE_TTL_MS = Number(process.env.READ_CACHE_SEC ?? 30) * 1000;
const CACHE_MAX = 40;

export class NotAllowedError extends Error {}
export class SessionExpiredError extends Error {
  constructor() { super('Please sign in to WorksApp again: your WorksApp session ended. In Claude open Settings > Connectors > WorksApp > Connect. It takes a few seconds; then ask again.'); this.status = 401; }
}
export class WorksAppError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export class WorksAppClient {
  // password is optional: per-employee clients keep only the session cookies
  // (never the password), and ask the employee to reconnect when WorksApp ends the session.
  constructor({ baseUrl = config.baseUrl, email, password, cookies, onChange } = {}) {
    this.baseUrl = baseUrl;
    this.email = email;
    this.password = password;
    this.cookies = new Map(cookies ? Object.entries(cookies) : []);
    this.loggedIn = this.cookies.size > 0;
    this.onChange = onChange; // called when cookies change, so they can be saved
    // Short read cache (per employee: one client per sign-in). Makes repeat questions and card
    // refreshes instant and spares WorksApp. Any change (POST) empties it, so a save shows at once.
    this.cache = new Map(); // key -> { at, value }
  }

  exportCookies() { return Object.fromEntries(this.cookies); }

  // ---- cookies -----------------------------------------------------------
  _storeCookies(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const line of list) {
      const [pair] = line.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    if (list.length && this.onChange) this.onChange(this.exportCookies());
  }
  _cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  _xsrf() {
    const raw = this.cookies.get('XSRF-TOKEN');
    return raw ? decodeURIComponent(raw) : '';
  }

  // ---- low level -----------------------------------------------------------
  _checkAllowed(method, path) {
    if (method === 'DELETE' || DENIED_PATTERNS.some((re) => re.test(path))) {
      throw new NotAllowedError('That is not available in Claude, for anyone: bulk changes, imports, exports, deletes, transfers and admin actions stay in WorksApp. Nothing was changed.');
    }
    const ok = ALLOWED_ROUTES.some(([m, re]) => m === method && re.test(path));
    if (!ok) throw new NotAllowedError('That is not something I can do from Claude yet. You can do it in WorksApp. Nothing was changed.');
  }

  async _raw(method, path, { query, body, html = false } = {}) {
    this._checkAllowed(method, path);
    if (body && Object.values(body).some((v) => Array.isArray(v) && v.length > 1)) {
      throw new NotAllowedError('Only one record can be changed at a time through Claude, after a yes. Nothing was changed.');
    }
    const url = new URL(this.baseUrl + path);
    if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const headers = {
      Accept: html ? 'text/html' : 'application/json',
      ...(html ? {} : { 'X-Requested-With': 'XMLHttpRequest' }),
      Origin: this.baseUrl,
      Referer: this.baseUrl + '/',
      'User-Agent': 'WorksApp-Claude-Gateway/0.6',
    };
    const cookie = this._cookieHeader();
    if (cookie) headers.Cookie = cookie;
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      headers['X-XSRF-TOKEN'] = this._xsrf();
    }
    const res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000), // never hang a Claude request on a slow WorksApp
    });
    this._storeCookies(res);
    return res;
  }

  // ---- session -------------------------------------------------------------
  async login() {
    if (!this.email || !this.password) throw new SessionExpiredError();
    this.cookies.clear();
    await this._raw('GET', '/login'); // sets XSRF-TOKEN + session cookie
    // remember: true gives a long-lived "remember me" cookie, so the session survives idle time.
    const res = await this._raw('POST', '/login', { body: { email: this.email, password: this.password, remember: true } });
    if (res.status === 422) throw new WorksAppError('WorksApp rejected the email or password', 401);
    if (res.status === 429) throw new WorksAppError('WorksApp is rate-limiting logins, try again later', 429);
    if (![200, 204, 302, 303, 409].includes(res.status)) {
      throw new WorksAppError(`Unexpected login response (HTTP ${res.status})`, res.status);
    }
    const loc = res.headers.get('location') || '';
    if (/\/login(\?|$)/.test(loc)) throw new WorksAppError('WorksApp login failed', 401);
    this.loggedIn = true;
  }

  // Sends a request; signs in first if needed, and once more if the session expired.
  async request(method, path, opts = {}) {
    if (!this.loggedIn) await this.login();
    let res = await this._raw(method, path, opts);
    if (this._sessionExpired(res)) {
      await this.login(); // throws SessionExpiredError when we don't hold a password
      res = await this._raw(method, path, opts);
      if (this._sessionExpired(res)) throw new SessionExpiredError();
    }
    if (res.status === 403) throw new WorksAppError('WorksApp says this account is not allowed to do that', 403);
    if (res.status === 404) throw new WorksAppError('Not found in WorksApp', 404);
    if (res.status === 422) {
      const j = await res.json().catch(() => ({}));
      throw new WorksAppError(`WorksApp validation error: ${JSON.stringify(j.errors || j.message || j)}`, 422);
    }
    if (res.status >= 400) throw new WorksAppError(`WorksApp error (HTTP ${res.status})`, res.status);
    const ct = res.headers.get('content-type') || '';
    if (opts.html) return res.text();
    if (ct.includes('application/json')) return res.json();
    const text = await res.text();
    return text ? { _nonJson: true, status: res.status } : {};
  }

  _sessionExpired(res) {
    if (res.status === 401 || res.status === 419) return true;
    if (res.status === 302 || res.status === 303) {
      return /\/login(\?|$)/.test(res.headers.get('location') || '');
    }
    return false;
  }

  // Reads go through the cache; identical reads that arrive together share one WorksApp call.
  _cached(key, load) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
    const value = load();
    this.cache.set(key, { at: Date.now(), value });
    value.catch(() => this.cache.delete(key));
    if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value); // oldest first
    return value;
  }
  _key(kind, path, query) {
    const q = query ? Object.entries(query).filter(([, v]) => v !== undefined && v !== null).sort(([a], [b]) => a.localeCompare(b)) : [];
    return `${kind} ${path}?${new URLSearchParams(q.map(([k, v]) => [k, String(v)]))}`;
  }
  clearCache() { this.cache.clear(); }

  get(path, query, { fresh = false } = {}) {
    if (fresh) this.cache.delete(this._key('json', path, query));
    return this._cached(this._key('json', path, query), () => this.request('GET', path, { query }));
  }
  getHtml(path, query, { fresh = false } = {}) {
    if (fresh) this.cache.delete(this._key('html', path, query));
    return this._cached(this._key('html', path, query), () => this.request('GET', path, { query, html: true }));
  }
  async post(path, body) {
    this.clearCache();
    try { return await this.request('POST', path, { body }); } finally { this.clearCache(); }
  }
}
