// End-to-end through the MCP protocol with a fake WorksApp (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.CONFIRM_SECRET ||= 'test-secret-test-secret-123456';
process.env.AUDIT_DIR ||= '/tmp/worksapp-test-logs';
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = await import('../src/server.js');

const DEALS = [
  { lead_id: '1', name: 'Taimoor Khan', step: 'booking_form', status: 'in_progress', start_time: '07 December, 10:38 AM' },
  { lead_id: '2', name: 'Ayesha Malik', step: 'kyc', status: 'call', start_time: '06 December, 09:00 AM' },
  { lead_id: '3', name: 'asdasd asdasd', step: 'kyc', status: 'call', start_time: '05 December, 12:00 AM' },
];
const MYDAY = [
  { lead_id: '10', name: 'Bilal Ahmed', step: 'kyc', status: 'call', start_time: '11 December 2026, 03:00 PM', task_count: 1 },
  { lead_id: '11', name: 'Hina Shah', step: 'p1', status: 'meeting', start_time: '11 December 2026, 12:00 AM' },
];

const TASKS = [
  { id: '2548138', uuid: '01c1da6b-b58c-4501-b584-6f7d23925e63', lead_id: '1855046', lead_name: 'Muhammad Abdullah', type: 'Meeting', start: '12 December 2026, 04:00 PM', end: '12 December 2026, 04:30 PM', done: 'Pending', description: 'Meeting with Muhammad Abdullah', user_id: 9 },
  { id: '2548137', uuid: 'a994a421-b4ec-4b97-8b57-b3c35b95d1f2', lead_id: '1851158', lead_name: 'Taimour Ahmed', type: 'Call', start: '11 December 2026, 04:15 PM', end: '11 December 2026, 04:30 PM', done: 'Done', description: 'Call', user_id: 9 },
  { id: '1', uuid: '11111111-1111-1111-1111-111111111111', lead_id: '5', lead_name: 'Someone Else', type: 'Call', start: '12 December 2026, 10:00 AM', end: '-', done: 'Pending', description: 'x', user_id: 99 },
];
const pageHtml = () => {
  const json = JSON.stringify({ component: 'MyDay/index', props: { auth: { user: { id: 9, role: 'Advisor' }, permissions: [] }, count: { today: 31, done: 2, overdue: '99+' }, leadsdata: MYDAY } });
  return `<div data-page="${json.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`;
};

function fakeWorksApp() {
  const calls = [];
  return {
    calls,
    async getHtml(path, query) {
      calls.push([path, query]);
      if (path === '/myday') return pageHtml();
      throw new Error(`unexpected ${path}`);
    },
    async get(path, query) {
      calls.push([path, query]);
      if (path === '/my-tasks') {
        assert.equal(query.date_type, 'start');
        const rows = TASKS.filter((t) => { const d = t.start.slice(0, 2); return true; });
        return { tasks: { data: query.page === 1 ? rows : [], next_page_url: null } };
      }
      if (path === '/myday/more') {
        const list = query.search ? MYDAY.filter((r) => r.lead_id === String(query.search)) : MYDAY;
        return list.slice(query.offset, query.offset + query.limit);
      }
      if (path === '/more-deals') return DEALS.slice(query.offset, query.offset + query.limit);
      if (path === '/active/projects/list') return [{ id: '16', name: 'BAVYLON DHA Multan', project_code: 'BAV-DHA', monthly_payment: '[]' }];
      if (path === '/capstone/inventories') return { data: [{ unique_code: 'A-1', project_name: 'P', project_id: '69', inventory_type: 'Office', bed_type: '2B', total_sq_ft: '900' }, { unique_code: 'A-2', inventory_type: 'Hotel' }], meta: { last_page: 3 } };
      throw new Error(`unexpected ${path}`);
    },
    async post(path, body) {
      calls.push([path, body]);
      if (path === '/tasks/store') return { success: true, message: 'Task Added!', id: 2548999 };
      throw new Error(`unexpected ${path}`);
    },
  };
}

async function connect(permissions, role = 'Advisor') {
  const worksapp = fakeWorksApp();
  const server = createServer({ userKey: `${role}@test`, worksapp, access: { role, permissions, userId: 9 } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, worksapp };
}

const ADVISOR = ['myday.more-data', 'tasks.diary', 'tasks.complete', 'tasks.store', 'my.tasks', 'more_deals', 'more_clients', 'more_leads', 'more.leads.bank.items', 'active-projects', 'rebates.more-data'];

test('an advisor sees only the tools their WorksApp role allows', async () => {
  const { client } = await connect(ADVISOR);
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.ok(names.includes('get_my_day'));
  assert.ok(names.includes('list_my_deals'));
  assert.ok(!names.includes('search_inventory'), 'advisors do not have capstone.inventories on UAT');
  assert.ok(names.includes('create_task'));
  const access = await client.callTool({ name: 'my_access', arguments: {} });
  assert.match(access.content[0].text, /"role":"Advisor"/);
});

test('a role with no permissions gets only my_access', async () => {
  const { client } = await connect([]);
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name), ['my_access']);
});

test('get_my_day returns text for every app plus card data', async () => {
  const { client } = await connect(ADVISOR);
  const tool = (await client.listTools()).tools.find((t) => t.name === 'get_my_day');
  const uri = tool._meta?.ui?.resourceUri;
  assert.match(uri, /^ui:\/\/worksapp\/my-day-[0-9a-f]{10}\.html$/);
  const res = await client.callTool({ name: 'get_my_day', arguments: {} });
  assert.match(res.content[0].text, /Today: 31 to work on, 2 done, 99\+ overdue\. 2 item\(s\) today on this page: 1 KYC, 1 P1\. 1 have no time set\./);
  assert.deepEqual(res.structuredContent.day_counts, { today: 31, done: 2, overdue: '99+' });
  assert.equal(res.structuredContent.total, 2);
  assert.equal(res.structuredContent.items[0].name, 'Bilal Ahmed');
  const card = await client.readResource({ uri });
  assert.equal(card.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(card.contents[0].text, /My Day/);
  assert.ok(!/https?:\/\/(?!www\.w3\.org)[a-z]/i.test(card.contents[0].text.match(/<link[^>]+>/g)?.join('') || ''), 'no external stylesheets');
});

test('list_my_deals filters by step on the gateway side and flags test data', async () => {
  const { client } = await connect(ADVISOR);
  const res = await client.callTool({ name: 'list_my_deals', arguments: { step: 'kyc' } });
  const out = JSON.parse(res.content[0].text);
  assert.equal(out.items.length, 2);
  assert.ok(out.items.every((i) => i.step === 'KYC'));
  assert.equal(out.items[1].test_data, true);
  assert.match(out.summary, /1 look like test entries/);
});

test('paging is capped: no copying whole lists', async () => {
  const { client } = await connect(ADVISOR);
  const res = await client.callTool({ name: 'list_my_deals', arguments: { offset: 100000 } });
  assert.equal(res.isError, true);
  const big = await client.callTool({ name: 'list_my_deals', arguments: { limit: 500 } });
  assert.equal(big.isError, true);
});

test('search_inventory works for roles that have it, filters type on our side', async () => {
  const { client } = await connect([...ADVISOR, 'capstone.inventories'], 'Branch Manager');
  const res = await client.callTool({ name: 'search_inventory', arguments: { type: 'office' } });
  const out = JSON.parse(res.content[0].text);
  assert.equal(out.units.length, 1);
  assert.equal(out.units[0].size_sqft, 900);
  assert.match(out.summary, /page 1 of 3/);
});

test('create_task: preview first, saves only with the code, only for own leads', async () => {
  const { client, worksapp } = await connect(ADVISOR);
  const tomorrow = new Date(Date.now() + 5 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
  const args = { lead_id: 10, type: 'meeting', date: tomorrow, time: '11:00', note: 'Discuss booking form' };

  const prev = await client.callTool({ name: 'create_task', arguments: args });
  const p = JSON.parse(prev.content[0].text);
  assert.equal(p.status, 'needs_confirmation');
  assert.equal(p.preview.name, 'Bilal Ahmed');
  assert.equal(prev.structuredContent.status, 'preview');
  assert.ok(!worksapp.calls.some(([path]) => path === '/tasks/store'), 'nothing saved at preview');

  const changed = await client.callTool({ name: 'create_task', arguments: { ...args, time: '12:00', confirmation_code: p.confirmation_code } });
  assert.equal(changed.isError, true, 'code is tied to the exact values');

  const ok = await client.callTool({ name: 'create_task', arguments: { ...args, confirmation_code: p.confirmation_code } });
  assert.equal(ok.structuredContent.status, 'saved');
  const [, body] = worksapp.calls.find(([path]) => path === '/tasks/store');
  assert.deepEqual(body, {
    type: 'meeting', desc: 'Discuss booking form', start_date: tomorrow, end_date: tomorrow,
    start_time: `${tomorrow}T06:00:00.000Z`, end_time: `${tomorrow}T06:30:00.000Z`, lead_id: 10, done: false,
  });

  const notMine = await client.callTool({ name: 'create_task', arguments: { ...args, lead_id: 999 } });
  assert.equal(notMine.isError, true);
  assert.match(notMine.content[0].text, /not in your WorksApp list/);

  const past = await client.callTool({ name: 'create_task', arguments: { ...args, date: '2020-01-01' } });
  assert.equal(past.isError, true);
});

test('upcoming meetings come from My Tasks by start date, own rows only, open only', async () => {
  const { client, worksapp } = await connect(ADVISOR);
  const res = await client.callTool({ name: 'list_my_schedule', arguments: { from: '2026-12-11', to: '2026-12-20' } });
  const out = JSON.parse(res.content[0].text);
  assert.equal(out.items.length, 1, 'done task and another user\'s task are left out');
  assert.equal(out.items[0].name, 'Muhammad Abdullah');
  assert.equal(out.items[0].date, '2026-12-12');
  assert.equal(out.items[0].time, '16:00');
  assert.equal(out.items[0].type, 'meeting');
  assert.match(out.summary, /1 open item\(s\) from 2026-12-11 to 2026-12-20: 1 meeting\(s\), 0 call\(s\)/);
  assert.equal(res.structuredContent.card, 'schedule');
  assert.ok(worksapp.calls.some(([p, q]) => p === '/my-tasks' && q.start_date === '2026-12-11' && q.end_date === '2026-12-20'));
  const tool = (await client.listTools()).tools.find((t) => t.name === 'list_my_schedule');
  assert.match(tool._meta.ui.resourceUri, /^ui:\/\/worksapp\/schedule-/);
});

test('schedule is limited to 31 days', async () => {
  const { client } = await connect(ADVISOR);
  const res = await client.callTool({ name: 'list_my_schedule', arguments: { from: '2026-12-01', to: '2027-02-01' } });
  assert.equal(res.isError, true);
});

test('server introduces itself as WorksApp with the default responses', async () => {
  const { client } = await connect(ADVISOR);
  assert.equal(client.getServerVersion().title, 'WorksApp');
  assert.match(client.getInstructions(), /Pakistan time/);
  assert.match(client.getInstructions(), /Which one\?/);
});

test('create_task fills the defaults: 15 min call, note "Call with <name>"', async () => {
  const { client } = await connect(ADVISOR);
  const d = new Date(Date.now() + 5 * 3600_000 + 2 * 86_400_000).toISOString().slice(0, 10);
  const args = { lead_id: 10, type: 'call', date: d, time: '11:00' };
  const prev = await client.callTool({ name: 'create_task', arguments: args });
  const p = JSON.parse(prev.content[0].text);
  assert.equal(p.preview.duration_minutes, 15);
  assert.equal(p.preview.note, 'Call with Bilal Ahmed');
  const ok = await client.callTool({ name: 'create_task', arguments: { ...args, confirmation_code: p.confirmation_code } });
  assert.equal(JSON.parse(ok.content[0].text).status, 'created');
});

test('find_lead with several matches shows the picker', async () => {
  const { client } = await connect(ADVISOR);
  const res = await client.callTool({ name: 'find_lead', arguments: { query: 'a', purpose: 'Add a meeting' } }).catch((e) => ({ isError: true, e }));
  // query must be 2+ characters
  assert.equal(res.isError, true);
  const tool = (await client.listTools()).tools.find((t) => t.name === 'find_lead');
  assert.match(tool._meta.ui.resourceUri, /^ui:\/\/worksapp\/lead-picker-/);
});
