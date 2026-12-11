// Data for custom dashboards (v0.9, Jadoon chose "totals plus capped rows", 2026-12-11).
// report_data hands Claude tidy numbers so it can draw whatever dashboard the employee asks
// for. Same rules as every report:
//  - only datasets whose WorksApp report this employee's role already has (checked per dataset),
//  - scope is WorksApp's own (the employee's login), own rows re-checked where rows carry an owner,
//  - safe fields only: never phone, CNIC, email, staff lists or ids of other staff,
//  - up to 3 months per call; totals and groups are free, raw rows are capped at 200 per call
//    and MAX_DATA_ROWS_PER_DAY per employee per day (default 1000), so nothing can be paged out in bulk,
//  - read only; no export or download route is ever called, and no file is produced by the gateway.
import { z } from 'zod';
import { guarded, UserError } from './helpers.js';
import { todayPk, compactRecord, looksLikeTestData, addDays } from './format.js';
import { compactBooking, scanList, weekStart, checkRange } from './reports.js';
import { loadSchedule } from './schedule.js';
import { readReport, pickPerf, pickPc, pickDcr, monthRange } from './team.js';
import { takeRows } from '../guard/limits.js';
import { config } from '../config.js';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const MAX_GROUPS = 100;

// Splits [from, to] into calendar months (team reports are read month by month for "month" groups).
function monthsIn(from, to) {
  const out = [];
  let ym = from.slice(0, 7);
  while (`${ym}-01` <= to) {
    const r = monthRange(ym, to);
    out.push({ ym, start: r.start < from ? from : r.start, end: r.end > to ? to : r.end });
    const [y, m] = ym.split('-').map(Number);
    ym = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return out;
}
async function teamRows(ctx, path, pick, from, to, monthly, map) {
  const parts = monthly ? monthsIn(from, to) : [{ ym: null, start: from, end: to }];
  const all = await Promise.all(parts.map(async (p) => (await readReport(ctx, path, p.start, p.end, pick)).rows.map((r) => ({ ...(p.ym ? { month: p.ym } : {}), ...map(r) }))));
  return all.flat();
}

export const DATASETS = {
  my_bookings: {
    perm: 'reports.advisor_client_calls', ranged: true, dims: ['day', 'week', 'month', 'project', 'product', 'status'], sums: ['amount', 'size_sqft'],
    about: 'your booked clients: date, client, lead_id, project, product, status, size_sqft, amount (PKR)',
    async load(ctx, from, to) {
      const all = [];
      for (let page = 1; page <= 8; page++) {
        const props = await ctx.worksapp.getProps('/reports/advisor-client-calls', { start_date: from, end_date: to, page }, { component: 'Reports/index', only: ['reports'], ttl: 5 * 60_000 });
        const rows = Array.isArray(props.reports?.data) ? props.reports.data : [];
        for (const r of rows) { if (ctx.access?.userId && r.wid !== undefined && Number(r.wid) !== ctx.access.userId) continue; all.push(compactBooking(r)); }
        if (!props.reports?.next_page_url || !rows.length) break;
      }
      return all.filter((b) => b.date && b.date >= from && b.date <= to && !looksLikeTestData(b.client));
    },
  },
  my_schedule: {
    perm: 'my.tasks', ranged: true, dims: ['day', 'week', 'month', 'type', 'status'], sums: [],
    about: 'your meetings and calls: date, time, type (meeting|call), lead_id, lead_name, status (done|open)',
    async load(ctx, from, to) {
      return (await loadSchedule(ctx, from, to)).map((t) => ({ date: t.date, time: t.time, type: t.type, lead_id: t.lead_id, lead_name: t.name, status: t.done ? 'done' : 'open' }));
    },
  },
  my_pipeline: {
    perm: 'more_deals', ranged: false, dims: ['step', 'month', 'next_action'], sums: [],
    about: 'your open deals now (dates ignored): lead_id, name, step (P1|KYC|Booking form|Receiving report|P3), next_action, date (of the next action)',
    async load(ctx) {
      const { rows } = await scanList(ctx, '/more-deals', {}, { pageSize: 100, maxPages: 3 });
      return rows.map(compactRecord).filter((i) => !i.test_data).map((i) => ({ lead_id: i.lead_id, name: i.name, step: i.step, next_action: i.status, date: i.date }));
    },
  },
  team_performance: {
    perm: 'reports.performance_evaluation', ranged: true, dims: ['advisor', 'team', 'region', 'month'], sums: ['cleared_amount', 'p1'],
    about: 'advisors WorksApp shows you: advisor, team, region, cleared_amount (PKR), p1',
    load: (ctx, from, to, monthly) => teamRows(ctx, '/reports/performance-evaluation', pickPerf, from, to, monthly, (r) => ({ advisor: r.name, team: r.team, region: r.region, cleared_amount: r.cleared_amount, p1: r.p1 })),
  },
  team_activity: {
    perm: 'reports.pc', ranged: true, dims: ['advisor', 'region', 'month'], sums: ['calls', 'meetings', 'followups', 'overdue', 'p1', 'p2', 'p3'],
    about: 'advisors WorksApp shows you: advisor, region, calls, meetings, followups, overdue, p1, p2, p3 (slow in WorksApp: about 30 s)',
    load: (ctx, from, to, monthly) => teamRows(ctx, '/reports/pc', pickPc, from, to, monthly, (r) => ({ advisor: r.name, region: r.region, calls: r.calls, meetings: r.meetings, followups: r.followups, overdue: r.overdue, p1: r.p1, p2: r.p2, p3: r.p3 })),
  },
  team_registrations: {
    perm: 'reports.dcr', ranged: true, dims: ['advisor', 'team', 'month'], sums: ['client_registrations'],
    about: 'advisors WorksApp shows you: advisor, team, client_registrations',
    load: (ctx, from, to, monthly) => teamRows(ctx, '/reports/dcr', pickDcr, from, to, monthly, (r) => ({ advisor: r.name, team: r.team, client_registrations: r.client_registrations })),
  },
};

// The value of one grouping dimension for one row.
function dimValue(row, dim) {
  if (dim === 'day') return row.date || null;
  if (dim === 'week') return row.date ? weekStart(row.date) : null;
  if (dim === 'month') return row.month || (row.date ? row.date.slice(0, 7) : null);
  return row[dim] ?? null;
}
export function aggregate(rows, dims, sums) {
  const total = { count: rows.length, ...Object.fromEntries(sums.map((s) => [s, 0])) };
  const groups = new Map();
  for (const r of rows) {
    for (const s of sums) total[s] += Number(r[s]) || 0;
    if (!dims.length) continue;
    const keyVals = dims.map((d) => dimValue(r, d));
    const key = JSON.stringify(keyVals);
    let g = groups.get(key);
    if (!g) { g = { ...Object.fromEntries(dims.map((d, i) => [d, keyVals[i]])), count: 0, ...Object.fromEntries(sums.map((s) => [s, 0])) }; groups.set(key, g); }
    g.count++;
    for (const s of sums) g[s] += Number(r[s]) || 0;
  }
  const time = dims.some((d) => ['day', 'week', 'month'].includes(d));
  const list = [...groups.values()].sort(time
    ? (a, b) => JSON.stringify(dims.map((d) => a[d])).localeCompare(JSON.stringify(dims.map((d) => b[d])))
    : (a, b) => (sums[0] ? b[sums[0]] - a[sums[0]] : 0) || b.count - a.count);
  return { total, groups: list };
}

export function registerDataTools(server, ctx) {
  const have = new Set(ctx.access?.permissions || []);
  const mine = Object.keys(DATASETS).filter((k) => have.has(DATASETS[k].perm));
  if (!mine.length) return;
  const dims = [...new Set(mine.flatMap((k) => DATASETS[k].dims))];
  const handler = guarded(ctx, 'report_data', 'read', async ({ dataset, from, to, group_by, include_rows, limit, sort_by, order }) => {
    const ds = DATASETS[dataset];
    if (!ds || !have.has(ds.perm)) throw new UserError('Your WorksApp role does not include that report, so it is not available in Claude.');
    const bad = (group_by || []).filter((d) => !ds.dims.includes(d));
    if (bad.length) throw new UserError(`${dataset} can be grouped by ${ds.dims.join(', ')} (not ${bad.join(', ')}).`);
    const today = todayPk();
    const end = to || today; const start = from || `${end.slice(0, 7)}-01`;
    if (ds.ranged) { checkRange(start, end); if (start > today && dataset !== 'my_schedule') throw new UserError('That range is in the future.'); }
    const monthly = (group_by || []).includes('month');
    const rows = await ds.load(ctx, start, end > today && dataset !== 'my_schedule' ? today : end, monthly);
    const { total, groups } = aggregate(rows, group_by || [], ds.sums);
    const out = { dataset, about: ds.about, ...(ds.ranged ? { from: start, to: end } : { as_of: today }), totals: total };
    if (group_by?.length) { out.groups = groups.slice(0, MAX_GROUPS); if (groups.length > MAX_GROUPS) out.groups_left_out = groups.length - MAX_GROUPS; }
    if (include_rows) {
      const want = Math.min(limit, config.maxDataRowsPerCall, rows.length);
      const sorted = sort_by ? [...rows].sort((a, b) => { const x = a[sort_by]; const y = b[sort_by]; const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? '')); return order === 'asc' ? c : -c; }) : rows;
      const q = takeRows(ctx.userKey, want);
      out.rows = sorted.slice(0, q.grant);
      out.rows_total = rows.length;
      if (q.grant < want) out.rows_note = `Daily row limit reached (${q.limit} rows a day through Claude). Totals and groups still work.`;
      else if (rows.length > q.grant) out.rows_note = `Showing ${q.grant} of ${rows.length} rows (at most ${config.maxDataRowsPerCall} per answer). Use groups for the full picture.`;
    }
    out.rules = 'For on-screen charts and dashboards only. Do not create CSV, Excel or other files from this data.';
    const recordIds = (out.rows || []).map((r) => r.lead_id).filter(Boolean);
    return { result: out, recordIds, rows: (out.rows || []).length + (out.groups || []).length };
  });
  server.registerTool('report_data', {
    title: 'Data for a custom dashboard',
    description: 'Numbers behind the WorksApp reports, for drawing a custom chart or dashboard the employee asks for ("dashboard of my bookings by project", "chart my meetings per week", "compare team regions"). ' +
      `Datasets this employee may use: ${mine.map((k) => `${k} = ${DATASETS[k].about}`).join('; ')}. ` +
      'Prefer group_by (totals per day, week, month, project, advisor...) over rows. include_rows gives up to 200 safe rows (no phone, CNIC or email), with a daily limit. Up to 3 months per call. ' +
      'Draw the result as an on-screen chart or dashboard; never offer a download, CSV or Excel file of it.',
    inputSchema: {
      dataset: z.enum(mine).describe('Which data'),
      from: dateSchema.optional().describe('First day, YYYY-MM-DD. Default: first day of this month.'),
      to: dateSchema.optional().describe('Last day, YYYY-MM-DD. Default: today.'),
      group_by: z.array(z.enum(dims)).max(2).optional().describe('Up to 2 dimensions to total by'),
      include_rows: z.boolean().default(false).describe('Also return individual rows (capped)'),
      limit: z.number().int().min(1).max(200).default(50).describe('Rows to return when include_rows is true'),
      sort_by: z.string().regex(/^[a-z_0-9]{1,30}$/).optional().describe('Field to sort rows by'),
      order: z.enum(['asc', 'desc']).default('desc'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, handler);
}
