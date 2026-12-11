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

function fakeWorksApp() {
  const calls = [];
  return {
    calls,
    async get(path, query) {
      calls.push([path, query]);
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
  const server = createServer({ userKey: `${role}@test`, worksapp, access: { role, permissions } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, worksapp };
}

const ADVISOR = ['myday.more-data', 'tasks.diary', 'tasks.complete', 'tasks.store', 'more_deals', 'more_clients', 'more_leads', 'more.leads.bank.items', 'active-projects', 'rebates.more-data'];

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
  assert.match(res.content[0].text, /2 item\(s\) today: 1 KYC, 1 P1\. 1 have no time set\./);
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
