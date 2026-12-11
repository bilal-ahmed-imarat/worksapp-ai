// v0.9 report_data: totals and capped rows for custom dashboards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.CONFIRM_SECRET ||= 'test-secret-test-secret-123456';
process.env.AUDIT_DIR ||= '/tmp/worksapp-test-logs';
process.env.MAX_DATA_ROWS_PER_DAY = '250';
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = await import('../src/server.js');
const { fakeWorksApp, REPORT_PERMS, BOOKINGS } = await import('./fixtures/reports-fake.js');
const { aggregate } = await import('../src/tools/data.js');
const { todayPk } = await import('../src/tools/format.js');

const leak = { email: 'secret.person@imarat.test', phone: '+92 300 1234567', cnic: '12345-1234567-1' };
const team = Array.from({ length: 300 }, (_, i) => ({ id: 1000 + i, name: `Advisor ${i}`, team_name: `Team ${i % 4}`, region: ['North', 'South'][i % 2], cleared_amount: i * 1000, P1: i % 5, ...leak }));
function fake() {
  const base = fakeWorksApp();
  return { ...base, async getProps(path, query, opts) {
    if (path === '/reports/performance-evaluation') { const per = Number(query.per_page); const p = Number(query.page); return { reports: { data: team.slice((p - 1) * per, p * per), next_page_url: p * per < team.length ? 'x' : null } }; }
    return base.getProps(path, query, opts);
  } };
}
async function connect(permissions, userKey = `u${Math.random()}`) {
  const server = createServer({ userKey, worksapp: fake(), access: { role: 'X', permissions, userId: 9 } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const call = async (c, args) => { const r = await c.callTool({ name: 'report_data', arguments: args }); return { r, text: r.content[0].text, json: r.isError ? null : JSON.parse(r.content[0].text), all: JSON.stringify(r) }; };
const NEVER = /secret\.person|\+92 3|12345-1234567|11111-1111111|cnic|primary_contact|Other Client/i;

test('report_data is offered only with at least one dataset report, and lists only those datasets', async () => {
  const none = (await (await connect(['myday.more-data'])).listTools()).tools.map((t) => t.name);
  assert.ok(!none.includes('report_data'));
  const tools = (await (await connect(REPORT_PERMS)).listTools()).tools;
  const t = tools.find((x) => x.name === 'report_data');
  assert.ok(t); assert.equal(t.annotations.readOnlyHint, true);
  assert.deepEqual(t.inputSchema.properties.dataset.enum.sort(), ['my_bookings', 'my_pipeline', 'my_schedule']);
});

test('bookings: totals and groups by product, own rows only, nothing private', async () => {
  const c = await connect(REPORT_PERMS);
  const T = todayPk();
  const { json, all } = await call(c, { dataset: 'my_bookings', group_by: ['product'], from: `${T.slice(0, 8)}01` > T ? T : `${T.slice(0, 7)}-01` });
  assert.doesNotMatch(all, NEVER);
  const own = BOOKINGS.filter((b) => b.wid === 9 && b.booking_start_date >= `${T.slice(0, 7)}-01`);
  assert.equal(json.totals.count, own.length);
  assert.equal(json.totals.amount, own.reduce((a, b) => a + b.booked_amount, 0));
  assert.ok(json.groups.length >= 1); assert.equal(json.rows, undefined);
  const wrong = await call(c, { dataset: 'my_bookings', group_by: ['advisor'] });
  assert.ok(wrong.r.isError);
});

test('team rows: 200 per answer at most, daily row limit, 3-month cap, other datasets refused', async () => {
  const c = await connect(['reports.performance_evaluation'], 'mgr@test');
  const g = await call(c, { dataset: 'team_performance', group_by: ['region'] });
  assert.equal(g.json.totals.count, 300); assert.equal(g.json.groups.length, 2); assert.doesNotMatch(g.all, NEVER);
  const r1 = await call(c, { dataset: 'team_performance', include_rows: true, limit: 200, sort_by: 'cleared_amount' });
  assert.equal(r1.json.rows.length, 200); assert.equal(r1.json.rows[0].advisor, 'Advisor 299'); assert.match(r1.json.rows_note, /200 of 300/);
  assert.deepEqual(Object.keys(r1.json.rows[0]).sort(), ['advisor', 'cleared_amount', 'p1', 'region', 'team']);
  const r2 = await call(c, { dataset: 'team_performance', include_rows: true, limit: 200 });
  assert.equal(r2.json.rows.length, 50); assert.match(r2.json.rows_note, /Daily row limit/);
  const r3 = await call(c, { dataset: 'team_performance', include_rows: true, limit: 10 });
  assert.equal(r3.json.rows.length, 0); assert.equal(r3.json.totals.count, 300);
  const big = await c.callTool({ name: 'report_data', arguments: { dataset: 'team_performance', include_rows: true, limit: 500 } });
  assert.ok(big.isError);
  const far = await call(c, { dataset: 'team_performance', from: '2026-01-01', to: '2026-06-30' });
  assert.ok(far.r.isError); assert.match(far.text, /3 months/);
  const other = await c.callTool({ name: 'report_data', arguments: { dataset: 'my_bookings' } });
  assert.ok(other.isError);
});

test('team performance by month reads each month separately', async () => {
  const c = await connect(['reports.performance_evaluation']);
  const { json } = await call(c, { dataset: 'team_performance', from: '2026-10-01', to: '2026-11-30', group_by: ['month'] });
  assert.deepEqual(json.groups.map((g) => g.month), ['2026-10', '2026-11']);
  assert.equal(json.totals.count, 600);
});

test('aggregate: sums, time groups in order, others by size', () => {
  const rows = [{ date: '2026-12-02', project: 'A', amount: 5 }, { date: '2026-11-30', project: 'B', amount: 9 }, { date: '2026-12-01', project: 'A', amount: 1 }];
  const t = aggregate(rows, ['month'], ['amount']);
  assert.deepEqual(t.groups.map((g) => [g.month, g.amount]), [['2026-11', 9], ['2026-12', 6]]);
  const p = aggregate(rows, ['project'], ['amount']);
  assert.deepEqual(p.groups.map((g) => g.project), ['B', 'A']); assert.equal(p.total.amount, 15);
});
