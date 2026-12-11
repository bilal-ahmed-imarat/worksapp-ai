// Turns raw WorksApp rows into short, readable results for Claude.
// WorksApp sends dates as text like "11 December 2026, 12:00 AM" or "07 December, 10:38 AM".

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// "18 August 2026" / "11 December 2026, 12:00 AM" / "07 December, 10:38 AM" -> { date: 'YYYY-MM-DD', time: 'HH:MM' | null }
export function parseWaDate(value, now = new Date()) {
  const s = String(value || '').trim();
  const m = s.match(/^(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?(?:,\s*(\d{1,2}):(\d{2})\s*(AM|PM))?$/i);
  if (!m) {
    const iso = s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    return iso ? { date: iso[1], time: iso[2] ? `${iso[2]}:${iso[3]}` : null } : { date: null, time: null };
  }
  const month = MONTHS.indexOf(m[2].toLowerCase());
  if (month < 0) return { date: null, time: null };
  const year = m[3] ? Number(m[3]) : now.getFullYear();
  const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
  let time = null;
  if (m[4]) {
    let h = Number(m[4]) % 12;
    if (m[6].toUpperCase() === 'PM') h += 12;
    time = `${String(h).padStart(2, '0')}:${m[5]}`;
    if (time === '00:00') time = null; // WorksApp uses 12:00 AM for "no time set"
  }
  return { date, time };
}

// Today's date in Pakistan time (the server may run in UTC).
export function todayPk(now = new Date()) {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}

const STEP_LABELS = {
  p1: 'P1', kyc: 'KYC', booking_form: 'Booking form', receiving_report: 'Receiving report', p3: 'P3',
  kfi: 'KFI', bp: 'BP', ipm: 'IPM', cp: 'CP',
};
const label = (v) => (v ? STEP_LABELS[v] || String(v).replace(/_/g, ' ') : undefined);

// Names that are clearly UAT junk ("asdasd", "test", "xyz"...). Only flagged, never hidden.
export function looksLikeTestData(name) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return true;
  if (/\b(test\w*|dummy|asd\w*|sdf\w*|qwe\w*|xyz|abc)\b/.test(n)) return true;
  const letters = n.replace(/[^a-z]/g, '');
  return letters.length >= 4 && new Set(letters).size <= 3; // "asdasd asdasd", "aaaa"
}

// One My Day row -> compact item.
export function compactMyDay(r, today = todayPk()) {
  const { date, time } = parseWaDate(r.start_time);
  const item = {
    lead_id: r.lead_id,
    name: r.name,
    step: label(r.step),
    action: r.status || undefined, // call / meeting / ...
    time: time || undefined,
    open_tasks: r.task_count || undefined,
  };
  if (date && date < today) item.since = date; // carried forward from an earlier day
  const state = String(r.current_status || '').replace(/[\s_]/g, '').toLowerCase();
  if (state && state !== 'inprogress') item.state = String(r.current_status).replace(/_/g, ' ');
  if (looksLikeTestData(r.name)) item.test_data = true;
  return item;
}

// Group compact items by step and sort each group by time (no-time last).
export function groupByStep(items) {
  const groups = {};
  for (const { step, ...rest } of items) (groups[step || 'Other'] ||= []).push(rest); // step is the group name
  for (const list of Object.values(groups)) list.sort((a, b) => (a.time || '99') .localeCompare(b.time || '99'));
  return groups;
}

export function countBy(items, key) {
  const out = {};
  for (const i of items) { const k = i[key] || 'other'; out[k] = (out[k] || 0) + 1; }
  return out;
}

const words = (v) => (v ? String(v).replace(/_/g, ' ') : undefined);

// Deals / clients / leads / Data Bank rows -> compact item. Never includes phone or email
// (WorksApp does not send them on these lists, and we would drop them anyway).
export function compactRecord(r) {
  const { date, time } = parseWaDate(r.start_time);
  const item = {
    lead_id: r.lead_id ?? r.id,
    name: r.name,
    step: label(r.step),
    status: words(r.status),
    date: date || undefined,
    time: time || undefined,
  };
  if (looksLikeTestData(r.name)) item.test_data = true;
  return item;
}

const num = (v) => (v === null || v === undefined || v === '' || v === 'null' ? undefined : Number.isFinite(Number(v)) ? Number(v) : v);
const parseList = (v) => {
  if (Array.isArray(v)) return v.join(', ');
  try { const j = JSON.parse(v); return Array.isArray(j) ? j.join(', ') : undefined; } catch { return v || undefined; }
};

// Capstone inventory row -> compact unit.
export function compactUnit(r) {
  return {
    code: r.unique_code,
    project: r.project_name,
    project_id: num(r.project_id),
    type: r.inventory_type,
    unit_no: r.shop_apartment_no || undefined,
    floor: r.floor_name || undefined,
    beds: r.bed_type || undefined,
    size_sqft: num(r.total_sq_ft),
    available_sqft: num(r.remaining_sq_ft ?? r.available_sqft),
    rate_per_sqft: num(r.rate_per_sq_ft),
    total_price: num(r.total_unit_price),
    product: parseList(r.product_names),
    product_type: r.product_type || undefined,
    view: r.category_view || undefined,
    fractional: r.is_fractional === 'yes' || r.is_fractional === true ? true : undefined,
  };
}

export function compactRebate(r) {
  return {
    id: r.id,
    name: r.name,
    amount: num(r.unit_value),
    status: words(r.status),
    category: words(r.rebate_category),
    created: String(r.created_at || '').slice(0, 10) || undefined,
  };
}

// Drop undefined keys so results stay short.
export function clean(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// Add days to a YYYY-MM-DD date.
export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// One row of the "My Tasks" list (GET /my-tasks) -> compact meeting/call.
// Rows look like { id, uuid, lead_id, lead_name, type: "Meeting"|"Call", start: "12 December 2026, 04:00 PM",
// end, done: "Pending"|"Done", description, user_id, ... }. Phone/CNIC are not in these rows.
export function compactTask(r) {
  const s = parseWaDate(r.start);
  const e = parseWaDate(r.end);
  const leadId = num(r.lead_id);
  const item = {
    task_id: num(r.id),
    uuid: typeof r.uuid === 'string' && /^[0-9a-f-]{36}$/i.test(r.uuid) ? r.uuid : undefined,
    type: String(r.type || '').toLowerCase() || undefined, // meeting | call
    date: s.date || undefined,
    time: s.time || undefined,
    end_time: e.time || undefined,
    lead_id: typeof leadId === 'number' ? leadId : undefined,
    name: r.lead_name && r.lead_name !== '-' ? r.lead_name : undefined,
    note: String(r.description || '').trim().slice(0, 200) || undefined,
    done: String(r.done || '').toLowerCase() === 'done' || undefined,
  };
  if (item.name && looksLikeTestData(item.name)) item.test_data = true;
  return item;
}
