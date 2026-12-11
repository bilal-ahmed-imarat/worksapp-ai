// Read-only lists of the employee's own records. Each one calls the same endpoint the
// WorksApp web app uses when you scroll that screen, so WorksApp decides whose data is
// returned (own records; managers also see their team). Small pages only: no exports.
import { z } from 'zod';
import { guarded } from './helpers.js';
import { canUse } from '../worksapp/permissions.js';
import { config } from '../config.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { cardUri } from '../ui/registry.js';
import { compactRecord, compactUnit, compactRebate, countBy, clean, todayPk } from './format.js';

const MAX_OFFSET = config.maxRows * 10; // paging stops here: Claude is for working records, not for copying lists
const STEPS = ['p1', 'kyc', 'booking_form', 'receiving_report', 'p3'];

const paging = {
  limit: z.number().int().min(1).max(config.maxRows).default(10).describe(`How many to return (max ${config.maxRows})`),
  offset: z.number().int().min(0).max(MAX_OFFSET).default(0).describe('Skip this many (paging)'),
};
const search = z.string().trim().min(2).max(60).optional().describe('Part of a name, or a Lead ID');

const matches = (q) => (r) => !q || String(r.lead_id ?? r.id) === q || String(r.name || '').toLowerCase().includes(q.toLowerCase());

function summarize(noun, items, { more, offset, limit, extra = '' }) {
  const real = items.filter((i) => !i.test_data);
  const byStep = countBy(real.filter((i) => i.step), 'step');
  const steps = Object.entries(byStep).map(([k, v]) => `${v} ${k}`).join(', ');
  const tests = items.length - real.length;
  return `${items.length} ${noun}${extra}${steps ? `: ${steps}` : ''}` +
    (tests ? `. ${tests} look like test entries` : '') +
    (more ? `. More available: call again with offset ${offset + limit}.` : '.');
}

// Fetches one page from a WorksApp "more-*" endpoint. When we must filter on our side
// (search the server ignores, or step), we read a bigger window, still capped.
async function fetchPage(ctx, path, { offset, limit, serverQuery = {}, filter }) {
  const window = filter ? Math.min(config.maxRows * 2, 40) : limit + 1;
  const data = await ctx.worksapp.get(path, { offset, limit: window, ...serverQuery });
  const rows = (Array.isArray(data) ? data : []).slice(0, window);
  const kept = filter ? rows.filter(filter) : rows;
  const more = filter ? rows.length === window || kept.length > limit : rows.length > limit;
  return { rows: kept.slice(0, limit), more, scanned: rows.length, nextOffset: offset + (filter ? rows.length : limit) };
}

function recordTool(server, ctx, { name, title, description, path, noun, withStep = false, serverSearch = false }) {
  server.registerTool(
    name,
    {
      title,
      description,
      inputSchema: {
        search,
        ...(withStep ? { step: z.enum(STEPS).optional().describe('Only this deal step') } : {}),
        ...paging,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, name, 'read', async ({ search: q, step, limit, offset }) => {
      const filters = [];
      if (q) filters.push(matches(q)); // double-check on our side even when WorksApp searches
      if (step) filters.push((r) => r.step === step);
      const filter = filters.length ? (r) => filters.every((f) => f(r)) : null;
      const page = await fetchPage(ctx, path, {
        offset, limit, filter,
        serverQuery: serverSearch && q ? { search: q } : {},
      });
      const items = page.rows.map(compactRecord).map(clean);
      const extra = (q ? ` matching "${q}"` : '') + (step ? ` at step ${step}` : '');
      const summary = summarize(noun, items, { more: page.more, offset, limit: page.nextOffset - offset, extra });
      return {
        result: clean({ summary, items, next_offset: page.more ? page.nextOffset : undefined }),
        recordIds: items.map((i) => i.lead_id),
        rows: items.length,
      };
    }),
  );
}

export function registerListTools(server, ctx) {
  recordTool(server, ctx, {
    name: 'list_my_deals',
    title: 'My deals',
    description: "List the employee's own deals (client journeys) with their step (P1, KYC, Booking form, Receiving report, P3) and status. Newest activity first. Can filter by step or name.",
    path: '/more-deals', noun: 'deal(s)', withStep: true, serverSearch: true,
  });
  recordTool(server, ctx, {
    name: 'list_my_clients',
    title: 'My clients',
    description: "List the employee's own clients with their current deal step and next action (call, meeting, ...).",
    path: '/more-clients', noun: 'client(s)', withStep: true, serverSearch: true,
  });
  recordTool(server, ctx, {
    name: 'list_my_leads',
    title: 'My leads',
    description: "List the employee's own leads (not yet clients) with their next action and time. Can filter by name or Lead ID.",
    path: '/more-leads', noun: 'lead(s)',
  });
  recordTool(server, ctx, {
    name: 'list_my_data_bank',
    title: 'My Data Bank',
    description: "List items in the employee's own Data Bank (raw contacts not yet converted to leads). Names and IDs only.",
    path: '/more-lead-items', noun: 'Data Bank item(s)', serverSearch: true,
  });

  server.registerTool(
    'list_projects',
    {
      title: 'Active projects',
      // Only point to the inventory tool when this employee can actually use it.
      description: 'List the active WorksApp projects (name, code, id).' +
        (canUse(ctx.access, 'search_inventory') ? ' Use the id with search_inventory.' : '') +
        (canUse(ctx.access, 'find_units') ? ' To find available units by budget, use find_units (it takes a project name).' : '') +
        (!canUse(ctx.access, 'search_inventory') && !canUse(ctx.access, 'find_units') ? ' Unit search is not available for this role in Claude: say "That is not something I can do from Claude yet. You can do it in WorksApp."' : ''),
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'list_projects', 'read', async () => {
      const data = await ctx.worksapp.get('/active/projects/list');
      const projects = (Array.isArray(data) ? data : []).slice(0, 50).map((p) => ({ id: Number(p.id), name: p.name, code: p.project_code }));
      return { result: { summary: `${projects.length} active project(s).`, projects }, rows: projects.length };
    }),
  );

  server.registerTool(
    'search_inventory',
    {
      title: 'Search inventory',
      description:
        'Find available units (shops, offices, apartments, hotel suites ...) with size and price, 12 per page. ' +
        'Filter by project (id from list_projects), unit type and bedrooms. Prices are shown exactly as WorksApp stores them.',
      inputSchema: {
        project_id: z.number().int().positive().optional().describe('Project id from list_projects'),
        type: z.string().trim().max(40).optional().describe('Unit type, e.g. Office, Residential, Hotel Suites, Commercial'),
        beds: z.string().trim().max(10).optional().describe('Bedrooms, e.g. 2B'),
        page: z.number().int().min(1).max(10).default(1).describe('Page number (12 units per page)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'search_inventory', 'read', async ({ project_id, type, beds, page }) => {
      // WorksApp filters by project on its side; type and beds are filtered here, within the page.
      const data = await ctx.worksapp.get('/capstone/inventories', { page, ...(project_id ? { project_id } : {}) });
      const rows = Array.isArray(data?.data) ? data.data : [];
      const lastPage = Number(data?.meta?.last_page) || page;
      const units = rows
        .map(compactUnit)
        .filter((u) => !type || String(u.type || '').toLowerCase().includes(type.toLowerCase()))
        .filter((u) => !beds || String(u.beds || '').toLowerCase() === beds.toLowerCase())
        .map(clean);
      const filtered = (type || beds) ? ` (filtered from ${rows.length} on this page)` : '';
      const summary = `${units.length} unit(s) on page ${page} of ${lastPage}${filtered}.` +
        (page < lastPage ? ` More: call again with page ${page + 1}.` : '');
      return {
        result: clean({ summary, page, last_page: lastPage, units, note: 'Prices as stored in WorksApp; confirm before quoting to a client.' }),
        recordIds: units.map((u) => u.code),
        rows: units.length,
      };
    }),
  );

  const rebateCfg = {
    title: 'My rebates',
    description: "The employee's own rebate requests: totals by status (pending, in progress, paid, rejected) and the latest requests with amount and category.",
    inputSchema: {
      status: z.string().trim().max(30).optional().describe('Only this status, e.g. inProgress, approved, rejected'),
      page: z.number().int().min(1).max(10).default(1),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  };
  const rebateHandler = guarded(ctx, 'list_my_rebates', 'read', async ({ status, page }) => {
    const perms = new Set(ctx.access?.permissions || []);
    let totals = null;
    if (perms.has('rebates.index') && page === 1) {
      const props = await ctx.worksapp.getProps('/rebates', null, { component: 'RebateDashboard/index', only: ['rebateDashboard'], ttl: 5 * 60_000 }).catch(() => null);
      const d = props?.rebateDashboard;
      if (d && typeof d === 'object') {
        const k = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
        totals = { total: k(d.total_rebate), pending: k(d.pending_rebate), in_progress: k(d.inprogress_rebate), paid: k(d.paid_rebate), rejected: k(d.rejected_rebate) };
      }
    }
    const data = await ctx.worksapp.get('/rebates-data/more', { page });
    const all = (Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []).slice(0, config.maxRows);
    const items = all
      .filter((r) => !status || String(r.status || '').toLowerCase().replace(/[\s_]/g, '') === status.toLowerCase().replace(/[\s_]/g, ''))
      .map(compactRebate).map(clean);
    const byStatus = countBy(items, 'status');
    const summary = (totals ? `${totals.total} rebate request(s): ${totals.pending} pending, ${totals.in_progress} in progress, ${totals.paid} paid, ${totals.rejected} rejected. ` : '') +
      `${items.length} shown` + (items.length ? ` (${Object.entries(byStatus).map(([k, v]) => `${v} ${k}`).join(', ')})` : '') + '.';
    const seg = totals ? [['Paid', totals.paid, 'ok'], ['In progress', totals.in_progress, 'info'], ['Pending', totals.pending, 'wait'], ['Rejected', totals.rejected, 'hot']] : [];
    return {
      result: clean({ summary, totals: totals || undefined, as_of: todayPk(), items }),
      structured: {
        card: 'report', kind: 'rebates', title: 'My rebates', sub: 'Rebate requests', hero: totals ? totals.total : items.length, hero_label: 'requests',
        tiles: totals ? [{ value: totals.paid, label: 'paid', kind: 'ok' }, { value: totals.in_progress, label: 'in progress', kind: 'info' }, { value: totals.pending, label: 'pending', kind: totals.pending ? 'wait' : '' }] : [],
        sections: [
          ...(totals && totals.total ? [{ type: 'stack', label: `${totals.total} rebate requests`, items: seg.filter(([, v]) => v).map(([l, v, kind]) => ({ label: `${l} ${v}`, pct: Math.round((v / totals.total) * 100), kind })) }] : []),
          items.length ? { type: 'rows', label: 'Latest', items: items.slice(0, 5).map((i) => ({ name: i.name, meta: [i.category, i.created].filter(Boolean).join(' · '), right: i.amount ? `PKR ${Number(i.amount).toLocaleString('en-US')}` : '', pill: i.status, pillKind: /paid|approved/i.test(i.status || '') ? 'ok' : /reject/i.test(i.status || '') ? 'hot' : /progress/i.test(i.status || '') ? 'info' : 'wait' })) }
            : { type: 'box', kind: 'soft', text: 'No rebate requests yet.' },
          { type: 'box', kind: 'soft', text: 'Read only: rebates are requested and approved in WorksApp.' },
        ],
        buttons: totals?.pending ? [{ label: `Show pending (${totals.pending})`, message: 'Show my pending rebates.', primary: true }] : [],
      },
      recordIds: items.map((i) => i.id), rows: items.length,
    };
  });
  const rebateUri = cardUri('report');
  if (rebateUri) registerAppTool(server, 'list_my_rebates', { ...rebateCfg, _meta: { ui: { resourceUri: rebateUri } } }, rebateHandler);
  else server.registerTool('list_my_rebates', rebateCfg, rebateHandler);
}
