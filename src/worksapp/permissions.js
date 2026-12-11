// Which tools an employee gets, based on their own WorksApp permissions.
//
// WorksApp uses Spatie-style permissions where each permission name is a Laravel route name.
// Every WorksApp page carries the signed-in user's permission list in its Inertia props.
// We read that list from the My Day page and keep ONLY the role name and permission names.
// Everything else on that page (phone, CNIC, SIP password, ...) is dropped right here and
// never stored, logged or sent to Claude.

// tool -> WorksApp route names the employee must have (all of them). Unknown tool = hidden.
export const TOOL_GATES = {
  my_access: [],
  get_my_day: ['myday.more-data'],
  find_lead: ['myday.more-data'],
  list_my_tasks: ['tasks.diary'],
  list_my_schedule: ['my.tasks'],
  complete_task: ['tasks.complete'],
  create_task: ['tasks.store'],
  list_my_deals: ['more_deals'],
  list_my_clients: ['more_clients'],
  list_my_leads: ['more_leads'],
  list_my_data_bank: ['more.leads.bank.items'],
  search_inventory: ['capstone.inventories'],
  list_projects: ['active-projects'],
  list_my_rebates: ['rebates.more-data'],
  // v0.7 reports and inventory (read only, own data)
  my_performance: ['dashboard'],
  find_units: ['capstone.construction-wise-projects', 'capstone.combined-inventory-categories', 'capstone.combined-inventories'],
  my_pipeline: ['more_deals'],
  my_overdue: ['myday.more-data'],
  week_in_review: ['my.tasks'],
  my_bookings: ['reports.advisor_client_calls'],
  lead_profile: ['myday.more-data'],
  // v0.8 team analytics: only roles that already see other advisors' reports in WorksApp
  team_leaderboard: ['reports.performance_evaluation'],
  team_activity: ['reports.pc'],
  // v0.9 data for custom dashboards: offered when the role has ANY of the dataset reports; each dataset is checked again inside
  report_data: { any: ['reports.advisor_client_calls', 'my.tasks', 'more_deals', 'reports.performance_evaluation', 'reports.pc', 'reports.dcr'] },
};

const ACCESS_PAGE = '/myday';
export const ACCESS_MAX_AGE_MS = 6 * 3600_000; // re-read permissions every 6 hours

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#039': "'", '#39': "'" };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function readPage(html) {
  const m = String(html || '').match(/data-page="([^"]*)"/);
  if (!m) throw new Error('WorksApp page did not include permissions');
  return JSON.parse(decodeEntities(m[1]));
}

// HTML of any WorksApp Inertia page -> { role, permissions: [route names], userId }. Throws if not found.
// userId is only used to double-check that rows WorksApp returns belong to this employee.
export function parseAccess(html, page = readPage(html)) {
  const auth = page?.props?.auth || {};
  const raw = Array.isArray(auth.permissions) ? auth.permissions : Object.values(auth.permissions || {});
  const permissions = [...new Set(raw.map((p) => (typeof p === 'string' ? p : p?.name)).filter((p) => typeof p === 'string'))];
  const role = typeof auth.user?.role === 'string' ? auth.user.role : auth.user?.role?.name || 'Unknown';
  const id = Number(auth.user?.id);
  return { role, permissions, ...(Number.isInteger(id) && id > 0 ? { userId: id } : {}) };
}

// The My Day page (/myday?filter=today) in ONE call: access + today's counts + today's list.
// Only these fields are kept; the rest of the page (phone, CNIC, SIP password...) is dropped here.
export function parseMyDayPage(html) {
  const page = readPage(html);
  const p = page?.props || {};
  const n = (v) => (v === undefined || v === null || v === '' ? null : /^\d+$/.test(String(v)) ? Number(v) : String(v)); // "99+" stays text
  return {
    access: { ...parseAccess(null, page), at: Date.now() },
    counts: { today: n(p.count?.today), done: n(p.count?.done), overdue: n(p.count?.overdue) },
    date: typeof p.dates?.current?.value === 'string' ? p.dates.current.value : null,
    rows: Array.isArray(p.leadsdata) ? p.leadsdata : [],
  };
}

export async function fetchAccess(worksapp) {
  const html = await worksapp.getHtml(ACCESS_PAGE, { filter: 'today' }, { fresh: true });
  const page = readPage(html);
  if (page?.version) worksapp.inertiaVersion = String(page.version); // lets report pages load as small partial JSON
  return { ...parseAccess(null, page), at: Date.now() };
}

export async function fetchMyDayPage(worksapp, opts) {
  return parseMyDayPage(await worksapp.getHtml(ACCESS_PAGE, { filter: 'today' }, opts));
}

export function canUse(access, tool) {
  const need = TOOL_GATES[tool];
  if (!need || !access) return false; // fail closed
  const have = new Set(access.permissions || []);
  if (need.any) return need.any.some((p) => have.has(p));
  return need.every((p) => have.has(p));
}

export function allowedTools(access) {
  return Object.keys(TOOL_GATES).filter((t) => canUse(access, t));
}
