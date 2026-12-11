// v0.7 reports and inventory, end to end through MCP with a fake WorksApp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.CONFIRM_SECRET ||= 'test-secret-test-secret-123456';
process.env.AUDIT_DIR ||= '/tmp/worksapp-test-logs';
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = await import('../src/server.js');
const { fakeWorksApp, REPORT_PERMS } = await import('./fixtures/reports-fake.js');
const { pkr, summarizePerformance } = await import('../src/tools/reports.js');
const { WorksAppClient, NotAllowedError } = await import('../src/worksapp/client.js');

async function connect(permissions = REPORT_PERMS) {
  const worksapp = fakeWorksApp();
  const server = createServer({ userKey: 'adv@test', worksapp, access: { role: 'Advisor', permissions, userId: 9 } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, worksapp };
}
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, r.content?.[0]?.text);
  return { text: r.content[0].text, json: JSON.parse(r.content[0].text), card: r.structuredContent, all: JSON.stringify(r) };
};
const NEVER = /cnic|11111-1111111|\+92 3|sip-secret|primary_contact|worksapp_user_id|floor_plan|s3\/secret|Someone else|Other Client|Not Mine/i;

test('report tools appear only with the matching WorksApp permission', async () => {
  const { client } = await connect(['myday.more-data']);
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const t of ['my_performance', 'find_units', 'my_bookings', 'week_in_review', 'my_pipeline']) assert.ok(!names.includes(t), t);
  assert.ok(names.includes('my_overdue') && names.includes('lead_profile'));
  const all = (await (await connect()).client.listTools()).tools.map((t) => t.name);
  for (const t of ['my_performance', 'find_units', 'my_bookings', 'week_in_review', 'my_pipeline', 'my_overdue', 'lead_profile', 'list_my_rebates']) assert.ok(all.includes(t), t);
});

test('every report tool uses the report card and its readOnly annotation', async () => {
  const { client } = await connect();
  for (const t of (await client.listTools()).tools.filter((x) => ['my_performance', 'find_units', 'my_bookings'].includes(x.name))) {
    assert.match(t._meta?.ui?.resourceUri || '', /^ui:\/\/worksapp\/report-[0-9a-f]{10}\.html$/);
    assert.equal(t.annotations.readOnlyHint, true);
  }
});

test('my_performance: KPIs and sales target, nothing else from the page', async () => {
  const { client, worksapp } = await connect();
  const r = await call(client, 'my_performance');
  assert.match(r.json.summary, /Meetings 8 of 12 \(67%\); New connects \(NC\) 21 of 100 \(21%\); Client registrations \(CR\) 7 of 25 \(28%\)/);
  assert.match(r.json.summary, /2\.8 cr of 6 cr \(47%\)/);
  assert.equal(r.card.hero, 47);
  assert.doesNotMatch(r.all, NEVER);
  const [, , comp, only] = worksapp.calls.find((c) => c[0] === '/dashboard');
  assert.equal(comp, 'Dashboard/index');
  assert.deepEqual(only.sort(), ['advisor_target_achieved_mtd', 'advisor_target_achieved_ytd', 'kpi_mtd', 'kpi_ytd']);
});

test('my_pipeline: counts by step, stuck list, test entries left out', async () => {
  const { client } = await connect();
  const r = await call(client, 'my_pipeline');
  assert.deepEqual(r.json.by_step, { P1: 1, KYC: 1, 'Booking form': 2, 'Receiving report': 1, P3: 1 });
  assert.deepEqual(r.json.stuck.map((s) => s.name), ['Faisal Rehman', 'Nadia Qureshi', 'Usman Tariq']);
  assert.equal(r.json.test_entries, 1);
});

test('my_overdue: buckets and oldest first', async () => {
  const { client } = await connect();
  const r = await call(client, 'my_overdue', { limit: 2 });
  assert.deepEqual(r.json.buckets, { '1 to 3 days': 1, '4 to 7 days': 1, 'Over a week': 2 });
  assert.deepEqual(r.json.items.map((i) => i.name), ['Faisal Rehman', 'Sana Malik']);
  assert.equal(r.json.more, 2);
});

test('week_in_review: only own rows, done per day, compared with last week', async () => {
  const { client } = await connect();
  const r = await call(client, 'week_in_review');
  assert.equal(r.json.days.length, 7);
  assert.equal(r.json.total_done, r.json.days.reduce((a, d) => a + d.done, 0));
  assert.doesNotMatch(r.all, /Not Mine/);
});

test('my_bookings: own rows only, safe columns only, totals in crore', async () => {
  const { client } = await connect();
  const r = await call(client, 'my_bookings');
  assert.match(r.json.summary, /^3 booking\(s\) .* worth PKR 2\.25 cr\. 1 still in progress\./);
  assert.deepEqual(Object.keys(r.json.items[0]).sort(), ['amount', 'client', 'date', 'lead_id', 'product', 'project', 'size_sqft', 'status']);
  assert.doesNotMatch(r.all, NEVER);
});

test('my_bookings: more than 3 months is refused', async () => {
  const { client } = await connect();
  const r = await client.callTool({ name: 'my_bookings', arguments: { from: '2026-01-01', to: '2026-12-01' } });
  assert.ok(r.isError); assert.match(r.content[0].text, /up to 3 months/);
});

test('find_units: around 1 crore = plus or minus 10%, closest first, no internal links', async () => {
  const { client } = await connect();
  const r = await call(client, 'find_units', { budget: 10000000 });
  assert.deepEqual(r.json.units.map((u) => u.code), ['MOT-1', 'IR2-1', 'MOT-2']);
  assert.deepEqual(r.json.range, { min: 9000000, max: 11000000 });
  assert.equal(r.card.hero, 3);
  assert.doesNotMatch(r.all, NEVER);
});

test('find_units: filters by project and type; nothing in range shows the closest instead', async () => {
  const { client } = await connect();
  const shops = await call(client, 'find_units', { budget: 10000000, unit_type: 'shop', project: 'taxila' });
  assert.deepEqual(shops.json.units.map((u) => u.code), ['MOT-1', 'MOT-2']);
  const cheap = await call(client, 'find_units', { max_price: 2000000 });
  assert.match(cheap.json.summary, /No available units under PKR 20 lakh/);
  assert.equal(cheap.json.units[0].code, 'GF2-1');
  const none = await client.callTool({ name: 'find_units', arguments: { budget: 1e7, project: 'Nowhere' } });
  assert.match(none.content[0].text, /No active project called "Nowhere"/);
});

test('lead_profile: own lead with its open and done meetings, others refused', async () => {
  const { client } = await connect();
  const r = await call(client, 'lead_profile', { lead_id: 10 });
  assert.equal(r.json.name, 'Sana Malik');
  assert.ok(r.json.upcoming.length >= 1);
  const other = await client.callTool({ name: 'lead_profile', arguments: { lead_id: 77 } });
  assert.ok(other.isError); assert.match(other.content[0].text, /not in your WorksApp list/);
});

test('list_my_rebates: totals by status from the Rebates page', async () => {
  const { client } = await connect();
  const r = await call(client, 'list_my_rebates');
  assert.match(r.json.summary, /^11 rebate request\(s\): 2 pending, 3 in progress, 5 paid, 1 rejected\./);
  assert.equal(r.card.kind, 'rebates');
});

test('list_projects points advisors to find_units, never to a tool they lack', async () => {
  const { client } = await connect();
  const t = (await client.listTools()).tools.find((x) => x.name === 'list_projects');
  assert.match(t.description, /find_units/); assert.doesNotMatch(t.description, /search_inventory/);
});

test('pkr: crore and lakh wording', () => {
  assert.equal(pkr(10000000), '1 cr'); assert.equal(pkr(22500000), '2.25 cr'); assert.equal(pkr(9500000), '95 lakh'); assert.equal(pkr(45000), '45,000');
});

test('summarizePerformance tolerates empty WorksApp data', () => {
  const p = summarizePerformance({ kpi_mtd: [], kpi_ytd: [], advisor_target_achieved_mtd: [], advisor_target_achieved_ytd: [] });
  assert.equal(p.month.kpis[0].achieved, null); assert.equal(p.month.sales.total.pct, null);
});

test('client refuses export or download in a query, and props come from a partial reload', async () => {
  const c = new WorksAppClient({ baseUrl: 'https://wa.test', cookies: { s: '1' } });
  await assert.rejects(() => c._raw('GET', '/reports/advisor-client-calls', { query: { export: true } }), NotAllowedError);
  await assert.rejects(() => c._raw('GET', '/reports/advisor-client-calls', { query: { type: 'csv' } }), NotAllowedError);
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push(init.headers);
    if (init.headers['X-Inertia']) return new Response(JSON.stringify({ component: 'Dashboard/index', props: { kpi_mtd: [1], users: ['x'] }, version: 'v1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('<div data-page="{&quot;component&quot;:&quot;Dashboard/index&quot;,&quot;version&quot;:&quot;v1&quot;,&quot;props&quot;:{&quot;kpi_mtd&quot;:[2]}}"></div>', { status: 200, headers: { 'content-type': 'text/html' } });
  };
  c.loggedIn = true;
  assert.deepEqual(await c.getProps('/dashboard', null, { component: 'Dashboard/index', only: ['kpi_mtd'] }), { kpi_mtd: [2] }); // first time: full page, learns the version
  c.clearCache();
  assert.deepEqual(await c.getProps('/dashboard', null, { component: 'Dashboard/index', only: ['kpi_mtd'] }), { kpi_mtd: [1] }); // then: small partial JSON
  assert.equal(seen.at(-1)['X-Inertia-Partial-Data'], 'kpi_mtd');
  assert.equal(seen.at(-1)['X-Inertia-Version'], 'v1');
});
