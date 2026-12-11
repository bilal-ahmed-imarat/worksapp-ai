import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorksAppClient } from '../src/worksapp/client.js';

test('reads are cached per employee and any change clears the cache', async () => {
  const c = new WorksAppClient({ cookies: { a: '1' } });
  let n = 0;
  c.request = async (method) => { n++; return method === 'POST' ? { success: true } : { n }; };
  const [a, b] = await Promise.all([c.get('/myday/more', { x: 1 }), c.get('/myday/more', { x: 1 })]);
  assert.equal(n, 1, 'two identical reads at once = one WorksApp call');
  assert.deepEqual(a, b);
  await c.get('/myday/more', { x: 2 });
  assert.equal(n, 2);
  await c.post('/tasks/store', {});
  await c.get('/myday/more', { x: 1 });
  assert.equal(n, 4, 'after a save the next read goes to WorksApp again');
});

test('/my-tasks is allowed, deletes still blocked', () => {
  const c = new WorksAppClient({});
  c._checkAllowed('GET', '/my-tasks');
  assert.throws(() => c._checkAllowed('GET', '/tasks-delete/5'));
});
