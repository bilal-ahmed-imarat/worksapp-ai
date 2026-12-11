// The no-bulk rule (Jadoon, 2026-12-11): these routes must be refused even if someone
// adds them to the allowlist by mistake, and only one record may change per request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WorksAppClient, NotAllowedError } from '../src/worksapp/client.js';

const routes = fs.readFileSync(new URL('./fixtures/dangerous-routes.txt', import.meta.url), 'utf8')
  .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/));
const c = new WorksAppClient({ baseUrl: 'https://example.invalid', email: 'x@y.z', cookies: { a: '1' } });

test(`all ${routes.length} bulk/export/delete/transfer/admin routes are blocked`, () => {
  assert.ok(routes.length > 100);
  for (const [method, path] of routes) {
    assert.throws(() => c._checkAllowed(method, path), (e) => e instanceof NotAllowedError && /not available in Claude, for anyone/.test(e.message), `${method} ${path} was not hard-blocked`);
  }
});

test('the routes the tools use are allowed', () => {
  const ok = [
    ['GET', '/myday/more'], ['GET', '/myday'], ['GET', '/diary/tasks'],
    ['POST', '/diary/tasks/0b9f3c1e-1234-4abc-9def-0123456789ab/complete'], ['POST', '/tasks/store'],
    ['GET', '/more-deals'], ['GET', '/more-clients'], ['GET', '/more-leads'], ['GET', '/more-lead-items'],
    ['GET', '/capstone/inventories'], ['GET', '/active/projects/list'], ['GET', '/rebates-data/more'],
  ];
  for (const [m, p] of ok) assert.doesNotThrow(() => c._checkAllowed(m, p), `${m} ${p}`);
});

test('anything not on the allowlist is refused', () => {
  for (const [m, p] of [['GET', '/reports/mm-summary'], ['GET', '/reports/team/dashboard'], ['POST', '/reports/pc'], ['POST', '/api/lead/store'], ['GET', '/accessible/users'], ['POST', '/more-deals'], ['GET', '/myday/1']]) {
    assert.throws(() => c._checkAllowed(m, p), NotAllowedError, `${m} ${p}`);
  }
});

test('a request that changes more than one record is refused before it is sent', async () => {
  await assert.rejects(c._raw('POST', '/tasks/store', { body: { ids: [1, 2] } }), /one record/);
});
