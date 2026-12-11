// Read-only check: signs in to WorksApp and prints the SHAPE (field names and
// types, no values) of the responses the tools rely on. Run: npm run probe
import { config, assertConfig } from '../src/config.js';
import { WorksAppClient } from '../src/worksapp/client.js';

assertConfig('stdio');
const c = new WorksAppClient({ email: config.email, password: config.password });

const shape = (v, d = 0) => {
  if (d > 3) return typeof v;
  if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1), `(${v.length} items)`] : [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).map((k) => [k, shape(v[k], d + 1)]));
  return typeof v;
};

const checks = [
  ['My Day (today)', '/myday/more', { filter: 'today', type: 'p1', offset: 0, limit: 5 }],
  ['Lead search (filter=all)', '/myday/more', { filter: 'all', type: 'p1', offset: 0, limit: 5, search: 'test' }],
  ['Diary tasks', '/diary/tasks', undefined],
];

try {
  await c.login();
  console.log('Login: OK');
  for (const [label, path, query] of checks) {
    try {
      const data = await c.get(path, query);
      console.log(`\n${label}: OK`);
      console.log(JSON.stringify(shape(data), null, 2));
    } catch (e) {
      console.log(`\n${label}: FAILED - ${e.message}`);
    }
  }
} catch (e) {
  console.log('Login: FAILED -', e.message);
  process.exitCode = 1;
}
