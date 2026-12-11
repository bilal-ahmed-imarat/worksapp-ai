// My Day card (approved design): progress ring, tiles, Next up list, test entries kept apart.
import { el, header, countUp, ring, tile, pill, t12, dayLabel, startCard } from '../../shared/kit.js';

const root = document.getElementById('root');
let current = null;
let busy = false;
const app = startCard('WorksApp My Day', 'my-day', render);

function rowFor(it, i) {
  const r = el('div', `row rise${it.test_data ? ' test' : ''}`);
  r.style.animationDelay = `${0.3 + i * 0.05}s`;
  const late = !!it.since;
  r.appendChild(el('div', `tm${late ? ' late' : ''}${it.time ? '' : ' none'}`, it.time ? t12(it.time) : late ? dayLabel(it.since, { day: 'numeric', month: 'short' }) : 'No time'));
  const mid = el('div', 'mid');
  mid.appendChild(el('div', 'nm', it.name || `Lead ${it.lead_id}`));
  const meta = [it.action ? it.action[0].toUpperCase() + it.action.slice(1) : null, `#${it.lead_id}`,
    it.open_tasks ? `${it.open_tasks} open task${it.open_tasks > 1 ? 's' : ''}` : null,
    late ? `since ${dayLabel(it.since, { day: 'numeric', month: 'short' })}` : null, it.state].filter(Boolean).join(' · ');
  mid.appendChild(el('div', 'mt', meta));
  r.appendChild(mid);
  if (it.step) r.appendChild(pill(it.step));
  return r;
}

function render(d) {
  current = d;
  root.replaceChildren();
  const items = d.items || [];
  const real = items.filter((i) => !i.test_data);
  const tests = items.filter((i) => i.test_data);
  const c = d.day_counts || null;
  const todayMode = d.filter === 'today';
  const done = c && Number.isFinite(c.done) ? c.done : null;
  const left = c && Number.isFinite(c.today) ? c.today : real.length;
  const total = done !== null ? done + left : null;
  const pct = total ? Math.round((done / total) * 100) : null;

  const title = todayMode ? 'My Day' : d.filter === 'overdue' ? 'Overdue' : d.filter === 'done' ? 'Done today' : 'My Day, all';
  const head = header(title, dayLabel(d.date), pct !== null && todayMode ? `${pct}%` : String(real.length), pct !== null && todayMode ? 'of today done' : 'on this list');
  root.appendChild(head);
  if (pct !== null && todayMode) countUp(head.hero, pct, '%'); else countUp(head.hero, real.length);

  if (todayMode && total) {
    const top = el('div', 'top rise');
    top.appendChild(ring(done, total));
    const tiles = el('div', 'tiles');
    const noTime = d.no_time || 0;
    const t1 = tile(left, 'left today', 'ok');
    const overdue = c.overdue ?? 0;
    const t2 = tile(overdue, 'overdue', overdue ? 'hot' : '', !!overdue && overdue !== 0);
    const t3 = tile(noTime, 'no time set');
    tiles.append(t1, t2, t3);
    top.appendChild(tiles);
    root.appendChild(top);
    countUp(t1.num, left); countUp(t3.num, noTime);
    if (typeof overdue === 'number') countUp(t2.num, overdue);
  }

  if (!real.length) {
    const e = el('div', 'empty rise');
    e.append(el('b', null, d.filter === 'overdue' ? 'Nothing overdue.' : 'All clear.'), el('span', null, 'Nothing waiting for you in WorksApp right now.'));
    root.appendChild(e);
  } else {
    const sorted = [...real].sort((a, b) => (a.since ? '0' : '1').concat(a.time || '99').localeCompare((b.since ? '0' : '1').concat(b.time || '99')));
    const late = sorted.filter((i) => i.since);
    const now = sorted.filter((i) => !i.since);
    let n = 0;
    if (now.length) {
      root.appendChild(el('div', 'label', todayMode ? 'Next up' : 'List'));
      const box = el('div', 'rows'); now.forEach((it) => box.appendChild(rowFor(it, n++))); root.appendChild(box);
    }
    if (late.length) {
      root.appendChild(el('div', 'label', 'Carried over from earlier days'));
      const box = el('div', 'rows'); late.forEach((it) => box.appendChild(rowFor(it, n++))); root.appendChild(box);
    }
  }
  if (tests.length) {
    const t = el('details', 'tests');
    t.appendChild(el('summary', null, `${tests.length} test entr${tests.length > 1 ? 'ies' : 'y'} left out of the counts`));
    const box = el('div', 'rows'); tests.forEach((it, i) => box.appendChild(rowFor(it, i))); t.appendChild(box);
    root.appendChild(t);
  }

  const foot = el('div', 'foot');
  foot.appendChild(el('div', 'note', d.next_offset ? `Showing ${d.offset + 1}–${d.offset + items.length}` : 'From WorksApp, just now'));
  const toggle = el('button', d.filter === 'overdue' ? null : 'primary', d.filter === 'overdue' ? 'Show today' : 'Show overdue');
  toggle.type = 'button';
  toggle.onclick = () => load({ filter: d.filter === 'overdue' ? 'today' : 'overdue', offset: 0 });
  foot.appendChild(toggle);
  if (d.next_offset) {
    const more = el('button', null, 'Next'); more.type = 'button';
    more.onclick = () => load({ filter: d.filter, offset: d.next_offset });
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
    if (res?.structuredContent) render(res.structuredContent); else throw new Error('no data');
  } catch {
    root.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    const note = root.querySelector('.note');
    if (note) note.textContent = 'Could not refresh. Ask Claude again.';
  } finally { busy = false; }
}
