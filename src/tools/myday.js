// My Day and lead lookup. Both use GET /myday/more, the same call the
// WorksApp web app makes when you scroll or search the My Day list.
import { z } from 'zod';
import { guarded } from './helpers.js';
import { capRows, } from '../guard/limits.js';
import { pick } from '../guard/mask.js';
import { config } from '../config.js';

const FIELDS = ['lead_id', 'name', 'start_time', 'status', 'current_status', 'step', 'type', 'task_count'];

export function registerMyDayTools(server, ctx) {
  server.registerTool(
    'get_my_day',
    {
      title: 'My Day',
      description:
        "List the signed-in employee's My Day items (leads and clients to work on) from WorksApp. " +
        `Returns at most ${config.maxRows} items per call. Use offset to see the next page (max 4 more pages).`,
      inputSchema: {
        filter: z.enum(['today', 'overdue', 'done', 'all']).default('today').describe('Which list to show'),
        offset: z.number().int().min(0).max(config.maxRows * 4).default(0).describe('Skip this many items (paging)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'get_my_day', 'read', async ({ filter, offset }) => {
      const data = await ctx.worksapp.get('/myday/more', {
        filter, type: 'p1', offset, limit: config.maxRows, search: '', status: '',
      });
      const { rows, truncated } = capRows(data);
      const items = rows.map((r) => pick(r, FIELDS));
      return {
        result: { filter, offset, count: items.length, more_available: truncated || items.length === config.maxRows, items },
        recordIds: items.map((i) => i.lead_id),
        rows: items.length,
      };
    }),
  );

  server.registerTool(
    'find_lead',
    {
      title: 'Find a lead',
      description:
        'Find a lead or client in the employee\'s own WorksApp list by name or Lead ID. Returns at most 10 matches. ' +
        'Only searches records this employee can already see in WorksApp.',
      inputSchema: {
        query: z.string().trim().min(2).max(60).describe('Part of the name, or the numeric Lead ID'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'find_lead', 'read', async ({ query }) => {
      const data = await ctx.worksapp.get('/myday/more', {
        search: query, filter: 'all', type: 'p1', offset: 0, limit: 10, status: '',
      });
      const q = query.toLowerCase();
      const list = (Array.isArray(data) ? data : [])
        // Double-check on our side in case WorksApp ignores the search term.
        .filter((r) => String(r.lead_id) === query || String(r.name || '').toLowerCase().includes(q))
        .slice(0, 10)
        .map((r) => pick(r, FIELDS));
      return {
        result: { query, count: list.length, matches: list },
        recordIds: list.map((i) => i.lead_id),
        rows: list.length,
      };
    }),
  );
}
