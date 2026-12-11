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
  // v0.7 reports (read only; only a few safe fields are kept from each, see src/tools/reports.js)
  ['GET', /^\/dashboard$/],                         // own KPIs (meetings, new connects, client registration) + sales target achieved
  ['GET', /^\/rebates$/],                           // own rebate totals by status
  ['GET', /^\/reports\/advisor-client-calls$/],     // own booked clients (project, product, amount); phone/CNIC dropped
  // v0.7 inventory: the same project -> category -> unit path Advisors use in WorksApp
  ['GET', /^\/capstone\/construction-wise\/projects$/],
  ['GET', /^\/capstone\/construction-wise\/combined-inventory-categories$/],
  ['GET', /^\/capstone\/construction-wise\/combined-inventories$/],
  // v0.8 team analytics for managers (read only; only name, team, region and counts are kept,
  // see src/tools/team.js). WorksApp scopes these to the advisors the manager can already see.
  ['GET', /^\/reports\/performance-evaluation$/],   // per advisor: cleared amount, P1
  ['GET', /^\/reports\/pc$/],                       // per advisor: calls, meetings, follow-ups, P1-P3, overdue
  ['GET', /^\/reports\/dcr$/],                      // per advisor: client registrations
];

// Query values that would turn a read into a download or export are refused too.
const DENIED_QUERY = /export|download|csv|xlsx|pdf|print/i;          // in a query key
const DENIED_QUERY_VALUE = /^(export|download|csv|xlsx|excel|pdf|print)$/i; // as a whole query value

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
const CACHE_MAX = 150; // per employee; inventory alone can be ~45 entries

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

  async _raw(method, path, { query, body, html = false, inertia = null, timeoutMs = 15_000 } = {}) {
    this._checkAllowed(method, path);
    if (query && Object.entries(query).some(([k, v]) => DENIED_QUERY.test(k) || DENIED_QUERY_VALUE.test(String(v)))) {
      throw new NotAllowedError('That is not available in Claude, for anyone: exports and downloads stay in WorksApp. Nothing was changed.');
    }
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
      'User-Agent': 'WorksApp-Claude-Gateway/0.9',
    };
    if (inertia) {
      // Inertia "partial reload": WorksApp sends only the named props as JSON, not the whole page.
      headers.Accept = 'text/html, application/xhtml+xml';
      headers['X-Requested-With'] = 'XMLHttpRequest';
      headers['X-Inertia'] = 'true';
      headers['X-Inertia-Version'] = this.inertiaVersion || '';
      headers['X-Inertia-Partial-Component'] = inertia.component;
      headers['X-Inertia-Partial-Data'] = inertia.only.join(',');
    }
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
      signal: AbortSignal.timeout(Math.min(timeoutMs, 60_000)), // never hang a Claude request on a slow WorksApp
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
    if (opts.inertia && res.status === 409) return { _inertiaStale: true };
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
  _cached(key, load, ttl = CACHE_TTL_MS) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
    const value = load();
    this.cache.set(key, { at: Date.now(), ttl, value });
    value.catch(() => this.cache.delete(key));
    if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value); // oldest first
    return value;
  }
  _key(kind, path, query) {
    const q = query ? Object.entries(query).filter(([, v]) => v !== undefined && v !== null).sort(([a], [b]) => a.localeCompare(b)) : [];
    return `${kind} ${path}?${new URLSearchParams(q.map(([k, v]) => [k, String(v)]))}`;
  }
  clearCache() { this.cache.clear(); }

  get(path, query, { fresh = false, ttl } = {}) {
    if (fresh) this.cache.delete(this._key('json', path, query));
    return this._cached(this._key('json', path, query), () => this.request('GET', path, { query }), ttl);
  }
  getHtml(path, query, { fresh = false } = {}) {
    if (fresh) this.cache.delete(this._key('html', path, query));
    return this._cached(this._key('html', path, query), () => this.request('GET', path, { query, html: true }));
  }
  // Props of one WorksApp page. Tries a partial reload first (small JSON with only the props
  // asked for); falls back to reading the full page once when WorksApp's asset version changed.
  // Only the props named in `only` are returned; everything else on the page is dropped here.
  getProps(path, query, { component, only, ttl, timeoutMs }) {
    return this._cached(this._key(`props:${component}:${only.join(',')}`, path, query), async () => {
      let page = null;
      if (this.inertiaVersion) {
        const r = await this.request('GET', path, { query, inertia: { component, only }, timeoutMs });
        if (r && !r._inertiaStale && !r._nonJson && r.component === component && r.props) page = r;
      }
      if (!page) {
        const html = await this.request('GET', path, { query, html: true, timeoutMs });
        page = parseInertiaPage(html);
        if (page?.version) this.inertiaVersion = String(page.version);
      }
      if (!page || page.component !== component) throw new WorksAppError('WorksApp did not return the expected page', 502);
      return Object.fromEntries(only.map((k) => [k, page.props?.[k]]));
    }, ttl);
  }

  async post(path, body) {
    this.clearCache();
    try { return await this.request('POST', path, { body }); } finally { this.clearCache(); }
  }
}

// Reads the Inertia page object from a full WorksApp HTML page (data-page="...").
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function parseInertiaPage(html) {
  const m = String(html || '').match(/data-page="([^"]*)"/);
  if (!m) return null;
  const json = m[1].replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) ? String.fromCodePoint(c) : all; }
    return ENT[e.toLowerCase()] ?? all;
  });
  try { return JSON.parse(json); } catch { return null; }
}
