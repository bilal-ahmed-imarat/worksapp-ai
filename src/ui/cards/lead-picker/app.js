// "Which one?" picker: shown when a name matches several of the employee's own leads.
// Choose sends "Use lead <id> (<name>)" to the chat; Claude then continues (for example with a preview).
import { el, header, pill, startCard, askButton } from '../../shared/kit.js';

const root = document.getElementById('root');
const app = startCard('WorksApp Choose a lead', 'lead-picker', render);
const SHOW = 5;

function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

function render(d) {
  root.replaceChildren();
  const list = d.matches || [];
  const many = list.length > 1;
  const head = header(many ? `Which ${d.query}?` : list.length ? 'Lead found' : 'No match', d.purpose || 'Find a lead', String(list.length), list.length === 1 ? 'match' : 'matches');
  root.appendChild(head);
  if (!list.length) {
    const e = el('div', 'empty rise');
    e.append(el('b', null, `No lead called "${d.query}" in your leads.`), el('span', null, 'Check the spelling, or type the lead ID.'));
    root.appendChild(e);
    return;
  }
  if (d.purpose) root.appendChild(el('div', 'box soft rise', `Ready: ${d.purpose}. Just pick the person.`));
  root.appendChild(el('div', 'label', many ? `${list.length} of your leads match "${d.query}"` : 'Your lead'));
  const box = el('div', 'rows');
  const draw = (items) => {
    box.replaceChildren();
    items.forEach((m, i) => {
      const r = el('div', `row rise${m.test_data ? ' test' : ''}`); r.style.animationDelay = `${0.2 + i * 0.05}s`;
      const av = el('div', 'av pop', initials(m.name)); av.setAttribute('aria-hidden', 'true');
      const mid = el('div', 'mid');
      mid.append(el('div', 'nm', m.name || `Lead ${m.lead_id}`), el('div', 'mt', [`Lead ${m.lead_id}`, m.action, m.test_data ? 'test entry' : null].filter(Boolean).join(' · ')));
      r.append(av, mid);
      r.appendChild(m.step ? pill(m.step) : pill('No stage'));
      const b = askButton(app, 'Choose', `Use lead ${m.lead_id} (${m.name || 'no name'}).`);
      b.setAttribute('aria-label', `Choose ${m.name || m.lead_id}`);
      r.appendChild(b);
      box.appendChild(r);
    });
  };
  draw(list.slice(0, SHOW));
  root.appendChild(box);
  const foot = el('div', 'foot');
  if (list.length > SHOW) {
    const more = el('button', null, `Show ${list.length - SHOW} more`); more.type = 'button';
    more.onclick = () => { draw(list); more.remove(); };
    foot.appendChild(more);
  }
  foot.appendChild(el('div', 'note', 'Or type the lead ID.'));
  root.appendChild(foot);
}
