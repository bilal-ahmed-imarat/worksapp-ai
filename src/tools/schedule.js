// Upcoming meetings and calls by date: the employee's own "My Tasks" list in WorksApp
// (GET /my-tasks?date_type=start&start_date=..&end_date=..). This is where follow-ups made with
// create_task land. (GET /diary/tasks is a different thing: personal to-do notes.)
import { z } from 'zod';
import { guarded, UserError } from './helpers.js';
import { config } from '../config.js';
import { compactTask, todayPk, addDays } from './format.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { cardUri } from '../ui/registry.js';

const PER_PAGE = 100;
const MAX_PAGES = 4; // at most 400 rows read per question (one month of a busy advisor)
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

// Reads the employee's meetings/calls whose START is between from and to (inclusive), all pages.
export async function loadSchedule(ctx, from, to) {
  const out = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await ctx.worksapp.get('/my-tasks', { page, per_page: PER_PAGE, start_date: from, end_date: to, date_type: 'start' });
    const block = data?.tasks;
    const rows = Array.isArray(block?.data) ? block.data : [];
    for (const r of rows) {
      // WorksApp already limits this list to the signed-in employee; check again when we know their id.
      if (ctx.access?.userId && r.user_id !== undefined && Number(r.user_id) !== ctx.access.userId) continue;
      out.push(compactTask(r));
    }
    if (!block?.next_page_url || rows.length < PER_PAGE) break;
  }
  return out
    .filter((t) => t.date && t.date >= from && t.date <= to)
    .sort((a, b) => (a.date + (a.time || '99:99')).localeCompare(b.date + (b.time || '99:99')));
}

export function registerScheduleTools(server, ctx) {
  const uri = cardUri('schedule');
  const register = (name, cfg, cb) => (uri
    ? registerAppTool(server, name, { ...cfg, _meta: { ui: { resourceUri: uri } } }, cb)
    : server.registerTool(name, cfg, cb));

  register(
    'list_my_schedule',
    {
      title: 'My upcoming meetings and calls',
      description:
        "List the employee's own scheduled meetings and calls with leads/clients by date (Pakistan time), soonest first. " +
        'Use this for "upcoming meetings", "my calls tomorrow", "what is on Saturday", "next week", and to check a follow-up ' +
        'that was just created. Default: today and the next 7 days, open (not done) items only. At most 31 days per call.',
      inputSchema: {
        from: dateSchema.optional().describe('First day, YYYY-MM-DD. Default today (Pakistan time).'),
        to: dateSchema.optional().describe('Last day, YYYY-MM-DD. Default 7 days after from. At most 31 days after from.'),
        type: z.enum(['all', 'meeting', 'call']).default('all').describe('Only meetings, only calls, or both'),
        include_done: z.boolean().default(false).describe('Also show ones already marked done'),
        lead_id: z.number().int().positive().optional().describe('Only this lead'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'list_my_schedule', 'read', async ({ from, to, type, include_done, lead_id }) => {
      const today = todayPk();
      const start = from || today;
      const end = to || addDays(start, 7);
      if (end < start) throw new UserError('The last day must be on or after the first day.');
      if ((Date.parse(end) - Date.parse(start)) / 86_400_000 > 31) throw new UserError('Please ask for at most 31 days at a time.');
      const all = await loadSchedule(ctx, start, end);
      const list = all.filter((t) => (include_done || !t.done)
        && (type === 'all' || t.type === type)
        && (!lead_id || t.lead_id === lead_id));
      const real = list.filter((t) => !t.test_data);
      const shown = list.slice(0, config.maxRows * 2); // 40 rows max in one answer
      const meetings = real.filter((t) => t.type === 'meeting').length;
      const calls = real.filter((t) => t.type === 'call').length;
      const range = start === end ? `on ${start}` : `from ${start} to ${end}`;
      const summary = real.length
        ? `${real.length} ${include_done ? '' : 'open '}item(s) ${range}: ${meetings} meeting(s), ${calls} call(s). Next: ${describe(real[0])}.`
        : `No ${type === 'all' ? 'meetings or calls' : `${type}s`} ${range}.`;
      return {
        result: {
          summary,
          from: start, to: end,
          items: shown.map(({ uuid, ...t }) => t), // uuid only in the card (for "mark done"), not needed in text
          ...(list.length > shown.length ? { more: list.length - shown.length } : {}),
          ...(list.length - real.length ? { test_entries: list.length - real.length } : {}),
        },
        structured: { card: 'schedule', from: start, to: end, today, type, include_done, total: real.length, meetings, calls, items: shown },
        recordIds: shown.map((t) => t.task_id),
        rows: shown.length,
      };
    }),
  );
}

function describe(t) {
  return `${t.type || 'task'} with ${t.name || `lead ${t.lead_id}`} on ${t.date}${t.time ? ` at ${t.time}` : ''}`;
}
