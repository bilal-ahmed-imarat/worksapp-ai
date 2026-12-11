// Follow-up card (approved design): preview -> the user says yes -> saved, with one small celebration.
// The buttons only send a message in the chat; the save itself always needs the user's yes.
import { el, header, pill, t12, dayLabel, startCard, askButton, burst } from '../../shared/kit.js';

const root = document.getElementById('root');
const app = startCard('WorksApp Follow-up', 'follow-up', render);

function field(k, v) {
  const r = el('div', 'fld rise');
  r.appendChild(el('div', 'k', k));
  const val = el('div', 'v');
  if (v instanceof Node) val.appendChild(v); else val.textContent = v;
  r.appendChild(val);
  return r;
}

function render(d) {
  const saved = d.status === 'saved';
  root.replaceChildren();
  const kind = d.type === 'call' ? 'Call' : 'Meeting';
  root.appendChild(header(saved ? `${kind} saved` : `New ${kind.toLowerCase()}`, 'Diary', '1', saved ? 'task added' : 'task to add'));
  const body = el('div', 'fbody');
  const top = el('div', 'ftop');
  top.appendChild(el('div', 'ftitle', `${kind} with ${d.name || `lead ${d.lead_id}`}`));
  top.appendChild(pill(saved ? 'Saved' : 'Preview, not saved yet', saved ? 'ok' : 'wait'));
  body.appendChild(top);
  body.appendChild(field('Lead', `${d.name || ''} · Lead ${d.lead_id}`));
  if (d.step) body.appendChild(field('Step', pill(d.step)));
  body.appendChild(field('When', `${dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${t12(d.time)} to ${t12(d.end_time)} (Pakistan time)`));
  body.appendChild(field('Type', `${kind} · ${d.duration_minutes} min`));
  body.appendChild(field('Note', d.note));
  root.appendChild(body);

  if (!saved) {
    if (d.changes) {
      const m = el('div', 'meter');
      const bar = el('div', 'mbar'); const fill = el('i'); fill.style.width = `${Math.min(100, (d.changes.used / d.changes.limit) * 100)}%`; bar.appendChild(fill);
      m.append(bar, el('span', null, `Changes today: ${d.changes.used} of ${d.changes.limit}. One record only.`));
      root.appendChild(m);
    }
    root.appendChild(el('div', 'box wait', 'Nothing is saved until you say yes.'));
    const foot = el('div', 'foot');
    foot.append(askButton(app, 'Yes, save it', 'Yes, save it.', true), askButton(app, 'Change something', 'I want to change something in this follow-up.'));
    root.appendChild(foot);
  } else {
    const done = el('div', 'saved rise');
    const tick = el('div', 'tick pop'); tick.setAttribute('aria-hidden', 'true');
    tick.appendChild(el('span', null, ''));
    const txt = el('div');
    txt.append(el('b', null, 'Saved in your diary.'), el('div', null, `${dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${t12(d.time)}. It shows on My Day that day.`));
    done.append(tick, txt);
    root.appendChild(done);
    setTimeout(() => burst(tick), 150);
  }
}
