// My Day and lead lookup. Both use GET /myday/more, the same call the
// WorksApp web app makes when you scroll or search the My Day list.
import { z } from 'zod';
import { guarded } from './helpers.js';
import { capRows, } from '../guard/limits.js';
import { config } from '../config.js';
import { compactMyDay, groupByStep, countBy, todayPk } from './format.js';
import { fetchMyDayPage } from '../worksapp/permissions.js';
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
      // Today, first page: ONE call to the My Day page gives the true counts (to do / done / overdue)
      // and the first ~20 rows. Other lists and pages use the small JSON endpoint.
      let data; let pageCounts = null;
      if (filter === 'today' && offset === 0) {
        const page = await fetchMyDayPage(ctx.worksapp);
        pageCounts = page.counts;
        data = page.rows; // the page carries the first ~20 rows; one more than limit tells us there is a next page
      } else {
        // Ask for one extra row so we know if there is a next page.
        data = await ctx.worksapp.get('/myday/more', { filter, type: 'p1', offset, limit: limit + 1, search: '', status: '' });
      }
      const { rows } = capRows(data);
      const more = rows.length > limit;
      const items = rows.slice(0, limit).map((r) => compactMyDay(r));
      const real = items.filter((i) => !i.test_data);
      const byStep = countBy(real, 'step');
      const noTime = real.filter((i) => !i.time).length;
      const head = pageCounts && Number.isFinite(pageCounts.today)
        ? `Today: ${pageCounts.today} to work on, ${pageCounts.done ?? 0} done, ${pageCounts.overdue ?? 0} overdue. `
        : '';
      const summary = head +
        `${real.length} item(s) ${filter === 'all' ? 'in total on this page' : `${filter} on this page`}` +
        (real.length ? `: ${Object.entries(byStep).map(([k, v]) => `${v} ${k}`).join(', ')}` : '') +
        (noTime ? `. ${noTime} have no time set` : '') +
        (items.length - real.length ? `. ${items.length - real.length} look like test entries` : '') +
        (more ? `. More available: call again with offset ${offset + limit}.` : '.');
      const structured = {
        card: 'my-day', filter, date: todayPk(), offset, limit, day_counts: pageCounts,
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

  const pickerUri = cardUri('lead-picker');
  const registerPicker = (name, cfg, cb) => (pickerUri
    ? registerAppTool(server, name, { ...cfg, _meta: { ui: { resourceUri: pickerUri } } }, cb)
    : server.registerTool(name, cfg, cb));

  registerPicker(
    'find_lead',
    {
      title: 'Find a lead',
      description:
        'Find a lead or client in the employee\'s own WorksApp list by name or Lead ID (at most 10 matches, most recent first). ' +
        'One match: use it, and name it in the next preview. Several: the card lets the user choose; ask "Which one?" and never ' +
        'guess between people. None: say "No lead called <name> in your leads" and suggest the lead ID. ' +
        'Pass purpose (e.g. "Add a meeting · Sat 12 Dec 16:00") when the user is about to do something with the lead.',
      inputSchema: {
        query: z.string().trim().min(2).max(60).describe('Part of the name, or the numeric Lead ID'),
        purpose: z.string().trim().max(80).optional().describe('What the user wants to do with the lead, shown on the picker'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(ctx, 'find_lead', 'read', async ({ query, purpose }) => {
      const data = await ctx.worksapp.get('/myday/more', {
        search: query, filter: 'all', type: 'p1', offset: 0, limit: 10, status: '',
      });
      const q = query.toLowerCase();
      const list = (Array.isArray(data) ? data : [])
        // Double-check on our side in case WorksApp ignores the search term.
        .filter((r) => String(r.lead_id) === query || String(r.name || '').toLowerCase().includes(q))
        .slice(0, 10)
        .map((r) => compactMyDay(r));
      const reply = list.length === 0 ? `No lead called "${query}" in your leads. Try the lead ID.`
        : list.length === 1 ? `Found ${list[0].name} (lead ${list[0].lead_id}).`
        : `${list.length} of your leads match "${query}". Which one?`;
      return {
        result: { query, count: list.length, reply, matches: list },
        structured: { card: 'lead-picker', query, purpose: purpose || null, matches: list },
        recordIds: list.map((i) => i.lead_id),
        rows: list.length,
      };
    }),
  );
}
