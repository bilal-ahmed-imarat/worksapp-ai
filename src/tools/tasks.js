// Diary tasks: list (read), complete (write, confirm first), create (write, confirm first).
import { z } from 'zod';
import { guarded, UserError } from './helpers.js';
import { capRows, checkWriteQuota } from '../guard/limits.js';
import { issueCode, verifyCode } from '../guard/confirm.js';
import { config } from '../config.js';
import { parseWaDate, todayPk, compactMyDay } from './format.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { cardUri } from '../ui/registry.js';

const today = () => todayPk();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

async function loadTasks(ctx) {
  const data = await ctx.worksapp.get('/diary/tasks');
  // WorksApp returns ALL diary tasks with dates like "18 August 2026"; normalise to YYYY-MM-DD.
  return (Array.isArray(data) ? data : []).map((t) => ({
    uuid: t.uuid, date: parseWaDate(t.date).date || t.date, description: String(t.description || '').trim(),
  }));
}

export function registerTaskTools(server, ctx) {
  server.registerTool(
    'list_my_tasks',
    {
      title: 'My tasks',
      description: `List the employee's diary tasks for one day (default today) or a short date range, optionally filtered by text. Max ${config.maxRows} results.`,
      inputSchema: {
        date: dateSchema.optional().describe('Day to show, YYYY-MM-DD. Defaults to today (Pakistan time).'),
        to_date: dateSchema.optional().describe('Optional end of range, YYYY-MM-DD, at most 31 days after date'),
        text: z.string().trim().max(60).optional().describe('Only tasks whose description contains this text'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'list_my_tasks', 'read', async ({ date, to_date, text }) => {
      const from = date || today();
      const to = to_date || from;
      if (to < from) throw new UserError('to_date must be on or after date.');
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 31) throw new UserError('Please ask for at most 31 days at a time.');
      const all = await loadTasks(ctx);
      const filtered = all
        .filter((t) => t.date >= from && t.date <= to
          && (!text || t.description.toLowerCase().includes(text.toLowerCase())))
        .sort((a, b) => a.date.localeCompare(b.date));
      const { rows, truncated, total } = capRows(filtered);
      const summary = total
        ? `${total} task(s) ${from === to ? `on ${from}` : `from ${from} to ${to}`}${truncated ? `, showing the first ${rows.length}` : ''}.`
        : `No tasks ${from === to ? `on ${from}` : `from ${from} to ${to}`}.`;
      return {
        result: { summary, from, to, total_matching: total, truncated, tasks: rows },
        recordIds: rows.map((t) => t.uuid),
        rows: rows.length,
      };
    }),
  );

  server.registerTool(
    'complete_task',
    {
      title: 'Complete a task',
      description:
        'Mark ONE of the employee\'s diary tasks as done. Two steps: call without confirmation_code to get a preview ' +
        'and a code, show the preview to the user and ask them to confirm, then call again with the same task_uuid and the code.',
      inputSchema: {
        task_uuid: z.string().uuid().describe('The task uuid from list_my_tasks'),
        confirmation_code: z.string().max(40).optional().describe('Code from the preview step, only after the user confirmed'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    guarded(ctx, 'complete_task', 'write', async (args) => {
      const { task_uuid, confirmation_code } = args;
      const task = (await loadTasks(ctx)).find((t) => t.uuid === task_uuid);
      if (!task) throw new UserError('That task is not in your WorksApp diary.');

      if (!confirmation_code) {
        return {
          result: {
            status: 'needs_confirmation',
            preview: { action: 'Mark task as done', task },
            confirmation_code: issueCode(ctx.userKey, 'complete_task', args),
            note: 'Ask the user to confirm. The code expires in 5 minutes.',
          },
          recordIds: [task_uuid],
        };
      }
      const check = verifyCode(ctx.userKey, 'complete_task', args, confirmation_code);
      if (check !== 'ok') throw new UserError(`Confirmation code is ${check}. Call again without a code to get a new preview.`);
      const commit = checkWriteQuota(ctx.userKey);
      await ctx.worksapp.post(`/diary/tasks/${task_uuid}/complete`);
      commit();
      return { result: { status: 'done', task }, recordIds: [task_uuid], rows: 1 };
    }),
  );

  if (!config.enableCreateTask) return;

  const uri = cardUri('follow-up');
  const register = (name, cfg, cb) => (uri
    ? registerAppTool(server, name, { ...cfg, _meta: { ui: { resourceUri: uri } } }, cb)
    : server.registerTool(name, cfg, cb));

  register(
    'create_task',
    {
      title: 'New follow-up',
      description:
        'Schedule ONE follow-up (a meeting or a call) in the employee\'s WorksApp diary, for ONE of their own leads or clients. ' +
        'Two steps: call without confirmation_code to get a preview and a code, show the preview to the user and ask them to ' +
        'confirm, then call again with exactly the same values and the code. Times are Pakistan time. ' +
        'Use find_lead first if you only have a name.',
      inputSchema: {
        lead_id: z.number().int().positive().describe('Lead ID (from My Day, find_lead or the lists)'),
        type: z.enum(['meeting', 'call']).describe('Meeting or call'),
        date: dateSchema.describe('Day, YYYY-MM-DD (Pakistan time)'),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)').describe('Start time, HH:MM 24h, Pakistan time'),
        duration_minutes: z.number().int().min(15).max(240).default(30).describe('How long, in minutes (default 30)'),
        note: z.string().trim().min(3).max(500).describe('What the follow-up is about (saved as the task description)'),
        confirmation_code: z.string().max(40).optional().describe('Code from the preview step, only after the user confirmed'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    guarded(ctx, 'create_task', 'write', async (args) => {
      const { confirmation_code, ...values } = args;
      const when = slot(values.date, values.time, values.duration_minutes);
      const lead = await findOwnLead(ctx, values.lead_id);
      const preview = {
        action: values.type === 'call' ? 'Schedule a call' : 'Schedule a meeting',
        lead_id: lead.lead_id, name: lead.name, step: lead.step,
        type: values.type, date: values.date, time: values.time, duration_minutes: values.duration_minutes, note: values.note,
      };
      if (!confirmation_code) {
        return {
          result: {
            status: 'needs_confirmation', preview,
            confirmation_code: issueCode(ctx.userKey, 'create_task', args),
            note: 'Show this to the user and ask them to confirm. The code expires in 5 minutes.',
          },
          structured: { card: 'follow-up', status: 'preview', ...preview, end_time: when.endLabel },
          recordIds: [lead.lead_id],
        };
      }
      const check = verifyCode(ctx.userKey, 'create_task', args, confirmation_code);
      if (check !== 'ok') throw new UserError(`Confirmation code is ${check}. Call again without a code to get a new preview.`);
      const commit = checkWriteQuota(ctx.userKey);
      const saved = await ctx.worksapp.post('/tasks/store', buildTaskPayload(values, when));
      if (saved && saved.success === false) throw new UserError(`WorksApp did not save it: ${saved.message || 'unknown reason'}`);
      commit();
      return {
        result: { status: 'created', task: preview, worksapp_task_id: saved?.id, message: 'Saved to WorksApp. It now shows on My Day for that lead.' },
        structured: { card: 'follow-up', status: 'saved', ...preview, end_time: when.endLabel, task_id: saved?.id },
        recordIds: [lead.lead_id, saved?.id].filter(Boolean),
        rows: 1,
      };
    }),
  );
}

// Pakistan time (UTC+5, no daylight saving) -> the UTC instants WorksApp's own diary form sends.
export function slot(date, time, minutes, now = new Date()) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) throw new UserError('That date is not valid.');
  const start = new Date(Date.UTC(y, m - 1, d, hh - 5, mm));
  const end = new Date(start.getTime() + minutes * 60_000);
  if (start.getTime() < now.getTime() - 5 * 60_000) throw new UserError('That time is in the past. Pick a time from now on.');
  if (start.getTime() > now.getTime() + 90 * 86_400_000) throw new UserError('Please schedule at most 90 days ahead.');
  const endPk = new Date(end.getTime() + 5 * 3600_000);
  if (endPk.toISOString().slice(0, 10) !== date) throw new UserError('The follow-up must end on the same day.');
  return { start, end, endLabel: endPk.toISOString().slice(11, 16) };
}

// The lead must be in the employee's own WorksApp list (WorksApp itself decides what that list holds).
async function findOwnLead(ctx, leadId) {
  const rows = await ctx.worksapp.get('/myday/more', { search: String(leadId), filter: 'all', type: 'p1', offset: 0, limit: 5, status: '' });
  const hit = (Array.isArray(rows) ? rows : []).find((r) => Number(r.lead_id) === leadId);
  if (!hit) throw new UserError(`Lead ${leadId} is not in your WorksApp list, so I can't add a follow-up for it.`);
  const c = compactMyDay(hit);
  return { lead_id: leadId, name: c.name, step: c.step };
}

// Same body the WorksApp diary form sends (checked on UAT 2026-12-11: POST /tasks/store ->
// {"success":true,"message":"Task Added!","id":...}; the lead's My Day then shows the new time).
export function buildTaskPayload({ lead_id, type, date, note }, when) {
  return {
    type,
    desc: note,
    start_date: date,
    end_date: date,
    start_time: when.start.toISOString(),
    end_time: when.end.toISOString(),
    lead_id,
    done: false,
    ...(type === 'call' ? { source: 'diary' } : {}),
  };
}
