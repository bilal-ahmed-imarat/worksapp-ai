// Shared building blocks for every WorksApp card (approved design, 2026-12-11).
// Text from WorksApp is only ever set with textContent (never innerHTML).
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { LOGO_DATA_URI } from '../../oauth/logo.js';

export const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const STEP = {
  P1: ['var(--st-p1-bg)', 'var(--st-p1)'], KYC: ['var(--st-kyc-bg)', 'var(--st-kyc)'], 'Booking form': ['var(--st-bf-bg)', 'var(--st-bf)'],
  'Receiving report': ['var(--st-rr-bg)', 'var(--st-rr)'], P3: ['var(--wa-green)', '#fff'],
};

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}

export function pill(text, kind) {
  const p = el('span', `pill ${kind || ''}`, text);
  const c = STEP[text];
  if (c && !kind) { p.style.background = c[0]; p.style.color = c[1]; }
  return p;
}

// Gradient header: logo, title, subtitle, big number on the right.
export function header(title, sub, hero, heroLabel) {
  const h = el('div', 'head');
  const left = el('div', 'head-l');
  const logo = el('img', 'logo'); logo.src = LOGO_DATA_URI; logo.alt = '';
  const t = el('div'); t.append(el('div', 'title', title), el('div', 'sub', sub));
  left.append(logo, t);
  h.appendChild(left);
  if (hero !== undefined && hero !== null) {
    const r = el('div', 'head-r');
    const big = el('div', 'hero', hero);
    r.append(big, el('div', 'hero-l', heroLabel || ''));
    h.appendChild(r);
    h.hero = big;
  }
  return h;
}

// Numbers count up once (1.2 s, cubic ease-out). Text like "99+" is shown as is.
export function countUp(node, to, suffix = '') {
  if (typeof to !== 'number' || reduced() || to < 2) { node.textContent = `${to}${suffix}`; return; }
  const start = performance.now();
  const tick = (t) => {
    const p = Math.min(1, (t - start) / 1200);
    node.textContent = `${Math.round(to * (1 - Math.pow(1 - p, 3)))}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Progress ring (SVG built with DOM calls, so nothing is parsed from strings).
export function ring(done, total, size = 104) {
  const NS = 'http://www.w3.org/2000/svg';
  const r = size / 2 - 8; const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, done / total) : 0;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${done} of ${total} done`);
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); svg.appendChild(n); return n; };
  mk('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--track)', 'stroke-width': 10 });
  const arc = mk('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--wa-action)', 'stroke-width': 10, 'stroke-linecap': 'round',
    'stroke-dasharray': c.toFixed(1), 'stroke-dashoffset': (c * (1 - frac)).toFixed(1), transform: `rotate(-90 ${size / 2} ${size / 2})` });
  arc.style.setProperty('--c', c.toFixed(1)); arc.style.setProperty('--o', (c * (1 - frac)).toFixed(1));
  arc.classList.add('ring-arc');
  const t1 = mk('text', { x: size / 2, y: size / 2 + 2, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 800, fill: 'var(--fg)' });
  t1.textContent = `${done}/${total}`;
  const t2 = mk('text', { x: size / 2, y: size / 2 + 20, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--fg2)' });
  t2.textContent = 'done';
  return svg;
}

export function tile(value, label, kind, pulse) {
  const t = el('div', `tile ${kind || ''}${pulse ? ' pulse' : ''}`);
  const n = el('div', 'tile-n', value);
  t.append(n, el('div', 'tile-l', label));
  t.num = n;
  return t;
}

// One celebration per card, only after a real save.
export function burst(host) {
  if (reduced()) return;
  const box = el('div', 'burst');
  const colors = ['#3FD0AE', '#FFB547', '#FF6B5B', '#6C7BFF', '#13805F', '#FFD84D'];
  for (let i = 0; i < 10; i++) {
    const b = el('b');
    const a = (i / 10) * Math.PI * 2;
    b.style.background = colors[i % colors.length];
    b.style.setProperty('--x', `${Math.cos(a) * 70}px`);
    b.style.setProperty('--y', `${Math.sin(a) * 50}px`);
    box.appendChild(b);
  }
  host.appendChild(box);
  setTimeout(() => box.remove(), 1200);
}

export const t12 = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const dayLabel = (iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, opts);

// Connects to Claude, follows its light/dark theme, and hands each tool result to render().
export function startCard(name, cardId, render) {
  const app = new App({ name, version: '1.1.0' });
  const applyHost = (ctx) => {
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };
  app.ontoolresult = (r) => { if (r?.structuredContent?.card === cardId) render(r.structuredContent); };
  app.onhostcontextchanged = applyHost;
  app.connect().then(() => applyHost(app.getHostContext())).catch(() => {});
  return app;
}

// A button that sends a short message to the chat as the user (Claude then answers it).
// Buttons never change WorksApp data by themselves.
export function askButton(app, label, message, primary = false) {
  const b = el('button', primary ? 'primary' : null, label);
  b.type = 'button';
  b.onclick = async () => {
    b.disabled = true;
    try { await app.sendMessage({ role: 'user', content: [{ type: 'text', text: message }] }); } catch { b.disabled = false; }
  };
  return b;
}
