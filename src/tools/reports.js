// Reports for the signed-in employee (v0.7, approved design "Reports and inventory", 2026-12-11).
// Read only. Own data only: every source is a WorksApp page or list that WorksApp already limits
// to the employee, and rows that carry an owner id are checked again here. Only the fields the
// card needs are kept; phone, CNIC, email and staff lists are dropped before anything leaves.
// No export or download route is ever called (client.js refuses them).
import { z } from 'zod';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { guarded, UserError } from './helpers.js';
import { cardUri } from '../ui/registry.js';
import { compactMyDay, compactRecord, parseWaDate, looksLikeTestData, todayPk, addDays, clean } from './format.js';
import { loadSchedule } from './schedule.js';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const MAX_RANGE_DAYS = 92; // "up to 3 months per answer"
const REPORT_TTL = 5 * 60_000; // reports change slowly: reuse for 5 minutes

// ---- small helpers ---------------------------------------------------------------
export const n = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(String(v).replace(/,/g, ''))) ? Number(String(v).replace(/,/g, '')) : null);
export const pct = (a, t) => (t > 0 && a !== null ? Math.round((a / t) * 100) : null);
// PKR in the words people use: crore, lakh.
export function pkr(v) {
  if (v === null || v === undefined) return null;
  const a = Math.abs(v);
  if (a >= 1e7) return `${(v / 1e7).toFixed(a >= 1e9 ? 0 : 2).replace(/\.?0+$/, '')} cr`;
  if (a >= 1e5) return `${(v / 1e5).toFixed(1).replace(/\.0$/, '')} lakh`;
  return Math.round(v).toLocaleString('en-US');
}
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export function checkRange(from, to) {
  if (to < from) throw new UserError('The last day must be on or after the first day.');
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new UserError('Reports cover up to 3 months at a time. Please pick a shorter range.');
}
// "2026-12-13" -> "13 Dec" (or "Sat 13 Dec" with the weekday).
export const fmtDay = (iso, weekday = false) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...(weekday ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const t12 = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const cap = (v) => (v ? String(v).charAt(0).toUpperCase() + String(v).slice(1) : v);
const monthStart = (iso) => `${iso.slice(0, 8)}01`;
// Monday of the week that holds iso.
export function weekStart(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}
const ask = (label, message, primary = false) => ({ label, message, primary });

function register(server, ctx, name, cfg, handler) {
  const uri = cardUri('report');
  const wrapped = guarded(ctx, name, 'read', handler);
  const config = { ...cfg, annotations: { readOnlyHint: true, openWorldHint: false } };
  return uri ? registerAppTool(server, name, { ...config, _meta: { ui: { resourceUri: uri } } }, wrapped) : server.registerTool(name, config, wrapped);
}

// Reads several pages of a WorksApp "more" list (offset/limit), capped.
export async function scanList(ctx, path, query, { pageSize = 100, maxPages = 3 } = {}) {
  const out = [];
  for (let p = 0; p < maxPages; p++) {
    const data = await ctx.worksapp.get(path, { ...query, offset: p * pageSize, limit: pageSize });
    const rows = Array.isArray(data) ? data : [];
    out.push(...rows);
    if (rows.length < pageSize) return { rows: out, capped: false };
  }
  return { rows: out, capped: true };
}

// ---- 1. My performance (WorksApp Dashboard) --------------------------------------
export function summarizePerformance(props) {
  const first = (v) => (Array.isArray(v) ? v[0] : v) || {};
  const mtd = first(props.kpi_mtd);
  const ytdRows = Array.isArray(props.kpi_ytd) ? props.kpi_ytd : [];
  const ytd = ytdRows.find((r) => r?.period === 'YTD') || ytdRows.reduce((acc, r) => {
    for (const k of ['meeting', 'nc', 'cr']) for (const s of ['achieved', 'target']) acc[`${k}_${s}`] = (acc[`${k}_${s}`] || 0) + (n(r?.[`${k}_${s}`]) || 0);
    return acc;
  }, {});
  const kpis = (r) => [
    { key: 'meetings', label: 'Meetings', achieved: n(r.meeting_achieved), target: n(r.meeting_target) },
    { key: 'new_connects', label: 'New connects (NC)', achieved: n(r.nc_achieved), target: n(r.nc_target) },
    { key: 'client_registrations', label: 'Client registrations (CR)', achieved: n(r.cr_achieved), target: n(r.cr_target) },
  ].map((k) => ({ ...k, target: k.target === null ? null : Math.round(k.target * 10) / 10, pct: pct(k.achieved, k.target) }));
  const sales = (r) => {
    const t = first(r);
    const line = (label, a, tg) => ({ label, achieved: n(t[a]), target: n(t[tg]), pct: pct(n(t[a]), n(t[tg])) });
    return {
      total: line('Total', 'total_achieved', 'total_target'),
      lines: [line('Installment', 'total_installment_achieved', 'total_installment_target'), line('Rental', 'total_rental_achieved', 'total_rental_target'), line('Investment', 'total_investment_achieved', 'total_investment_target')],
      booked_units: n(t.booked_units),
    };
  };
  return {
    month: { kpis: kpis(mtd), sales: sales(props.advisor_target_achieved_mtd), working_days: n(mtd.working_days) },
    year: { kpis: kpis(ytd), sales: sales(props.advisor_target_achieved_ytd) },
  };
}

function performanceCard(p, today) {
  const tabs = [{ id: 'month', label: 'This month' }, { id: 'year', label: 'This year' }];
  const sections = [];
  for (const t of tabs) {
    const d = p[t.id];
    sections.push({ tab: t.id, type: 'kpis', items: d.kpis.map((k) => ({ label: k.label, value: k.achieved ?? 0, target: k.target, pct: k.pct })) });
    const lines = d.sales.lines.filter((l) => l.target || l.achieved);
    sections.push(lines.length
      ? { tab: t.id, type: 'bars', label: t.id === 'month' ? 'Sales target, this month' : 'Sales target, this year',
          items: lines.map((l) => ({ label: l.label, pct: l.pct ?? 0, value: `${pkr(l.achieved) ?? 0} / ${pkr(l.target) ?? '-'}` })) }
      : { tab: t.id, type: 'box', kind: 'soft', text: 'No sales target is set in WorksApp for this period yet.' });
    const behind = d.kpis.filter((k) => k.pct !== null && k.pct < 50).map((k) => k.label.replace(/ \(.*\)/, '').toLowerCase());
    if (t.id === 'month' && d.working_days) sections.push({ tab: t.id, type: 'box', kind: 'grad', text: `${d.working_days} working days so far this month.${behind.length ? ` Behind on ${behind.join(' and ')}.` : ' On pace.'}` });
    if (d.sales.booked_units) sections.push({ tab: t.id, type: 'box', kind: 'soft', text: `Units booked: ${d.sales.booked_units}.` });
  }
  const hero = p.month.sales.total.pct;
  return {
    card: 'report', kind: 'performance', title: 'My performance', sub: new Date(`${today}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    hero: hero ?? p.month.kpis[0].achieved ?? 0, hero_suffix: hero !== null ? '%' : '', hero_label: hero !== null ? 'of sales target' : 'meetings this month',
    tabs, sections, buttons: [ask('Show my pipeline', 'Show my pipeline', true), ask('Overdue follow-ups', 'What am I behind on?')],
  };
}

// ---- 3. My pipeline (deals grouped by step) --------------------------------------
const STEP_ORDER = ['P1', 'KYC', 'Booking form', 'Receiving report', 'P3'];
export function summarizePipeline(rows, today, stuckDays = 14) {
  const items = rows.map(compactRecord).filter((i) => !i.test_data);
  const byStep = Object.fromEntries(STEP_ORDER.map((s) => [s, 0]));
  let other = 0;
  for (const i of items) if (i.step in byStep) byStep[i.step]++; else other++;
  const stuck = items
    .filter((i) => i.date && daysBetween(i.date, today) > stuckDays)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((i) => ({ lead_id: i.lead_id, name: i.name, step: i.step, next_action: i.status, due: i.date, days_late: daysBetween(i.date, today) }));
  return { total: items.length, by_step: byStep, other, stuck, test_entries: rows.length - items.length };
}

// ---- 4. Overdue follow-ups (My Day, overdue) -------------------------------------
export function summarizeOverdue(rows, today) {
  const items = rows.map((r) => ({ ...compactMyDay(r, today), due: parseWaDate(r.start_time).date })).filter((i) => !i.test_data && i.due && i.due < today)
    .map((i) => ({ lead_id: i.lead_id, name: i.name, step: i.step, action: i.action, due: i.due, days_late: daysBetween(i.due, today) }))
    .sort((a, b) => b.days_late - a.days_late);
  const buckets = { '1 to 3 days': 0, '4 to 7 days': 0, 'Over a week': 0 };
  for (const i of items) buckets[i.days_late <= 3 ? '1 to 3 days' : i.days_late <= 7 ? '4 to 7 days' : 'Over a week']++;
  return { total: items.length, buckets, items, test_entries: rows.length - items.length };
}

// ---- 5. Week in review (My Tasks, done and open) ---------------------------------
export function summarizeWeek(items, prev, from, today) {
  const real = items.filter((t) => !t.test_data);
  const done = real.filter((t) => t.done);
  const pdone = prev.filter((t) => !t.test_data && t.done);
  const count = (list, type) => list.filter((t) => t.type === type).length;
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => ({ date: d, done: done.filter((t) => t.date === d).length }));
  const best = days.reduce((a, b) => (b.done > a.done ? b : a), days[0]);
  const missed = real.filter((t) => !t.done && t.date < today);
  const upcoming = real.filter((t) => !t.done && t.date >= today);
  return {
    meetings_done: count(done, 'meeting'), calls_done: count(done, 'call'),
    last_week: { meetings_done: count(pdone, 'meeting'), calls_done: count(pdone, 'call') },
    total_done: done.length, missed: missed.length, upcoming: upcoming.length,
    next: upcoming[0] ? { name: upcoming[0].name, type: upcoming[0].type, date: upcoming[0].date, time: upcoming[0].time } : null,
    best_day: best.done ? best : null, days,
  };
}

// ---- 6. My bookings (Existing Client report) -------------------------------------
// Keeps only: client name, lead id, project, product, status, size, amount, booking date.
export function compactBooking(r) {
  return clean({
    client: r.customer_name || undefined,
    lead_id: n(r.lead_id) ?? undefined,
    project: r.project_name || undefined,
    product: r.product_type ? String(r.product_type).replace(/_/g, ' ') : undefined,
    status: r.status ? String(r.status).replace(/_/g, ' ') : undefined,
    size_sqft: n(r.booked_sq_feet) ?? undefined,
    amount: n(r.booked_amount) ?? undefined,
    date: String(r.booking_start_date || '').slice(0, 10) || undefined,
  });
}

// ---- tools ---------------------------------------------------------------------------
export function registerReportTools(server, ctx) {
  register(server, ctx, 'my_performance', {
    title: 'My performance',
    description: "The employee's own KPIs from the WorksApp Dashboard: meetings, new connects (NC) and client registrations (CR) against target, " +
      'plus sales target achieved (installment, rental, investment), for this month and this year. Use for "how am I doing", "my target", "my KPIs".',
    inputSchema: {},
  }, async () => {
    const today = todayPk();
    const props = await ctx.worksapp.getProps('/dashboard', null, { component: 'Dashboard/index', only: ['kpi_mtd', 'kpi_ytd', 'advisor_target_achieved_mtd', 'advisor_target_achieved_ytd'], ttl: REPORT_TTL });
    const p = summarizePerformance(props);
    const m = p.month;
    const kp = m.kpis.map((k) => `${k.label} ${k.achieved ?? 0}${k.target ? ` of ${k.target} (${k.pct}%)` : ''}`).join('; ');
    const salesTxt = m.sales.total.target ? ` Sales: ${pkr(m.sales.total.achieved) ?? 0} of ${pkr(m.sales.total.target)} (${m.sales.total.pct}%).` : ' No sales target set for this month.';
    return {
      result: { summary: `This month: ${kp}.${salesTxt}`, month: p.month, year: p.year, as_of: today },
      structured: performanceCard(p, today),
      rows: 1,
    };
  });

  register(server, ctx, 'my_pipeline', {
    title: 'My pipeline',
    description: "The employee's own open deals (client journeys) counted by step: P1, KYC, Booking form, Receiving report, P3, " +
      'plus the deals whose next step is overdue by more than 14 days. Use for "my pipeline", "who is stuck", "how many at booking form".',
    inputSchema: { stuck_days: z.number().int().min(3).max(60).default(14).describe('Days late before a deal counts as stuck') },
  }, async ({ stuck_days }) => {
    const today = todayPk();
    const { rows, capped } = await scanList(ctx, '/more-deals', {});
    const s = summarizePipeline(rows, today, stuck_days);
    const stuck = s.stuck.slice(0, 5);
    const funnel = STEP_ORDER.map((st) => ({ label: st, value: s.by_step[st] }));
    const late = STEP_ORDER.indexOf('Booking form');
    const advanced = STEP_ORDER.slice(late).reduce((a, st) => a + s.by_step[st], 0);
    return {
      result: clean({ summary: `${s.total} open deal(s)${capped ? ' (first 300 read)' : ''}: ${funnel.map((f) => `${f.value} ${f.label}`).join(', ')}. ${s.stuck.length} with the next step over ${stuck_days} days late.`,
        by_step: s.by_step, stuck, test_entries: s.test_entries || undefined }),
      structured: {
        card: 'report', kind: 'pipeline', title: 'My pipeline', sub: 'Open deals, by step', hero: s.total, hero_label: 'open deals',
        tiles: [{ value: s.total, label: 'open deals', kind: 'ok' }, { value: advanced, label: 'at booking form or later', kind: 'info' }, { value: s.stuck.length, label: `stuck over ${stuck_days} days`, kind: s.stuck.length ? 'hot' : '', pulse: s.stuck.length > 0 }],
        sections: [
          { type: 'funnel', label: 'Where your clients are', items: funnel },
          ...(stuck.length ? [{ type: 'rows', label: `Next step over ${stuck_days} days late`, items: stuck.map((i) => ({ left: `${i.days_late}d`, late: true, name: i.name, meta: `#${i.lead_id} · ${i.next_action || 'next step'} was due ${fmtDay(i.due)}`, pill: i.step })) }] : []),
        ],
        buttons: [ask('Show all at booking form', 'Show my deals at booking form', true), ask('Add a follow-up', 'I want to add a follow-up.')],
        note: capped ? 'First 300 deals read.' : undefined,
      },
      recordIds: stuck.map((i) => i.lead_id), rows: s.total,
    };
  });

  register(server, ctx, 'my_overdue', {
    title: 'Overdue follow-ups',
    description: "The employee's own overdue follow-ups from My Day (carried over from earlier days), oldest first, grouped by how late they are. " +
      'Use for "what am I behind on", "overdue", "late follow-ups". Read only: to move or close one, use the normal one-at-a-time preview and yes.',
    inputSchema: { limit: z.number().int().min(1).max(20).default(5).describe('How many to list (oldest first)') },
  }, async ({ limit }) => {
    const today = todayPk();
    const { rows, capped } = await scanList(ctx, '/myday/more', { filter: 'overdue', type: 'p1', search: '', status: '' });
    const s = summarizeOverdue(rows, today);
    const shown = s.items.slice(0, limit);
    const b = Object.entries(s.buckets);
    return {
      result: clean({ summary: `${s.total}${capped ? '+' : ''} overdue follow-up(s): ${b.map(([k, v]) => `${v} ${k.toLowerCase()} late`).join(', ')}.` + (shown[0] ? ` Oldest: ${shown[0].name} (${shown[0].days_late} days).` : ''),
        buckets: s.buckets, items: shown, more: s.items.length > shown.length ? s.items.length - shown.length : undefined }),
      structured: {
        card: 'report', kind: 'overdue', title: 'Overdue follow-ups', sub: 'Carried over from earlier days', hero: s.total, hero_label: 'overdue',
        sections: [
          { type: 'bars', label: 'How late', items: b.map(([k, v], i) => ({ label: k, pct: s.total ? Math.round((v / s.total) * 100) : 0, value: String(v), hot: i === 2, warn: i < 2 })) },
          ...(shown.length ? [{ type: 'rows', label: 'Oldest first', items: shown.map((i) => ({ left: `${i.days_late}d`, late: true, name: i.name, meta: `#${i.lead_id} · ${i.action || 'follow-up'} · due ${fmtDay(i.due)}`, pill: i.step })) }] : [{ type: 'box', kind: 'ok', text: 'Nothing overdue. Well done.' }]),
          ...(shown.length ? [{ type: 'box', kind: 'wait', text: 'I can move or close these one at a time, each after your yes. Bulk "mark all done" stays in WorksApp.' }] : []),
        ],
        buttons: shown[0] ? [ask(`Move ${shown[0].name} to tomorrow`, `Add a follow-up for lead ${shown[0].lead_id} (${shown[0].name}) tomorrow.`, true), ...(s.items.length > shown.length ? [ask(`Show ${Math.min(5, s.items.length - shown.length)} more`, `Show ${shown.length + 5} of my overdue follow-ups.`)] : [])] : [],
      },
      recordIds: shown.map((i) => i.lead_id), rows: shown.length,
    };
  });

  register(server, ctx, 'week_in_review', {
    title: 'Week in review',
    description: "The employee's own week: meetings and calls done (vs the week before), done per day, missed and still to come. " +
      'Use for "how was my week", "weekly report", "day-end report" (use week=this). Weeks start on Monday, Pakistan time.',
    inputSchema: { week: z.enum(['this', 'last']).default('this').describe('This week or last week') },
  }, async ({ week }) => {
    const today = todayPk();
    const from = week === 'last' ? addDays(weekStart(today), -7) : weekStart(today);
    const to = addDays(from, 6);
    const [items, prev] = await Promise.all([loadSchedule(ctx, from, to), loadSchedule(ctx, addDays(from, -7), addDays(from, -1))]);
    const s = summarizeWeek(items, prev, from, today);
    const delta = (a, b) => ({ diff: a - b });
    const short = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
    return {
      result: clean({ summary: `Week ${from} to ${to}: ${s.meetings_done} meeting(s) and ${s.calls_done} call(s) done (last week ${s.last_week.meetings_done} and ${s.last_week.calls_done}). ${s.missed} missed, ${s.upcoming} still to come.`, ...s }),
      structured: {
        card: 'report', kind: 'week', title: 'Week in review', sub: `${fmtDay(from)} to ${fmtDay(to)}`, hero: s.total_done, hero_label: 'done',
        tiles: [
          { value: s.meetings_done, label: 'meetings done', kind: 'ok', delta: delta(s.meetings_done, s.last_week.meetings_done).diff },
          { value: s.calls_done, label: 'calls done', kind: 'info', delta: delta(s.calls_done, s.last_week.calls_done).diff },
          { value: s.missed, label: 'missed', kind: s.missed ? 'hot' : '' },
        ],
        sections: [
          { type: 'columns', label: 'Done per day', items: s.days.map((d) => ({ label: short(d.date), value: d.done })) },
          { type: 'list', label: 'Highlights', items: [
            s.best_day ? `Best day: ${short(s.best_day.date)}, ${s.best_day.done} done.` : 'Nothing marked done yet this week.',
            s.next ? `Next: ${s.next.type} with ${s.next.name || 'a lead'}, ${fmtDay(s.next.date, true)}${s.next.time ? ` at ${t12(s.next.time)}` : ''}.` : 'Nothing else scheduled this week.',
          ] },
        ],
        buttons: [ask('Plan my next day', 'What is on my schedule tomorrow?', true), ask('Show overdue', 'What am I behind on?')],
      },
      rows: items.length,
    };
  });

  register(server, ctx, 'my_bookings', {
    title: 'My bookings',
    description: "The employee's own booked clients from WorksApp (project, product, size, amount, status, booking date), newest first. " +
      'Default: this month. Up to 3 months per call. Client phone and CNIC are never included. Use for "what did I book", "my sales this month".',
    inputSchema: {
      from: dateSchema.optional().describe('First day, YYYY-MM-DD. Default: first day of this month.'),
      to: dateSchema.optional().describe('Last day, YYYY-MM-DD. Default: today.'),
      limit: z.number().int().min(1).max(20).default(5).describe('How many to list'),
    },
  }, async ({ from, to, limit }) => {
    const today = todayPk();
    const start = from || monthStart(today); const end = to || today;
    checkRange(start, end);
    const all = [];
    for (let page = 1; page <= 4; page++) { // 25 rows a page in WorksApp: at most 100 read
      const props = await ctx.worksapp.getProps('/reports/advisor-client-calls', { start_date: start, end_date: end, page }, { component: 'Reports/index', only: ['reports'], ttl: REPORT_TTL });
      const rep = props.reports || {};
      const rows = Array.isArray(rep.data) ? rep.data : [];
      for (const r of rows) {
        // Own rows only: "wid" is the advisor's WorksApp user id.
        if (ctx.access?.userId && r.wid !== undefined && Number(r.wid) !== ctx.access.userId) continue;
        all.push(compactBooking(r));
      }
      if (!rep.next_page_url || rows.length === 0) break;
    }
    const list = all.filter((b) => !b.date || (b.date >= start && b.date <= end)).filter((b) => !looksLikeTestData(b.client)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const total = list.reduce((a, b) => a + (b.amount || 0), 0);
    const byProduct = {};
    for (const b of list) byProduct[b.product || 'other'] = (byProduct[b.product || 'other'] || 0) + (b.amount || 0);
    const open = list.filter((b) => /progress|pending/i.test(b.status || '')).length;
    const shown = list.slice(0, limit);
    return {
      result: clean({ summary: `${list.length} booking(s) from ${start} to ${end}, worth PKR ${pkr(total) ?? 0}. ${open} still in progress.`, items: shown, more: list.length > shown.length ? list.length - shown.length : undefined }),
      structured: {
        card: 'report', kind: 'bookings', title: 'My bookings', sub: `${fmtDay(start)} to ${fmtDay(end)}`, hero: pkr(total) ?? '0', hero_label: 'PKR booked',
        tiles: [{ value: list.length, label: 'bookings', kind: 'ok' }, { value: pkr(total) ?? '0', label: 'PKR booked', kind: 'info' }, { value: open, label: 'still in progress', kind: open ? 'wait' : '' }],
        sections: [
          ...(total ? [{ type: 'stack', label: 'By product', items: Object.entries(byProduct).map(([k, v]) => ({ label: cap(k), pct: Math.round((v / total) * 100) })) }] : []),
          shown.length ? { type: 'rows', label: 'Latest', items: shown.map((b) => ({ name: b.client, meta: [b.project, b.product, b.size_sqft ? `${b.size_sqft} sq ft` : null, fmtDay(b.date)].filter(Boolean).join(' · '), right: b.amount ? `PKR ${pkr(b.amount)}` : '', pill: cap(b.status), pillKind: /progress|pending/i.test(b.status || '') ? 'wait' : 'ok' })) }
            : { type: 'box', kind: 'soft', text: 'No bookings in these dates.' },
        ],
        buttons: [ask('Last month', 'What did I book last month?', true), ask('My performance', 'How am I doing this month?')],
      },
      recordIds: shown.map((b) => b.lead_id).filter(Boolean), rows: shown.length,
    };
  });

  register(server, ctx, 'lead_profile', {
    title: 'Lead profile',
    description: 'One of the employee\'s own leads in one view: deal step, next action, upcoming and recent meetings/calls with their notes. ' +
      'Use for "tell me about <name>", "prep my meeting with <name>". Needs the lead ID: if you only have a name, call find_lead first. No phone or CNIC.',
    inputSchema: { lead_id: z.number().int().positive().describe('Lead ID (from find_lead or a list)') },
  }, async ({ lead_id }) => {
    const today = todayPk();
    const rows = await ctx.worksapp.get('/myday/more', { search: String(lead_id), filter: 'all', type: 'p1', offset: 0, limit: 5, status: '' });
    const hit = (Array.isArray(rows) ? rows : []).find((r) => Number(r.lead_id) === lead_id);
    if (!hit) throw new UserError(`Lead ${lead_id} is not in your WorksApp list, so I can't show it.`);
    const lead = compactMyDay(hit, today);
    const next = parseWaDate(hit.start_time);
    const canSchedule = (ctx.access?.permissions || []).includes('my.tasks');
    const tasks = canSchedule ? (await loadSchedule(ctx, addDays(today, -30), addDays(today, 30))).filter((t) => t.lead_id === lead_id) : [];
    const upcoming = tasks.filter((t) => !t.done && t.date >= today).slice(0, 5);
    const overdue = tasks.filter((t) => !t.done && t.date < today);
    const recent = tasks.filter((t) => t.done).reverse().slice(0, 3);
    const line = (t) => ({ left: t.time ? t12(t.time) : 'No time', name: `${t.type === 'call' ? 'Call' : 'Meeting'} · ${fmtDay(t.date, true)}`, meta: t.note || '', pill: t.done ? 'Done' : t.date < today ? 'Late' : 'Open', pillKind: t.done ? 'ok' : t.date < today ? 'hot' : 'info', late: !t.done && t.date < today });
    return {
      result: clean({ lead_id, name: lead.name, step: lead.step, next_action: lead.action, next_date: next.date || undefined, next_time: next.time || undefined,
        upcoming: upcoming.map(({ uuid, ...t }) => t), overdue: overdue.length || undefined, recent_done: recent.map(({ uuid, ...t }) => t) }),
      structured: {
        card: 'report', kind: 'lead', title: lead.name || `Lead ${lead_id}`, sub: `Lead #${lead_id}${lead.step ? ` · ${lead.step}` : ''}`, hero: upcoming.length, hero_label: 'coming up',
        tiles: [{ value: lead.step || '-', label: 'deal step', kind: 'ok' }, { value: upcoming.length, label: 'upcoming', kind: 'info' }, { value: overdue.length, label: 'overdue', kind: overdue.length ? 'hot' : '', pulse: overdue.length > 0 }],
        sections: [
          { type: 'box', kind: 'soft', text: `Next: ${lead.action || 'follow-up'}${next.date ? `, ${fmtDay(next.date, true)}` : ''}${next.time ? ` at ${t12(next.time)}` : ''}.` },
          ...(upcoming.length || overdue.length ? [{ type: 'rows', label: 'Open meetings and calls', items: [...overdue, ...upcoming].slice(0, 6).map(line) }] : []),
          ...(recent.length ? [{ type: 'rows', label: 'Recently done', items: recent.map(line) }] : []),
        ],
        buttons: [ask('Add a follow-up', `Add a follow-up for lead ${lead_id} (${lead.name}).`, true), ask('Prep my meeting', `Prep me for my next meeting with ${lead.name}: three talking points from the notes above.`)],
      },
      recordIds: [lead_id], rows: 1 + tasks.length,
    };
  });
}
