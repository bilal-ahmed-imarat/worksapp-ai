// My Day card. Gets the get_my_day result from Claude and draws it.
// Names come from WorksApp, so everything is written with textContent (never innerHTML).
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';

const STEP_COLORS = {
  P1: 'var(--wa-p1)', KYC: 'var(--wa-kyc)', 'Booking form': 'var(--wa-bf)',
  'Receiving report': 'var(--wa-rr)', P3: 'var(--wa-p3)',
};
const color = (step) => STEP_COLORS[step] || 'var(--wa-other)';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const root = document.getElementById('root');
const app = new App({ name: 'WorksApp My Day', version: '1.0.0' });
let current = null;
let busy = false;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}

function countUp(node, to) {
  if (reduced() || to < 2) { node.firstChild.textContent = String(to); return; }
  const start = performance.now();
  const dur = Math.min(900, 300 + to * 40);
  const tick = (t) => {
    const p = Math.min(1, (t - start) / dur);
    node.firstChild.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function confetti(host) {
  if (reduced()) return;
  const box = el('div', 'confetti');
  const colors = ['#2FC79D', '#E8A13A', '#5B5BD6', '#3B82F6', '#ffffff'];
  for (let i = 0; i < 26; i++) {
    const b = el('b');
    b.style.left = `${Math.random() * 100}%`;
    b.style.background = colors[i % colors.length];
    b.style.setProperty('--dx', `${(Math.random() - 0.5) * 80}px`);
    b.style.setProperty('--rot', `${Math.random() * 540}deg`);
    b.style.animationDelay = `${Math.random() * 0.25}s`;
    box.appendChild(b);
  }
  host.appendChild(box);
  setTimeout(() => box.remove(), 1800);
}

const prettyDate = (iso) => {
  const d = iso ? new Date(`${iso}T00:00:00`) : new Date();
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};
const timeLabel = (t) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function render(data) {
  current = data;
  root.replaceChildren();
  const overdue = data.filter === 'overdue';

  // Header: gradient, big count-up number, one chip per step.
  const head = el('div', 'head');
  head.appendChild(el('div', 'kicker', `My Day · ${overdue ? 'Overdue' : data.filter === 'done' ? 'Done' : prettyDate(data.date)}`));
  const big = el('div', 'big');
  big.appendChild(document.createTextNode('0'));
  big.appendChild(el('small', null, overdue ? 'overdue' : data.filter === 'done' ? 'done' : 'to work on'));
  head.appendChild(big);
  const chips = el('div', 'chips');
  Object.entries(data.counts || {}).forEach(([step, n], i) => {
    const c = el('span', 'chip');
    const dot = el('i'); dot.style.background = color(step);
    c.append(dot, `${n} ${step}`);
    c.style.animationDelay = `${0.15 + i * 0.06}s`;
    chips.appendChild(c);
  });
  if (data.no_time) chips.appendChild(el('span', 'chip', `${data.no_time} no time set`));
  head.appendChild(chips);
  root.appendChild(head);
  countUp(big, data.total || 0);

  // Body: rows grouped by step, each rising in.
  const body = el('div', 'body');
  const items = data.items || [];
  if (!items.length) {
    const e = el('div', 'empty');
    e.append(el('b', null, overdue ? 'Nothing overdue 🎉' : 'All clear!'), el('span', null, 'Nothing waiting for you in WorksApp right now.'));
    body.appendChild(e);
    if (!overdue || data.total === 0) setTimeout(() => confetti(head), 150);
  }
  // Same counting as the header: real items grouped by step, sorted by time (no time last).
  // Test entries go in their own dimmed group at the end, so the numbers always match the chips.
  const groups = {};
  const tests = [];
  for (const it of items) (it.test_data ? tests : (groups[it.step || 'Other'] ||= [])).push(it);
  for (const list of Object.values(groups)) list.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  if (tests.length) groups['Test entries'] = tests;
  let n = 0;
  for (const [step, list] of Object.entries(groups)) {
    const g = el('div', 'group');
    const sw = el('i'); sw.style.background = color(step);
    g.append(sw, `${step} · ${list.length}`);
    body.appendChild(g);
    for (const it of list) {
      const row = el('div', `row rise${it.test_data ? ' test' : ''}`);
      row.style.animationDelay = `${0.05 * n++}s`;
      const bar = el('div', 'bar'); bar.style.background = color(step);
      const mid = el('div');
      mid.appendChild(el('div', 'name', it.name || `Lead ${it.lead_id}`));
      const meta = el('div', 'meta');
      if (it.action) meta.appendChild(el('span', `pill${overdue ? ' hot' : ''}`, it.action));
      meta.append(`#${it.lead_id}`);
      if (it.open_tasks) meta.append(` · ${it.open_tasks} open task${it.open_tasks > 1 ? 's' : ''}`);
      if (it.since) meta.append(` · since ${new Date(`${it.since}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: it.since.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })}`);
      if (it.state) meta.append(` · ${it.state}`);
      if (it.test_data) meta.append(' · test entry');
      mid.appendChild(meta);
      const when = timeLabel(it.time);
      row.append(bar, mid, el('div', `when${when ? '' : ' none'}`, when || 'No time'));
      body.appendChild(row);
    }
  }
  root.appendChild(body);

  // Footer: at most two actions.
  const foot = el('div', 'foot');
  foot.appendChild(el('div', 'note', data.next_offset ? `Showing ${data.offset + 1}–${data.offset + items.length}` : 'From WorksApp, just now'));
  const toggle = el('button', null, overdue ? 'Show today' : 'Show overdue');
  toggle.onclick = () => load({ filter: overdue ? 'today' : 'overdue', offset: 0 });
  foot.appendChild(toggle);
  if (data.next_offset) {
    const more = el('button', 'primary', 'Next');
    more.onclick = () => load({ filter: data.filter, offset: data.next_offset });
    foot.appendChild(more);
  }
  root.appendChild(foot);
}

async function load(args) {
  if (busy) return;
  busy = true;
  root.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    const res = await app.callServerTool({ name: 'get_my_day', arguments: { ...args, limit: current?.limit || 10 } });
    if (res?.structuredContent) render(res.structuredContent);
    else throw new Error('no data');
  } catch {
    root.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    const note = root.querySelector('.note');
    if (note) note.textContent = 'Could not refresh. Ask Claude again.';
  } finally {
    busy = false;
  }
}

function applyHost(ctx) {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

app.ontoolresult = (result) => {
  if (result?.structuredContent) render(result.structuredContent);
};
app.onhostcontextchanged = applyHost;
app.connect().then(() => applyHost(app.getHostContext())).catch(() => {});
