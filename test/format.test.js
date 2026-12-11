import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWaDate, todayPk, looksLikeTestData, compactMyDay, groupByStep, compactRecord, compactUnit, compactRebate } from '../src/tools/format.js';

const now = new Date('2026-12-11T09:00:00Z');

test('parseWaDate handles WorksApp date text', () => {
  assert.deepEqual(parseWaDate('18 August 2026'), { date: '2026-08-18', time: null });
  assert.deepEqual(parseWaDate('11 December 2026, 12:00 AM'), { date: '2026-12-11', time: null }); // 12:00 AM = no time
  assert.deepEqual(parseWaDate('07 December, 10:38 AM', now), { date: '2026-12-07', time: '10:38' });
  assert.deepEqual(parseWaDate('07 December, 12:26 PM', now), { date: '2026-12-07', time: '12:26' });
  assert.deepEqual(parseWaDate('1 March 2027, 9:05 PM'), { date: '2027-03-01', time: '21:05' });
  assert.deepEqual(parseWaDate('2026-12-11 14:30:00'), { date: '2026-12-11', time: '14:30' });
  assert.deepEqual(parseWaDate(''), { date: null, time: null });
  assert.deepEqual(parseWaDate('December, 04'), { date: null, time: null });
});

test('todayPk uses Pakistan time', () => {
  assert.equal(todayPk(new Date('2026-12-11T20:00:00Z')), '2026-12-12');
  assert.equal(todayPk(new Date('2026-12-11T18:59:00Z')), '2026-12-11');
});

test('test-data names are flagged, real names are not', () => {
  for (const n of ['asdasd asdasd', 'test client', 'xyz', 'aaaa', '']) assert.equal(looksLikeTestData(n), true, n);
  for (const n of ['Taimoor Khan', 'Arslan Javed', 'Bilawal']) assert.equal(looksLikeTestData(n), false, n);
});

test('My Day rows become short items grouped by step, timed first', () => {
  const items = [
    { lead_id: 1, name: 'Ali Raza', step: 'kyc', status: 'call', start_time: '11 December 2026, 12:00 AM' },
    { lead_id: 2, name: 'Sara Khan', step: 'kyc', status: 'meeting', start_time: '11 December 2026, 03:00 PM', task_count: 2 },
    { lead_id: 3, name: 'Omar', step: 'booking_form', status: 'call', start_time: '11 December 2026, 10:00 AM' },
  ].map((r) => compactMyDay(r));
  const g = groupByStep(items);
  assert.deepEqual(Object.keys(g), ['KYC', 'Booking form']);
  assert.equal(g.KYC[0].lead_id, 2);
  assert.equal(g.KYC[0].time, '15:00');
  assert.equal(g.KYC[0].open_tasks, 2);
  assert.equal(g.KYC[1].time, undefined);
});

test('records, units and rebates keep only safe, short fields', () => {
  const r = compactRecord({ lead_id: '9', name: 'Taimoor Khan', step: 'booking_form', status: 'in_progress', start_time: '07 December, 10:38 AM', phone: '0300', email: 'a@b.c' });
  assert.equal(r.step, 'Booking form');
  assert.equal(r.status, 'in progress');
  assert.equal(r.phone, undefined);
  assert.equal(r.email, undefined);
  const u = compactUnit({ unique_code: 'X-1', project_name: 'P', project_id: '69', inventory_type: 'Office', total_sq_ft: '1534', product_names: '["High Rental Elite"]', down_payment: 'null', is_fractional: 'yes' });
  assert.equal(u.size_sqft, 1534);
  assert.equal(u.product, 'High Rental Elite');
  assert.equal(u.fractional, true);
  const rb = compactRebate({ id: 1, name: 'N', unit_value: '40000', status: 'inProgress', rebate_category: 'fresh_investment', created_at: '2025-07-10T11:37:54.000000Z' });
  assert.deepEqual(rb, { id: 1, name: 'N', amount: 40000, status: 'inProgress', category: 'fresh investment', created: '2025-07-10' });
});

test('real UAT My Day rows: KFI step, InProgress, carried-forward dates', () => {
  const today = '2026-12-11';
  const a = compactMyDay({ lead_id: 1851022, name: 'new user', start_time: '11 December 2026, 04:03 PM', status: 'call', current_status: 'InProgress', step: 'kfi', task_count: 1 }, today);
  assert.deepEqual(a, { lead_id: 1851022, name: 'new user', step: 'KFI', action: 'call', time: '16:03', open_tasks: 1 });
  const b = compactMyDay({ lead_id: 1854790, name: 'Rana aamir', start_time: '25 June 2026, 01:44 PM', status: 'call', current_status: 'in_progress', step: 'booking_form' }, today);
  assert.equal(b.since, '2026-06-25');
  assert.equal(b.state, undefined);
  for (const n of ['lead test', 'Test Images types', 'tester User', 'abc test', 'Zohran test', 'sdfsdf sdfsdf']) assert.equal(looksLikeTestData(n), true, n);
});
