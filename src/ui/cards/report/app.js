// One card for every v0.7/v0.8 report (incl. team leaderboard and team activity) (performance, pipeline, overdue, week, bookings, rebates,
// lead profile, units). The server sends a small layout (tiles, bars, rows...) and this card
// draws it in the approved style. All text is set with textContent, never parsed as HTML.
import { el, header, countUp, tile, pill, startCard, askButton, reduced } from '../../shared/kit.js';

const root = document.getElementById('root');
const app = startCard('WorksApp Report', 'report', render);
let state = { tab: null, data: null };

function num(v) { return typeof v === 'number' ? v : null; }

function tilesBlock(tiles) {
  const wrap = el('div', 'stiles rise');
  const grid = el('div', `tiles t${Math.min(4, tiles.length)}`);
  for (const t of tiles) {
    const node = tile(String(t.value ?? '0'), t.label, t.kind, t.pulse);
    if (typeof t.delta === 'number' && t.delta !== 0) node.appendChild(el('div', `delta ${t.delta > 0 ? 'up' : 'down'}`, `${t.delta > 0 ? '▲ +' : '▼ '}${t.delta} vs last week`));
    grid.appendChild(node);
    if (num(t.value) !== null) countUp(node.num, t.value);
  }
  wrap.appendChild(grid);
  return wrap;
}

function bar(label, pctv, value, cls) {
  const r = el('div', 'bar');
  r.appendChild(el('div', 'bar-l', label));
  const track = el('div', 'track');
  const fill = el('div', `fill grow ${cls || ''}`);
  fill.style.width = `${Math.max(0, Math.min(100, pctv || 0))}%`;
  track.appendChild(fill);
  r.append(track, el('div', 'bar-v', value));
  return r;
}

function section(s, i) {
  const out = [];
  if (s.label) out.push(el('div', 'label', s.label));
  const box = el('div', 'sec rise');
  box.style.animationDelay = `${0.15 + i * 0.07}s`;
  if (s.type === 'kpis') {
    box.className += ' kpis';
    for (const k of s.items || []) {
      const c = el('div', 'kpi');
      const top = el('div', 'kpi-top'); top.append(el('span', 'kpi-l', k.label), el('span', 'kpi-t', k.target ? `target ${k.target}` : 'no target'));
      const v = el('div', 'kpi-v', String(k.value)); countUp(v, k.value);
      const behind = k.pct !== null && k.pct !== undefined && k.pct < 50;
      const track = el('div', 'track'); const f = el('div', `fill grow ${behind ? 'hot' : ''}`); f.style.width = `${Math.min(100, k.pct || 0)}%`; track.appendChild(f);
      c.append(top, v, track, el('div', `kpi-p ${behind ? 'hot' : 'ok'}`, k.pct === null || k.pct === undefined ? '' : `${k.pct}% of target`));
      box.appendChild(c);
    }
  } else if (s.type === 'bars') {
    for (const b of s.items || []) box.appendChild(bar(b.label, b.pct, b.value, b.hot ? 'hot' : b.warn ? 'warn' : ''));
  } else if (s.type === 'funnel') {
    const max = Math.max(1, ...(s.items || []).map((f) => f.value || 0));
    for (const f of s.items || []) {
      const r = el('div', 'fun');
      r.appendChild(pill(f.label));
      const track = el('div', 'fun-t'); const b = el('div', 'fun-b grow', String(f.value));
      b.style.width = `${Math.max(8, Math.round(((f.value || 0) / max) * 100))}%`;
      track.appendChild(b); r.appendChild(track); box.appendChild(r);
    }
  } else if (s.type === 'stack') {
    const st = el('div', 'stack');
    const leg = el('div', 'legend');
    (s.items || []).forEach((p, k) => {
      const seg = el('div', `seg grow c${k % 4} ${p.kind || ''}`); seg.style.width = `${p.pct}%`; st.appendChild(seg);
      const l = el('span', 'lg'); const dot = el('i', `c${k % 4} ${p.kind || ''}`); l.append(dot, document.createTextNode(`${p.label} ${p.pct}%`)); leg.appendChild(l);
    });
    box.append(st, leg);
  } else if (s.type === 'columns') {
    box.className += ' cols';
    const max = Math.max(1, ...(s.items || []).map((c) => c.value || 0));
    for (const c of s.items || []) {
      const col = el('div', 'col'); const t = el('div', 'col-t'); const b = el('div', 'col-b rise');
      b.style.height = `${Math.round(((c.value || 0) / max) * 100)}%`; b.title = `${c.value}`;
      t.appendChild(b); col.append(el('div', 'col-n', String(c.value || 0)), t, el('div', 'col-l', c.label)); box.appendChild(col);
    }
  } else if (s.type === 'rows') {
    box.className += ' rows';
    for (const r of s.items || []) {
      const row = el('div', 'row');
      if (r.icon === 'unit') row.appendChild(el('div', 'ico'));
      else if (r.left !== undefined) row.appendChild(el('div', `tm${r.late ? ' late' : ''}`, r.left));
      const mid = el('div', 'mid');
      mid.append(el('div', 'nm', r.name || ''), el('div', 'mt', r.meta || ''));
      if (r.sub) mid.appendChild(el('div', 'mt2', r.sub));
      row.appendChild(mid);
      const right = el('div', 'rt');
      if (r.right) right.appendChild(el('div', 'amt', r.right));
      if (r.pill) right.appendChild(pill(r.pill, r.pillKind));
      row.appendChild(right);
      box.appendChild(row);
    }
  } else if (s.type === 'leaders') {
    // Leaderboard: rank medal, name + move, last month (grey) and this month (green) bars, value + change.
    box.className += ' leaders';
    if (s.legend?.length) {
      const lg = el('div', 'legend lead-legend');
      s.legend.forEach((t, k) => { const l = el('span', 'lg'); l.append(el('i', k === s.legend.length - 1 ? 'now' : 'was'), document.createTextNode(t)); lg.appendChild(l); });
      box.appendChild(lg);
    }
    for (const r of s.items || []) {
      const row = el('div', 'lrow');
      row.appendChild(el('div', `medal m${Math.min(r.rank, 4)}`, String(r.rank)));
      const who = el('div', 'who');
      const nm = el('div', 'nm', r.name || '');
      if (r.move === 'new') nm.appendChild(el('span', 'mv new', 'New'));
      else if (typeof r.move === 'number' && r.move !== 0) nm.appendChild(el('span', `mv ${r.move > 0 ? 'up' : 'down'}`, `${r.move > 0 ? '▲' : '▼'}${Math.abs(r.move)}`));
      who.append(nm, el('div', 'mt', r.meta || ''));
      const bars = el('div', 'lbars');
      if (typeof r.prev_pct === 'number') { const t = el('div', 'track thin'); const f = el('div', 'fill was grow'); f.style.width = `${Math.min(100, r.prev_pct)}%`; t.appendChild(f); bars.appendChild(t); }
      const t2 = el('div', 'track'); const f2 = el('div', 'fill grow'); f2.style.width = `${Math.min(100, r.pct || 0)}%`; t2.appendChild(f2); bars.appendChild(t2);
      const val = el('div', 'lval');
      val.appendChild(el('div', 'amt', r.value || '0'));
      if (r.delta) val.appendChild(el('div', `dl ${r.up === true ? 'up' : r.up === false ? 'down' : ''}`, r.delta));
      row.append(who, bars, val);
      box.appendChild(row);
    }
  } else if (s.type === 'list') {
    box.className += ' list';
    for (const t of s.items || []) { const li = el('div', 'li'); li.append(el('i'), el('span', null, t)); box.appendChild(li); }
  } else if (s.type === 'box') {
    box.className = `box ${s.kind || 'soft'} rise`;
    box.textContent = s.text || '';
  }
  out.push(box);
  return out;
}

function render(d) {
  state.data = d;
  if (!state.tab || !(d.tabs || []).some((t) => t.id === state.tab)) state.tab = d.tabs?.[0]?.id || null;
  draw();
}

function draw() {
  const d = state.data;
  root.replaceChildren();
  root.dataset.kind = d.kind || '';
  const head = header(d.title || 'WorksApp', d.sub || '', d.hero !== undefined ? `${d.hero}${d.hero_suffix || ''}` : null, d.hero_label);
  root.appendChild(head);
  if (head.hero && typeof d.hero === 'number') countUp(head.hero, d.hero, d.hero_suffix || '');
  if (d.chips?.length) {
    const c = el('div', 'chips rise');
    for (const t of d.chips.filter(Boolean)) c.appendChild(el('span', 'chip', t));
    root.appendChild(c);
  }
  if (d.tabs?.length) {
    const tl = el('div', 'tabs'); tl.setAttribute('role', 'tablist');
    for (const t of d.tabs) {
      const b = el('button', t.id === state.tab ? 'tab on' : 'tab', t.label);
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(t.id === state.tab));
      b.onclick = () => { state.tab = t.id; draw(); };
      tl.appendChild(b);
    }
    root.appendChild(tl);
  }
  if (d.tiles?.length) root.appendChild(tilesBlock(d.tiles));
  (d.sections || []).filter((s) => !s.tab || s.tab === state.tab).forEach((s, i) => root.append(...section(s, i)));
  const foot = el('div', 'foot');
  foot.appendChild(el('div', 'note', d.note || 'From WorksApp, just now · read only'));
  for (const b of d.buttons || []) foot.appendChild(askButton(app, b.label, b.message, b.primary));
  root.appendChild(foot);
  if (reduced()) root.classList.add('still');
}
