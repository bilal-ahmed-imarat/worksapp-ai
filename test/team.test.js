// v0.8 team analytics, end to end through MCP with a fake WorksApp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.CONFIRM_SECRET ||= 'test-secret-test-secret-123456';
process.env.AUDIT_DIR ||= '/tmp/worksapp-test-logs';
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = await import('../src/server.js');
const { todayPk } = await import('../src/tools/format.js');
const { prevMonth, monthRange, rankAdvisors } = await import('../src/tools/team.js');
const { WorksAppClient, NotAllowedError } = await import('../src/worksapp/client.js');

const T = todayPk(); const NOW = T.slice(0, 7); const PREV = prevMonth(NOW);
const leak = { email: 'secret.person@imarat.test', phone: '+92 300 1234567', cnic: '12345-1234567-1', office: 'Secret Office', bcm: 'Boss Name' };
// 30 advisors; values differ by month so ranks move.
function perf(month, zero = false) {
  return Array.from({ length: 30 }, (_, i) => ({ sr: i + 1, id: 100 + i, name: `Advisor ${String(i + 1).padStart(2, '0')}`, team_name: `Team ${i % 3}`, region: ['North', 'South', 'Central'][i % 3], ...leak,
    cleared_amount: zero ? 0 : (month === NOW ? (30 - i) * 1e6 + (i === 29 ? 5e7 : 0) : (i + 1) * 1e6), P1: month === NOW ? i % 7 : (i + 3) % 5, retention_rate: '', tenure: '1 Y' }));
}
const pc = () => Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, name: `Advisor ${String(i + 1).padStart(2, '0')}`, role: i === 11 ? 'Branch Manager' : 'Advisor', region_name: 'North', ...leak,
  calls: 10 + i, meetings: 2, followup: 3, todo: 1, p1: 4, p2: 2, p3: 1, overdue_todo: i % 4, overdue_calls: i === 3 ? 9 : 0, overdue_meetings: 0, overdue_followup: 0 }));
const dcr = () => [{ user_id: 100, name: 'Advisor 01', email: leak.email, personal_count: 1, company_count: 2, total_count: 3 }, { user_id: 101, name: 'Advisor 02', email: leak.email, total_count: 9 }];

function fake({ zero = false } = {}) {
  const calls = [];
  return {
    calls,
    async getProps(path, query, opts) {
      calls.push([path, query, opts]);
      assert.equal(opts.component, 'Reports/index'); assert.deepEqual(opts.only, ['reports']);
      const month = query.start_date.slice(0, 7);
      const all = path === '/reports/performance-evaluation' ? perf(month, zero) : path === '/reports/pc' ? pc() : path === '/reports/dcr' ? dcr() : null;
      if (!all) throw new Error(`unexpected ${path}`);
      const per = Number(query.per_page); const p = Number(query.page);
      const data = all.slice((p - 1) * per, p * per);
      return { reports: { data, next_page_url: p * per < all.length ? 'x' : null, total: all.length, users: [{ email: leak.email }] } };
    },
    async get() { throw new Error('no plain gets'); }, async getHtml() { throw new Error('no html'); }, async post() { throw new Error('no writes'); },
  };
}
async function connect(permissions, opts) {
  const worksapp = fake(opts);
  const server = createServer({ userKey: 'bm@test', worksapp, access: { role: 'Branch Manager', permissions, userId: 1 } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, worksapp };
}
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { r, text: r.content[0].text, json: r.isError ? null : JSON.parse(r.content[0].text), card: r.structuredContent, all: JSON.stringify(r) };
};
const NEVER = /secret\.person|\+92 300|12345-1234567|Secret Office|Boss Name/;
const BM = ['reports.performance_evaluation', 'myday.more-data'];
const SA = ['reports.performance_evaluation', 'reports.pc', 'reports.dcr'];

test('team tools only for roles whose WorksApp permissions include the reports', async () => {
  const adv = (await (await connect(['myday.more-data', 'reports.client_journey_kfi'])).client.listTools()).tools.map((t) => t.name);
  assert.ok(!adv.includes('team_leaderboard') && !adv.includes('team_activity'));
  const bm = (await (await connect(BM)).client.listTools()).tools.map((t) => t.name);
  assert.ok(bm.includes('team_leaderboard') && !bm.includes('team_activity'));
  const sa = (await (await connect(SA)).client.listTools()).tools;
  assert.ok(sa.some((t) => t.name === 'team_activity'));
  for (const t of sa.filter((x) => x.name.startsWith('team_'))) { assert.equal(t.annotations.readOnlyHint, true); assert.match(t._meta?.ui?.resourceUri || '', /report-/); }
});

test('leaderboard: top 10 last month vs this month, ranked by cleared amount, no contact details', async () => {
  const { client, worksapp } = await connect(BM);
  const { json, card, all } = await call(client, 'team_leaderboard');
  assert.doesNotMatch(all, NEVER);
  assert.equal(json.metric, 'cleared_amount'); assert.deepEqual(json.months, [PREV, NOW]);
  assert.equal(json.advisors.length, 10); assert.equal(json.scope_advisors, 30); assert.equal(json.more, 20);
  assert.equal(json.advisors[0].name, 'Advisor 30'); // the 5 cr jump
  assert.equal(json.advisors[1].name, 'Advisor 01');
  const s = card.sections.find((x) => x.type === 'leaders');
  assert.equal(s.items.length, 10); assert.equal(s.items[0].rank, 1); assert.ok(s.items[0].prev_pct >= 0 && s.items[0].pct === 100);
  assert.equal(s.items[1].move, 28); // Advisor 01 was last (30th) in the previous month, now 2nd
  for (const c of worksapp.calls) { assert.equal(c[0], '/reports/performance-evaluation'); assert.ok(c[2].ttl >= 10 * 60_000); assert.ok(!/export|download/i.test(JSON.stringify(c[1]))); }
});

test('leaderboard: next 10, advisor lookup, other metrics need their own report permission', async () => {
  const { client } = await connect(BM);
  const next = await call(client, 'team_leaderboard', { offset: 10 });
  assert.equal(next.json.advisors[0].rank, 11);
  const one = await call(client, 'team_leaderboard', { advisor: 'advisor 05' });
  assert.equal(one.json.advisors.length, 1); assert.match(one.json.summary, /rank \d+ of 30/);
  const none = await call(client, 'team_leaderboard', { advisor: 'Nobody Here' });
  assert.ok(none.r.isError); assert.match(none.text, /No advisor called/);
  const pcNo = await call(client, 'team_leaderboard', { metric: 'calls_meetings' });
  assert.ok(pcNo.r.isError); assert.match(pcNo.text, /role does not include/);
});

test('leaderboard: limits (10 max, 3 months) and the P1 fallback when no cleared amounts exist', async () => {
  const { client } = await connect(SA, { zero: true });
  const big = await client.callTool({ name: 'team_leaderboard', arguments: { limit: 50 } });
  assert.ok(big.isError);
  const far = await call(client, 'team_leaderboard', { months: ['2026-01', '2026-06'] });
  assert.ok(far.r.isError); assert.match(far.text, /3 months/);
  const four = await client.callTool({ name: 'team_leaderboard', arguments: { months: ['2026-01', '2026-02', '2026-03', '2026-04'] } });
  assert.ok(four.isError);
  const fb = await call(client, 'team_leaderboard');
  assert.equal(fb.json.metric, 'p1'); assert.match(fb.json.note, /P1/);
  const cr = await call(client, 'team_leaderboard', { metric: 'client_registrations', months: [NOW] });
  assert.equal(cr.json.advisors[0].name, 'Advisor 02'); assert.doesNotMatch(cr.all, NEVER);
});

test('team activity: totals for advisors only, 3 who need attention, no contact details', async () => {
  const { client } = await connect(SA);
  const { json, card, all } = await call(client, 'team_activity');
  assert.doesNotMatch(all, NEVER);
  assert.equal(json.advisors, 11); // the Branch Manager row is left out
  assert.equal(json.needs_attention.length, 3); assert.equal(json.needs_attention[0].name, 'Advisor 04');
  assert.equal(card.tiles.length, 4); assert.ok(card.sections.some((s) => s.type === 'rows'));
});

test('helpers: month ranges stop at today, ranking keeps ties stable', () => {
  assert.equal(prevMonth('2026-01'), '2025-12');
  const r = monthRange(NOW); assert.equal(r.end, T); assert.equal(r.partial, true);
  assert.throws(() => monthRange('2099-01'));
  const m = (o) => ({ map: new Map(Object.entries(o).map(([k, v]) => [Number(k), { name: `N${k}`, value: v }])) });
  const res = rankAdvisors([m({ 1: 5, 2: 1 }), m({ 1: 1, 2: 5, 3: 2 })]);
  assert.deepEqual(res.rows.map((x) => [x.id, x.move]), [[2, 1], [3, null], [1, -2]]);
});

test('client: team report routes allowed, their download routes refused', async () => {
  const c = new WorksAppClient({ email: 'a@b.c', password: 'x' });
  assert.doesNotThrow(() => c._checkAllowed('GET', '/reports/performance-evaluation'));
  assert.doesNotThrow(() => c._checkAllowed('GET', '/reports/pc'));
  for (const p of ['/reports/performance-evaluation/download', '/download/pc', '/download/dcr', '/reports/team/dashboard', '/reports/business/unit'])
    assert.throws(() => c._checkAllowed('GET', p), NotAllowedError, p);
});
