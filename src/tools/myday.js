// My Day and lead lookup. Both use GET /myday/more, the same call the
// WorksApp web app makes when you scroll or search the My Day list.
import { z } from 'zod';
import { guarded } from './helpers.js';
import { capRows, } from '../guard/limits.js';
import { config } from '../config.js';
import { compactMyDay, groupByStep, countBy, todayPk } from './format.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { cardUri } from '../ui/registry.js';

export function registerMyDayTools(server, ctx) {
  const uri = cardUri('my-day');
  const register = (name, cfg, cb) => (uri
    ? registerAppTool(server, name, { ...cfg, _meta: { ui: { resourceUri: uri } } }, cb)
    : server.registerTool(name, cfg, cb));

  register(
    'get_my_day',
    {
      title: 'My Day',
      description:
        "Show the signed-in employee's My Day (leads and clients to work on) from WorksApp, grouped by deal step " +
        '(P1, KYC, Booking form, ...) and sorted by time. Starts with a one-line summary. ' +
        `Default 10 items, at most ${config.maxRows} per call; use offset for the next page. ` +
        'Items marked test_data look like dummy entries; mention them only if the user asks.',
      inputSchema: {
        filter: z.enum(['today', 'overdue', 'done', 'all']).default('today').describe('Which list to show'),
        limit: z.number().int().min(1).max(config.maxRows).default(10).describe('How many items to return'),
        offset: z.number().int().min(0).max(config.maxRows * 4).default(0).describe('Skip this many items (paging)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'get_my_day', 'read', async ({ filter, limit, offset }) => {
      // Ask for one extra row so we know if there is a next page.
      const data = await ctx.worksapp.get('/myday/more', {
        filter, type: 'p1', offset, limit: limit + 1, search: '', status: '',
      });
      const { rows } = capRows(data);
      const more = rows.length > limit;
      const items = rows.slice(0, limit).map((r) => compactMyDay(r));
      const real = items.filter((i) => !i.test_data);
      const byStep = countBy(real, 'step');
      const noTime = real.filter((i) => !i.time).length;
      const summary =
        `${real.length} item(s) ${filter === 'all' ? 'in total on this page' : filter}` +
        (real.length ? `: ${Object.entries(byStep).map(([k, v]) => `${v} ${k}`).join(', ')}` : '') +
        (noTime ? `. ${noTime} have no time set` : '') +
        (items.length - real.length ? `. ${items.length - real.length} look like test entries` : '') +
        (more ? `. More available: call again with offset ${offset + limit}.` : '.');
      const structured = {
        card: 'my-day', filter, date: todayPk(), offset, limit,
        total: real.length, counts: byStep, no_time: noTime, test_count: items.length - real.length,
        items, next_offset: more ? offset + limit : null,
      };
      return {
        result: { summary, filter, groups: groupByStep(items), ...(more ? { next_offset: offset + limit } : {}) },
        structured,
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
        .map((r) => compactMyDay(r));
      return {
        result: { query, count: list.length, matches: list },
        recordIds: list.map((i) => i.lead_id),
        rows: list.length,
      };
    }),
  );
}
