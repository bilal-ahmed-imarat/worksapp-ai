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
  complete_task: ['tasks.diary', 'tasks.complete'],
  create_task: ['tasks.store'],
  list_my_deals: ['more_deals'],
  list_my_clients: ['more_clients'],
  list_my_leads: ['more_leads'],
  list_my_data_bank: ['more.leads.bank.items'],
  search_inventory: ['capstone.inventories'],
  list_projects: ['active-projects'],
  list_my_rebates: ['rebates.more-data'],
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

// HTML of any WorksApp Inertia page -> { role, permissions: [route names] }. Throws if not found.
export function parseAccess(html) {
  const m = String(html || '').match(/data-page="([^"]*)"/);
  if (!m) throw new Error('WorksApp page did not include permissions');
  const page = JSON.parse(decodeEntities(m[1]));
  const auth = page?.props?.auth || {};
  const raw = Array.isArray(auth.permissions) ? auth.permissions : Object.values(auth.permissions || {});
  const permissions = [...new Set(raw.map((p) => (typeof p === 'string' ? p : p?.name)).filter((p) => typeof p === 'string'))];
  const role = typeof auth.user?.role === 'string' ? auth.user.role : auth.user?.role?.name || 'Unknown';
  return { role, permissions };
}

export async function fetchAccess(worksapp) {
  const html = await worksapp.getHtml(ACCESS_PAGE, { filter: 'today' });
  return { ...parseAccess(html), at: Date.now() };
}

export function canUse(access, tool) {
  const need = TOOL_GATES[tool];
  if (!need || !access) return false; // fail closed
  const have = new Set(access.permissions || []);
  return need.every((p) => have.has(p));
}

export function allowedTools(access) {
  return Object.keys(TOOL_GATES).filter((t) => canUse(access, t));
}
