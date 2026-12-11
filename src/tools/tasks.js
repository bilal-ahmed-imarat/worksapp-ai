// Diary tasks: list (read), complete (write, confirm first), create (write, confirm first).
import { z } from 'zod';
import { guarded, UserError } from './helpers.js';
import { capRows, checkWriteQuota } from '../guard/limits.js';
import { issueCode, verifyCode } from '../guard/confirm.js';
import { config } from '../config.js';
import { parseWaDate, todayPk } from './format.js';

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

  server.registerTool(
    'create_task',
    {
      title: 'Create a task',
      description:
        'Create ONE diary task for the employee. Two steps: call without confirmation_code to get a preview and a code, ' +
        'show it to the user and ask them to confirm, then call again with the same values and the code.',
      inputSchema: {
        description: z.string().trim().min(3).max(500).describe('What needs to be done'),
        date: dateSchema.describe('Due date, YYYY-MM-DD'),
        time: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM (24h)').optional().describe('Due time, HH:MM'),
        lead_id: z.number().int().positive().optional().describe('Lead ID this task is about, if any'),
        confirmation_code: z.string().max(40).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    guarded(ctx, 'create_task', 'write', async (args) => {
      const { confirmation_code, ...values } = args;
      if (!confirmation_code) {
        return {
          result: {
            status: 'needs_confirmation',
            preview: { action: 'Create task', ...values },
            confirmation_code: issueCode(ctx.userKey, 'create_task', args),
            note: 'Ask the user to confirm. The code expires in 5 minutes.',
          },
        };
      }
      const check = verifyCode(ctx.userKey, 'create_task', args, confirmation_code);
      if (check !== 'ok') throw new UserError(`Confirmation code is ${check}. Call again without a code to get a new preview.`);
      const commit = checkWriteQuota(ctx.userKey);
      const saved = await ctx.worksapp.post('/tasks/store', buildTaskPayload(values));
      commit();
      return { result: { status: 'created', task: values, worksapp_reply: summarize(saved) }, rows: 1 };
    }),
  );
}

// ⚠ TO CONFIRM ON UAT before setting ENABLE_CREATE_TASK=true:
// create one task in the WorksApp web app with browser DevTools open (Network tab),
// copy the JSON body of the POST /tasks/store request, and adjust the field names here.
function buildTaskPayload({ description, date, time, lead_id }) {
  return {
    description,
    date,
    time: time || '09:00',
    ...(lead_id ? { lead_id } : {}),
  };
}

function summarize(reply) {
  if (!reply || typeof reply !== 'object') return 'saved';
  return { message: reply.message, uuid: reply.uuid || reply.data?.uuid };
}
