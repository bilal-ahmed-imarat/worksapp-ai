// A fake WorksApp for the v0.7 report and inventory tools (no network). Dates are relative to today.
import { todayPk, addDays } from '../../src/tools/format.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const wa = (iso, time = '10:00 AM') => { const [y, m, d] = iso.split('-'); return `${d} ${MONTHS[Number(m) - 1]} ${y}, ${time}`; };
const T = todayPk();

export const DASH = {
  kpi_mtd: [{ period: 'MTD', user_id: 9, meeting_achieved: 8, meeting_target: 12, nc_achieved: 21, nc_target: 100, cr_achieved: 7, cr_target: 25, working_days: 10 }],
  kpi_ytd: [{ period: 'YTD', meeting_achieved: 96, meeting_target: 144, nc_achieved: 812, nc_target: 1200, cr_achieved: 214, cr_target: 300 }],
  advisor_target_achieved_mtd: [{ total_installment_target: 30000000, total_installment_achieved: 19000000, total_rental_target: 20000000, total_rental_achieved: 8000000, total_investment_target: 10000000, total_investment_achieved: 1000000, total_target: 60000000, total_achieved: 28000000, booked_units: 3 }],
  advisor_target_achieved_ytd: [{ total_target: null, total_achieved: null, booked_units: 19 }],
  // things the gateway must never pass on
  auth: { user: { id: 9, cnic: '12345-1234567-1', extension: { password: 'sip-secret' } } }, users: [{ id: 1, name: 'Everyone' }],
};
export const DEALS = [
  { lead_id: '1', name: 'Faisal Rehman', step: 'booking_form', status: 'call', start_time: wa(addDays(T, -19)) },
  { lead_id: '2', name: 'Nadia Qureshi', step: 'booking_form', status: 'meeting', start_time: wa(addDays(T, -16)) },
  { lead_id: '3', name: 'Usman Tariq', step: 'kyc', status: 'call', start_time: wa(addDays(T, -15)) },
  { lead_id: '4', name: 'Sana Malik', step: 'p1', status: 'call', start_time: wa(addDays(T, 1)) },
  { lead_id: '5', name: 'Hira Aslam', step: 'p3', status: 'meeting', start_time: wa(T) },
  { lead_id: '6', name: 'asdasd asdasd', step: 'kyc', status: 'call', start_time: wa(addDays(T, -40)) },
  { lead_id: '7', name: 'Kamran Ali', step: 'receiving_report', status: 'call', start_time: wa(addDays(T, -2)) },
];
export const OVERDUE = [
  { lead_id: '1', name: 'Faisal Rehman', step: 'booking_form', status: 'call', start_time: wa(addDays(T, -10)) },
  { lead_id: '2', name: 'Sana Malik', step: 'kyc', status: 'meeting', start_time: wa(addDays(T, -9)) },
  { lead_id: '3', name: 'Usman Tariq', step: 'receiving_report', status: 'call', start_time: wa(addDays(T, -5)) },
  { lead_id: '4', name: 'Bilal Ahmed', step: 'p1', status: 'call', start_time: wa(addDays(T, -2)) },
  { lead_id: '5', name: 'test lead', step: 'p1', status: 'call', start_time: wa(addDays(T, -1)) },
];
const mon = addDays(T, -((new Date(`${T}T00:00:00Z`).getUTCDay() + 6) % 7));
export const TASKS = [
  ...[0, 0, 1, 1, 1, 2, 3, 3].map((d, i) => ({ id: String(100 + i), uuid: `00000000-0000-0000-0000-0000000001${String(i).padStart(2, '0')}`, lead_id: String(10 + i), lead_name: ['Sana Malik', 'Faisal Rehman', 'Hira Aslam', 'Kamran Ali'][i % 4], type: i % 3 ? 'Call' : 'Meeting', start: wa(addDays(mon, d), '11:00 AM'), end: '-', done: addDays(mon, d) <= T ? 'Done' : 'Pending', description: 'Payment plan follow-up', user_id: 9 })),
  { id: '200', uuid: '00000000-0000-0000-0000-000000000200', lead_id: '10', lead_name: 'Sana Malik', type: 'Meeting', start: wa(addDays(T, 2), '04:00 PM'), end: '-', done: 'Pending', description: 'Site visit', user_id: 9 },
  { id: '201', uuid: '00000000-0000-0000-0000-000000000201', lead_id: '10', lead_name: 'Sana Malik', type: 'Call', start: wa(addDays(mon, -5), '11:00 AM'), end: '-', done: 'Done', description: 'Intro call', user_id: 9 },
  { id: '999', uuid: '00000000-0000-0000-0000-000000000999', lead_id: '77', lead_name: 'Not Mine', type: 'Call', start: wa(T), end: '-', done: 'Done', description: 'x', user_id: 99 },
];
export const BOOKINGS = [
  { wid: 9, advisor_name: 'Me', customer_name: 'Hira Aslam', lead_id: 21, customer_primary_contact: '+92 300-0000000', customer_cnic: '11111-1111111-1', project_name: 'Mall of Taxila', product_type: 'installment', status: 'booked', booked_sq_feet: '512.0000', booked_amount: 9800000, booking_start_date: addDays(T, -3) },
  { wid: 9, advisor_name: 'Me', customer_name: 'Sana Malik', lead_id: 22, customer_primary_contact: '+92 300-0000001', customer_cnic: '22222-2222222-2', project_name: 'IMARAT Residencies 2', product_type: 'installment', status: 'booked', booked_sq_feet: '640', booked_amount: 10200000, booking_start_date: addDays(T, -1) },
  { wid: 9, advisor_name: 'Me', customer_name: 'Bilawal Farooq', lead_id: 23, customer_primary_contact: '+92 300-0000002', customer_cnic: '33333-3333333-3', project_name: 'Pakistan Town', product_type: 'rental_appreciation', status: 'in_progress', booked_sq_feet: '250', booked_amount: 2500000, booking_start_date: T },
  { wid: 55, advisor_name: 'Someone else', customer_name: 'Other Client', lead_id: 24, customer_cnic: '44444-4444444-4', project_name: 'X', product_type: 'installment', status: 'booked', booked_amount: 99000000, booking_start_date: T },
];
export const PROJECTS = { projects: { commercial: { under_construction: [
  { project_id: 49, project_name: 'Mall of Taxila', status: 'active' }, { project_id: 34, project_name: 'IMARAT Residencies 2', status: 'active' }, { project_id: 71, project_name: 'Golf Floras 2', status: 'active' },
] } } };
const CATS = {
  49: { installment: [{ design_type_id: 1, design_type: 'Shop', product_type: 'installment', min_price: '9,500,000.00', max_price: '10,600,000.00' }] },
  34: { installment: [{ design_type_id: 2, design_type: '2 Bed', product_type: 'installment', min_price: '10,200,000.00', max_price: '12,000,000.00' }] },
  71: { rental_appreciation: [{ design_type_id: 3, design_type: 'Studio', product_type: 'rental_appreciation', min_price: '3,000,000.00', max_price: '4,000,000.00' }] },
};
const unit = (code, project, type, price, extra = {}) => ({ id: 1, slug: 'x', unique_code: code, project_name: project, inventory_type: type, floor_name: 'Ground 2', total_sq_ft: '512.00', rate_per_sq_ft: '19,140.00', total_unit_price: price, down_payment: '2,450,000.00', monthly_installment: '170,000.00', min_rental: '0.00', max_rental: '0.00', floor_plan_url: 'https://s3/secret?sig=1', ...extra });
const UNITS = {
  1: [unit('MOT-1', 'Mall of Taxila', 'Shop', '9,800,000.00'), unit('MOT-2', 'Mall of Taxila', 'Shop', '10,550,000.00'), unit('MOT-3', 'Mall of Taxila', 'Office', '12,900,000.00')],
  2: [unit('IR2-1', 'IMARAT Residencies 2', 'Apartment', '10,200,000.00')],
  3: [unit('GF2-1', 'Golf Floras 2', 'Studio', '3,500,000.00', { min_rental: '20,000.00', max_rental: '30,000.00' })],
};

export function fakeWorksApp() {
  const calls = [];
  return {
    calls,
    async getProps(path, query, { component, only }) {
      calls.push([path, query, component, only]);
      const pick = (src) => Object.fromEntries(only.map((k) => [k, src[k]]));
      if (path === '/dashboard') return pick(DASH);
      if (path === '/rebates') return pick({ rebateDashboard: { total_rebate: 11, pending_rebate: 2, inprogress_rebate: 3, paid_rebate: 5, rejected_rebate: 1 } });
      if (path === '/reports/advisor-client-calls') return pick({ reports: { data: query.page === 1 ? BOOKINGS : [], next_page_url: null } });
      throw new Error(`unexpected props ${path}`);
    },
    async getHtml(path) { calls.push([path]); throw new Error(`unexpected ${path}`); },
    async get(path, query = {}) {
      calls.push([path, query]);
      if (path === '/more-deals') return DEALS.slice(query.offset, query.offset + query.limit);
      if (path === '/myday/more') {
        if (query.filter === 'overdue') return OVERDUE.slice(query.offset, query.offset + query.limit);
        return [{ lead_id: '10', name: 'Sana Malik', step: 'kyc', status: 'meeting', start_time: wa(addDays(T, 2), '04:00 PM') }].filter((r) => !query.search || r.lead_id === String(query.search));
      }
      if (path === '/my-tasks') return { tasks: { data: query.page === 1 ? TASKS : [], next_page_url: null } };
      if (path === '/rebates-data/more') return [{ id: 1, name: 'Sana Malik', unit_value: 40000, status: 'inProgress', rebate_category: 'fresh_investment', created_at: '2026-12-10T10:00:00Z' }];
      if (path === '/capstone/construction-wise/projects') return PROJECTS;
      if (path === '/capstone/construction-wise/combined-inventory-categories') return CATS[query.project_id] || {};
      if (path === '/capstone/construction-wise/combined-inventories') return { data: UNITS[query.design_type_id] || [], meta: { links: [{ url: 'https://capstone/api?worksapp_user_id=9' }] } };
      throw new Error(`unexpected ${path}`);
    },
    async post() { throw new Error('no writes in reports'); },
  };
}

export const REPORT_PERMS = ['dashboard', 'more_deals', 'myday.more-data', 'my.tasks', 'reports.advisor_client_calls', 'rebates.more-data', 'rebates.index',
  'capstone.construction-wise-projects', 'capstone.combined-inventory-categories', 'capstone.combined-inventories', 'active-projects'];
