// Team analytics for managers (v0.8, approved design "Team analytics", 2026-12-11).
// Only roles whose WorksApp permissions already include these reports get the tools
// (TOOL_GATES). Every report is read with the manager's own WorksApp login, so the rows are
// exactly the advisors WorksApp already shows them: the gateway never widens scope.
// Read only. Per advisor, only name, team, region and counts leave the gateway: email,
// phone, CNIC, ids of managers, office and staff lists are dropped here. 10 advisors per
// answer, up to 3 months. No export or download route is ever called (client.js refuses them).
import { z } from 'zod';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { guarded, UserError } from './helpers.js';
import { cardUri } from '../ui/registry.js';
import { todayPk, clean } from './format.js';
import { n, pkr } from './reports.js';

const TEAM_TTL = 15 * 60_000;   // team reports are heavy for WorksApp: reuse for 15 minutes per manager
const SLOW_MS = 55_000;         // Pipeline and connect can take ~30 s on WorksApp
const MAX_ROWS = 2000;          // never read more than this many advisors per report and period
const PAGE = { '/reports/performance-evaluation': 200, '/reports/pc': 500, '/reports/dcr': 500 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

export const METRICS = {
  cleared_amount: { label: 'Cleared amount', short: 'cleared amount', perm: 'reports.performance_evaluation', money: true },
  p1: { label: 'New journeys (P1)', short: 'P1', perm: 'reports.performance_evaluation' },
  calls_meetings: { label: 'Calls + meetings', short: 'calls and meetings', perm: 'reports.pc' },
  client_registrations: { label: 'Client registrations (CR)', short: 'client registrations', perm: 'reports.dcr' },
};

const ask = (label, message, primary = false) => ({ label, message, primary });
const monthName = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const monthShort = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1].slice(0, 3);
export function monthRange(ym, today = todayPk()) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const start = `${ym}-01`;
  if (start > today) throw new UserError(`${monthName(ym)} has not started yet.`);
  return { start, end: last < today ? last : today, partial: last >= today };
}
export function prevMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function register(server, ctx, name, cfg, handler) {
  const uri = cardUri('report');
  const wrapped = guarded(ctx, name, 'read', handler);
  const config = { ...cfg, annotations: { readOnlyHint: true, openWorldHint: false } };
  return uri ? registerAppTool(server, name, { ...config, _meta: { ui: { resourceUri: uri } } }, wrapped) : server.registerTool(name, config, wrapped);
}

// Reads one WorksApp report for one date range, all pages up to MAX_ROWS, and keeps only safe fields.
export async function readReport(ctx, path, start, end, pick) {
  const per = PAGE[path];
  const out = [];
  let capped = false;
  for (let page = 1; page <= Math.ceil(MAX_ROWS / per); page++) {
    const props = await ctx.worksapp.getProps(path, { start_date: start, end_date: end, per_page: per, page },
      { component: 'Reports/index', only: ['reports'], ttl: TEAM_TTL, timeoutMs: SLOW_MS });
    const rep = props.reports || {};
    const rows = Array.isArray(rep.data) ? rep.data : [];
    for (const r of rows) { const p = pick(r); if (p) out.push(p); }
    if (!rep.next_page_url || rows.length < per) return { rows: out, capped };
    if (page === Math.ceil(MAX_ROWS / per)) capped = true;
  }
  return { rows: out, capped };
}

// Safe projections. Nothing else from a report row is kept.
const isAdvisorRow = (r) => !r.role || /advisor/i.test(String(r.role));
export const pickPerf = (r) => (r && r.id !== undefined ? { id: Number(r.id), name: String(r.name || '').trim(), team: r.team_name || null, region: r.region || r.region_name || null,
  cleared_amount: n(r.cleared_amount) || 0, p1: n(r.P1 ?? r.p1) || 0 } : null);
export const pickPc = (r) => (r && r.id !== undefined && isAdvisorRow(r) ? { id: Number(r.id), name: String(r.name || '').trim(), team: null, region: r.region_name || null,
  calls: n(r.calls) || 0, meetings: n(r.meetings) || 0, followups: n(r.followup) || 0, todo: n(r.todo) || 0, p1: n(r.p1) || 0, p2: n(r.p2) || 0, p3: n(r.p3) || 0,
  overdue: (n(r.overdue_todo) || 0) + (n(r.overdue_calls) || 0) + (n(r.overdue_meetings) || 0) + (n(r.overdue_followup) || 0) } : null);
export const pickDcr = (r) => (r && (r.user_id ?? r.id) !== undefined ? { id: Number(r.user_id ?? r.id), name: String(r.name || '').trim(), team: r.team_name || null, region: null,
  client_registrations: n(r.total_count) || 0 } : null);

// One period of one metric -> Map(id -> { name, team, region, value }).
async function metricRows(ctx, metric, start, end) {
  if (metric === 'cleared_amount' || metric === 'p1') {
    const { rows, capped } = await readReport(ctx, '/reports/performance-evaluation', start, end, pickPerf);
    return { capped, map: new Map(rows.map((r) => [r.id, { name: r.name, team: r.team, region: r.region, value: r[metric] }])) };
  }
  if (metric === 'calls_meetings') {
    const { rows, capped } = await readReport(ctx, '/reports/pc', start, end, pickPc);
    return { capped, map: new Map(rows.map((r) => [r.id, { name: r.name, team: r.team, region: r.region, value: r.calls + r.meetings }])) };
  }
  const { rows, capped } = await readReport(ctx, '/reports/dcr', start, end, pickDcr);
  return { capped, map: new Map(rows.map((r) => [r.id, { name: r.name, team: r.team, region: r.region, value: r.client_registrations }])) };
}

// Ranks advisors by the last month; returns rows with every month's value and the rank move.
export function rankAdvisors(periods, { offset = 0, limit = 10, advisor } = {}) {
  const last = periods[periods.length - 1].map;
  const prev = periods.length > 1 ? periods[periods.length - 2].map : null;
  const order = (map) => [...map.entries()].sort((a, b) => b[1].value - a[1].value || a[1].name.localeCompare(b[1].name)).map(([id]) => id);
  const nowOrder = order(last);
  const prevRank = prev ? new Map(order(prev).map((id, i) => [id, i + 1])) : null;
  const all = nowOrder.map((id, i) => {
    const r = last.get(id);
    const before = prevRank?.get(id);
    return { rank: i + 1, id, name: r.name, team: r.team, region: r.region, values: periods.map((p) => p.map.get(id)?.value ?? 0),
      move: prevRank ? (before && (prev.get(id)?.value || 0) > 0 ? before - (i + 1) : null) : 0 };
  });
  const total = all.reduce((a, r) => a + r.values[r.values.length - 1], 0);
  const scope = all.length;
  if (advisor) {
    const q = advisor.trim().toLowerCase();
    return { scope, total, rows: all.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 5), active: all.filter((r) => r.values[r.values.length - 1] > 0).length };
  }
  return { scope, total, rows: all.slice(offset, offset + limit), active: all.filter((r) => r.values[r.values.length - 1] > 0).length };
}

const fmt = (metric, v) => (METRICS[metric].money ? (pkr(v) ?? '0') : Number(v || 0).toLocaleString('en-US'));
const fmtShort = (metric, v) => (METRICS[metric].money ? (v >= 1e7 ? `${(v / 1e7).toFixed(1).replace(/\.0$/, '')} cr` : v >= 1e5 ? `${Math.round(v / 1e5)} L` : Math.round(v).toLocaleString('en-US')) : Number(v || 0).toLocaleString('en-US'));

export function registerTeamTools(server, ctx) {
  const perms = () => new Set(ctx.access?.permissions || []);

  register(server, ctx, 'team_leaderboard', {
    title: 'Top advisors',
    description: 'Managers only: ranks the advisors WorksApp already shows this manager, month by month (default: last month vs this month). ' +
      'Metrics: cleared_amount (default), p1 (new client journeys), calls_meetings, client_registrations. 10 advisors per answer (use offset for the next 10), up to 3 months. ' +
      'Use for "top 10 advisors", "November and December performance of my advisors", "who is leading", and with advisor="<name>" for "how is <name> doing". Names, team and region only.',
    inputSchema: {
      months: z.array(monthSchema).min(1).max(3).optional().describe('Months to compare, YYYY-MM, oldest first. Default: last month and this month.'),
      metric: z.enum(Object.keys(METRICS)).default('cleared_amount').describe('What to rank by'),
      offset: z.number().int().min(0).max(90).default(0).describe('Skip this many (for "next 10")'),
      limit: z.number().int().min(1).max(10).default(10).describe('How many to show, at most 10'),
      advisor: z.string().trim().min(2).max(60).optional().describe('One advisor\'s name, to see just them against the team'),
    },
  }, async ({ months, metric, offset, limit, advisor }) => {
    const today = todayPk();
    const ym = today.slice(0, 7);
    const list = [...new Set(months?.length ? months : [prevMonth(ym), ym])].sort();
    if (list.length > 1) {
      const span = (Number(list.at(-1).slice(0, 4)) - Number(list[0].slice(0, 4))) * 12 + Number(list.at(-1).slice(5)) - Number(list[0].slice(5));
      if (span > 2) throw new UserError('Rankings cover up to 3 months at a time. Please pick months closer together.');
    }
    const have = perms();
    let used = metric;
    if (!have.has(METRICS[used].perm)) throw new UserError(`Your WorksApp role does not include the report behind "${METRICS[used].label}", so I can't rank by it. Try ${Object.keys(METRICS).filter((k) => have.has(METRICS[k].perm)).join(' or ')}.`);
    const ranges = list.map((m) => ({ ym: m, ...monthRange(m, today) }));
    let periods = await Promise.all(ranges.map(async (r) => ({ ...r, ...(await metricRows(ctx, used, r.start, r.end)) })));
    let note;
    // Sensible default: if nobody has a cleared amount yet (as on UAT), rank by P1 instead and say so.
    if (used === 'cleared_amount' && !months?.length && periods.every((p) => [...p.map.values()].every((v) => !v.value))) {
      used = 'p1'; note = 'No cleared amounts are recorded for these months yet, so this ranks by new journeys (P1).';
      periods = await Promise.all(ranges.map(async (r) => ({ ...r, ...(await metricRows(ctx, used, r.start, r.end)) })));
    }
    const res = rankAdvisors(periods, { offset, limit, advisor });
    if (advisor && !res.rows.length) throw new UserError(`No advisor called "${advisor}" in the reports WorksApp shows you.`);
    const lastP = periods.at(-1); const prevP = periods.length > 1 ? periods.at(-2) : null;
    const max = Math.max(1, ...res.rows.flatMap((r) => r.values.slice(-2)));
    const lbl = (p) => `${monthShort(p.ym)}${p.partial ? ` (to ${Number(p.end.slice(8))}th)` : ''}`;
    const capped = periods.some((p) => p.capped);
    const top = res.rows[0];
    const items = res.rows.map((r) => {
      const cur = r.values.at(-1); const before = r.values.length > 1 ? r.values.at(-2) : null; const diff = before === null ? null : cur - before;
      return {
        rank: r.rank, name: r.name, meta: [r.team, r.region].filter(Boolean).join(' · ') || '',
        prev_pct: before === null ? undefined : Math.round((before / max) * 100), pct: Math.round((cur / max) * 100),
        value: fmtShort(used, cur), delta: diff === null ? undefined : diff === 0 ? `same as ${monthShort(prevP.ym)}` : `${diff > 0 ? '+' : '−'}${fmtShort(used, Math.abs(diff))} vs ${monthShort(prevP.ym)}`,
        up: diff === null ? undefined : diff > 0 ? true : diff < 0 ? false : undefined, move: r.move === null ? 'new' : r.move || undefined,
      };
    });
    const summary = advisor
      ? res.rows.map((r) => `${r.name}: rank ${r.rank} of ${res.scope} by ${METRICS[used].short} in ${monthName(lastP.ym)} (${fmt(used, r.values.at(-1))}${prevP ? `; ${monthName(prevP.ym)} ${fmt(used, r.values.at(-2))}` : ''}).`).join(' ')
      : `Top ${res.rows.length} of ${res.scope} advisors by ${METRICS[used].short}, ${list.map(monthName).join(' vs ')}.` + (top ? ` Leader: ${top.name} with ${fmt(used, top.values.at(-1))}.` : '');
    const shown = res.rows.reduce((a, r) => a + r.values.at(-1), 0);
    return {
      result: clean({ summary, note, metric: used, months: list, scope_advisors: res.scope, capped: capped || undefined,
        advisors: res.rows.map((r) => ({ rank: r.rank, name: r.name, team: r.team || undefined, region: r.region || undefined, move: r.move ?? 'new',
          ...Object.fromEntries(list.map((m, i) => [m, METRICS[used].money ? pkr(r.values[i]) ?? '0' : r.values[i]])) })),
        more: !advisor && res.scope > offset + res.rows.length ? res.scope - offset - res.rows.length : undefined }),
      structured: {
        card: 'report', kind: 'leaderboard', title: advisor ? (top?.name || 'Advisor') : 'Top advisors', sub: `Your team · ${METRICS[used].label.toLowerCase()}`,
        hero: METRICS[used].money ? fmtShort(used, shown) : shown, hero_label: advisor ? `${monthShort(lastP.ym)}` : `top ${res.rows.length}, ${monthName(lastP.ym).split(' ')[0]}`,
        chips: [list.map((m) => MONTHS[Number(m.slice(5)) - 1]).join(' vs '), `Your scope: ${res.scope} advisors`, advisor ? null : offset ? `${offset + 1} to ${offset + res.rows.length}` : `Top ${res.rows.length}`],
        sections: [
          { type: 'leaders', legend: prevP ? [lbl(prevP), lbl(lastP)] : [lbl(lastP)], items },
          ...(note ? [{ type: 'box', kind: 'wait', text: note }] : []),
          ...(!advisor && res.total > 0 && top ? [{ type: 'box', kind: 'soft', text: `These ${res.rows.length} account for ${Math.round((shown / res.total) * 100)}% of your scope's ${METRICS[used].short} in ${monthName(lastP.ym).split(' ')[0]}.` }] : []),
          ...(capped ? [{ type: 'box', kind: 'wait', text: `Your scope is very large, so only the first ${MAX_ROWS} advisors were ranked.` }] : []),
        ],
        buttons: [
          ...(!advisor && res.scope > offset + res.rows.length ? [ask('Show the next 10', `Show advisors ${offset + 11} to ${offset + 20} by ${METRICS[used].short}.`, true)] : []),
          ...Object.keys(METRICS).filter((k) => k !== used && have.has(METRICS[k].perm)).slice(0, 2).map((k) => ask(`By ${METRICS[k].short}`, `Rank my advisors by ${METRICS[k].short}, ${list.map(monthName).join(' and ')}.`)),
        ],
        note: 'From WorksApp reports you can open · read only · names and teams only',
      },
      rows: res.rows.length,
    };
  });

  register(server, ctx, 'team_activity', {
    title: 'My team this month',
    description: 'Managers only: activity of the advisors WorksApp shows this manager: calls, meetings, follow-ups, overdue items, the P1-P2-P3 journey funnel, and the 3 advisors who need attention. ' +
      'Default: this month. Up to 3 months. Use for "how is my team doing", "team day-end", "who is behind in my team". Team totals only, plus 3 names.',
    inputSchema: {
      month: monthSchema.optional().describe('Month, YYYY-MM. Default: this month.'),
    },
  }, async ({ month }) => {
    const today = todayPk();
    const r = monthRange(month || today.slice(0, 7), today);
    const { rows, capped } = await readReport(ctx, '/reports/pc', r.start, r.end, pickPc);
    const sum = (k) => rows.reduce((a, x) => a + x[k], 0);
    const t = { calls: sum('calls'), meetings: sum('meetings'), followups: sum('followups'), overdue: sum('overdue'), p1: sum('p1'), p2: sum('p2'), p3: sum('p3') };
    const activity = t.calls + t.meetings + t.followups;
    const active = rows.filter((x) => x.calls + x.meetings + x.followups > 0).length;
    const attention = rows.filter((x) => x.overdue > 0).sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name)).slice(0, 3);
    const share = t.overdue ? Math.round((attention.reduce((a, x) => a + x.overdue, 0) / t.overdue) * 100) : 0;
    return {
      result: clean({ summary: `${rows.length} advisors in your scope logged ${activity} calls, meetings and follow-ups in ${monthName(r.start.slice(0, 7))}${r.partial ? ' so far' : ''}. ${t.overdue} items are overdue` + (attention.length ? `; ${attention.length} advisors hold ${share}% of them.` : '.'),
        advisors: rows.length, active, ...t, needs_attention: attention.map((x) => ({ name: x.name, region: x.region || undefined, overdue: x.overdue, calls: x.calls, meetings: x.meetings })), capped: capped || undefined }),
      structured: {
        card: 'report', kind: 'team', title: 'My team this month', sub: `${monthName(r.start.slice(0, 7))} · ${rows.length} advisors`, hero: activity, hero_label: 'activities logged',
        tiles: [{ value: t.calls, label: 'Calls', kind: 'ok' }, { value: t.meetings, label: 'Meetings', kind: 'p1' }, { value: t.followups, label: 'Follow-ups', kind: 'info' }, { value: t.overdue, label: 'Overdue', kind: t.overdue ? 'hot' : '' }],
        sections: [
          { type: 'bars', label: 'Client journeys this month', items: [['P1 (new)', t.p1], ['P2', t.p2], ['P3', t.p3]].map(([label, v]) => ({ label, pct: t.p1 ? Math.round((v / Math.max(t.p1, t.p2, t.p3)) * 100) : 0, value: String(v) })) },
          attention.length
            ? { type: 'rows', label: 'Needs your attention', items: attention.map((x) => ({ name: x.name, meta: [x.region, `${x.calls} calls · ${x.meetings} meetings`].filter(Boolean).join(' · '), pill: `${x.overdue} overdue`, pillKind: 'hot' })) }
            : { type: 'box', kind: 'ok', text: 'Nobody in your team has overdue items.' },
          ...(capped ? [{ type: 'box', kind: 'wait', text: `Your scope is very large, so only the first ${MAX_ROWS} advisors are counted.` }] : []),
        ],
        buttons: [ask('Top 10 this month', 'Who are my top 10 advisors this month?', true), ask(`Compare with ${monthShort(prevMonth(r.start.slice(0, 7)))}`, `Show my team activity for ${monthName(prevMonth(r.start.slice(0, 7)))}.`)],
        note: 'From WorksApp Pipeline and connect · read only · team totals',
      },
      rows: rows.length,
    };
  });
}
