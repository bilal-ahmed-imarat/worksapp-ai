// Upcoming meetings and calls card: an agenda grouped by day, soonest first.
import { el, header, countUp, tile, pill, t12, dayLabel, startCard, askButton } from '../../shared/kit.js';

const root = document.getElementById('root');
const app = startCard('WorksApp Schedule', 'schedule', render);

function dayTitle(iso, today) {
  const t = new Date(`${today}T00:00:00Z`); const d = new Date(`${iso}T00:00:00Z`);
  const diff = Math.round((d - t) / 86_400_000);
  const base = dayLabel(iso, { weekday: 'long', day: 'numeric', month: 'short' });
  return diff === 0 ? `Today · ${base}` : diff === 1 ? `Tomorrow · ${base}` : base;
}

function render(d) {
  root.replaceChildren();
  const real = (d.items || []).filter((i) => !i.test_data);
  const tests = (d.items || []).length - real.length;
  const range = d.from === d.to ? dayLabel(d.from, { weekday: 'short', day: 'numeric', month: 'short' })
    : `${dayLabel(d.from, { day: 'numeric', month: 'short' })} to ${dayLabel(d.to, { day: 'numeric', month: 'short' })}`;
  const title = d.type === 'meeting' ? 'Upcoming meetings' : d.type === 'call' ? 'Upcoming calls' : 'Meetings and calls';
  const head = header(title, range, String(d.total), d.total === 1 ? 'scheduled' : 'scheduled');
  root.appendChild(head);
  countUp(head.hero, d.total);

  if (!real.length) {
    const e = el('div', 'empty rise');
    e.append(el('b', null, 'Nothing scheduled.'), el('span', null, `No ${d.type === 'all' ? 'meetings or calls' : `${d.type}s`} ${d.from === d.to ? 'that day' : 'in these dates'}.`));
    root.appendChild(e);
  } else {
    const top = el('div', 'stiles rise');
    const tiles = el('div', 'tiles');
    const t1 = tile(d.meetings, 'meetings', 'ok'); const t2 = tile(d.calls, 'calls', 'info');
    const firstDay = real[0].date;
    const t3 = tile(real.filter((i) => i.date === firstDay).length, firstDay === d.today ? 'today' : 'on the first day');
    tiles.append(t1, t2, t3); top.appendChild(tiles); root.appendChild(top);
    countUp(t1.num, d.meetings); countUp(t2.num, d.calls);

    let n = 0; let lastDay = null; let box = null;
    for (const it of real) {
      if (it.date !== lastDay) {
        lastDay = it.date;
        root.appendChild(el('div', 'label', dayTitle(it.date, d.today)));
        box = el('div', 'rows'); root.appendChild(box);
      }
      const r = el('div', 'row rise'); r.style.animationDelay = `${0.25 + 0.04 * n++}s`;
      r.appendChild(el('div', `tm${it.time ? '' : ' none'}`, it.time ? t12(it.time) : 'No time'));
      const mid = el('div', 'mid');
      mid.appendChild(el('div', 'nm', it.name || `Lead ${it.lead_id}`));
      mid.appendChild(el('div', 'mt', [it.lead_id ? `#${it.lead_id}` : null, it.end_time && it.time ? `until ${t12(it.end_time)}` : null, it.note].filter(Boolean).join(' · ')));
      r.appendChild(mid);
      r.appendChild(pill(it.type === 'call' ? 'Call' : 'Meeting', it.type === 'call' ? 'info' : 'ok'));
      if (it.done) r.appendChild(pill('Done', 'ok'));
      box.appendChild(r);
    }
  }
  const foot = el('div', 'foot');
  foot.appendChild(el('div', 'note', tests ? `${tests} test entr${tests > 1 ? 'ies' : 'y'} left out · from WorksApp, just now` : 'From WorksApp, just now'));
  if (real.length) foot.appendChild(askButton(app, 'Prep my next meeting', `Prep me for my next meeting${real.find((i) => i.type === 'meeting')?.name ? ` with ${real.find((i) => i.type === 'meeting').name}` : ''}.`, true));
  foot.appendChild(askButton(app, 'Add a follow-up', 'I want to add a follow-up.'));
  root.appendChild(foot);
}
