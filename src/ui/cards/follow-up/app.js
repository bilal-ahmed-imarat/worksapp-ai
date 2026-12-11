// New follow-up card: shows the preview (waiting for the user's yes in chat) and then the saved task.
// It has no buttons on purpose: the user confirms in chat, so every save is an explicit yes.
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';

const root = document.getElementById('root');
const app = new App({ name: 'WorksApp Follow-up', version: '1.0.0' });
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const STEP_COLORS = { P1: 'var(--wa-p1)', KYC: 'var(--wa-kyc)', 'Booking form': 'var(--wa-bf)', 'Receiving report': 'var(--wa-rr)', P3: 'var(--wa-p3)' };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}
const t12 = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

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

function render(d) {
  const saved = d.status === 'saved';
  root.replaceChildren();
  const head = el('div', 'head');
  head.appendChild(el('div', 'kicker', saved ? 'Follow-up saved' : 'New follow-up'));
  head.appendChild(el('div', 'fu-title', `${d.type === 'call' ? '📞 Call' : '🤝 Meeting'} with ${d.name || `lead ${d.lead_id}`}`));
  head.appendChild(el('div', 'fu-sub', `${day(d.date)} · ${t12(d.time)}–${t12(d.end_time)}`));
  root.appendChild(head);

  const grid = el('dl', 'grid rise');
  const row = (k, v, cls) => { grid.append(el('dt', null, k)); const dd = el('dd', cls); if (v instanceof Node) dd.appendChild(v); else dd.textContent = v; grid.append(dd); };
  row('Lead', `${d.name || ''} #${d.lead_id}`);
  if (d.step) {
    const s = el('span', 'pill', d.step);
    s.style.background = `color-mix(in srgb, ${STEP_COLORS[d.step] || 'var(--wa-other)'} 18%, transparent)`;
    s.style.color = STEP_COLORS[d.step] || 'var(--fg2)';
    row('Step', s);
  }
  row('When', `${t12(d.time)} for ${d.duration_minutes} min`);
  row('Note', d.note, 'note');
  root.appendChild(grid);

  const status = el('div', 'status');
  const badge = el('span', `badge ${saved ? 'ok' : 'wait'}`);
  if (saved) badge.append(el('span', 'check', '✓'), 'Saved to WorksApp');
  else badge.append(el('span', 'dot'), 'Reply "yes" in chat to save');
  status.appendChild(badge);
  root.appendChild(status);
  if (saved) setTimeout(() => confetti(head), 120);
}

function applyHost(ctx) {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}
app.ontoolresult = (r) => { if (r?.structuredContent?.card === 'follow-up') render(r.structuredContent); };
app.onhostcontextchanged = applyHost;
app.connect().then(() => applyHost(app.getHostContext())).catch(() => {});
