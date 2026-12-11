import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAccess, parseMyDayPage, canUse, allowedTools } from '../src/worksapp/permissions.js';

const pageHtml = (auth) => {
  const json = JSON.stringify({ component: 'MyDay/index', props: { auth } });
  const enc = json.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  return `<!DOCTYPE html><html><body><div id="app" data-page="${enc}"></div></body></html>`;
};

test('only role, permission names and user id are kept from the page', () => {
  const html = pageHtml({
    user: { id: 5, first_name: 'A', role: 'Advisor', cnic: '12345-1234567-1', phone: '0300' },
    extension: { password: 'sip-secret' },
    permissions: ['myday.more-data', 'tasks.diary', "o'brien & co"],
    sip_server_url: 'x',
  });
  const a = parseAccess(html);
  assert.deepEqual(Object.keys(a).sort(), ['permissions', 'role', 'userId']);
  assert.equal(a.userId, 5);
  assert.equal(a.role, 'Advisor');
  assert.deepEqual(a.permissions, ['myday.more-data', 'tasks.diary', "o'brien & co"]);
  assert.ok(!JSON.stringify(a).includes('sip-secret'));
  assert.ok(!JSON.stringify(a).includes('12345'));
});

test('a page without permissions throws (fail closed)', () => {
  assert.throws(() => parseAccess('<html>login</html>'));
});

test('tools follow the WorksApp permissions; unknown tools are hidden', () => {
  const advisor = { role: 'Advisor', permissions: ['myday.more-data', 'tasks.diary', 'tasks.complete', 'more_deals', 'active-projects'] };
  assert.equal(canUse(advisor, 'get_my_day'), true);
  assert.equal(canUse(advisor, 'complete_task'), true);
  assert.equal(canUse(advisor, 'search_inventory'), false);
  assert.equal(canUse(advisor, 'list_my_rebates'), false);
  assert.equal(canUse(advisor, 'export_everything'), false);
  assert.equal(canUse(undefined, 'get_my_day'), false);
  assert.deepEqual(allowedTools({ permissions: [] }), ['my_access']);
});

test('the My Day page gives counts and rows, and nothing private', () => {
  const json = JSON.stringify({ component: 'MyDay/index', props: {
    auth: { user: { id: 7, role: 'Advisor', cnic: '12345-1234567-1' }, extension: { password: 'sip-secret' }, permissions: ['myday.more-data'] },
    count: { today: 31, done: 2, overdue: '99+' }, dates: { current: { value: '2026-12-11' } },
    leadsdata: [{ lead_id: 1, name: 'A' }],
  } });
  const html = `<div data-page="${json.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`;
  const p = parseMyDayPage(html);
  assert.deepEqual(p.counts, { today: 31, done: 2, overdue: '99+' });
  assert.equal(p.rows.length, 1);
  assert.equal(p.access.userId, 7);
  assert.ok(!JSON.stringify(p).includes('sip-secret'));
  assert.ok(!JSON.stringify(p).includes('12345'));
});
