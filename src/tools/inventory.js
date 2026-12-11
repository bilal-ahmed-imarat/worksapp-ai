// "Units around a budget" (v0.7). Uses the same project -> category -> unit path an Advisor uses
// in WorksApp (Capstone, construction-wise), so it works for roles without the full inventory search.
// Read only. Holding or booking a unit stays in WorksApp.
import { z } from 'zod';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { guarded, UserError } from './helpers.js';
import { cardUri } from '../ui/registry.js';
import { clean } from './format.js';
import { n, pkr } from './reports.js';

const INV_TTL = 10 * 60_000;      // prices and availability: reuse for 10 minutes
const CONCURRENCY = 8;            // parallel WorksApp calls while scanning projects
const MAX_CATEGORIES = 10;        // unit lists read per question
const UNITS_PER_CATEGORY = 50;
const BASE = '/capstone/construction-wise';

const PRODUCT = { installment: /install/i, rental: /rent/i, investment: /invest|apprec/i };

async function mapLimit(list, limit, fn) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); }
  }));
  return out;
}

// {projects:{commercial:{under_construction:[{project_id, project_name, ...}]}}} -> flat list
export function flattenProjects(data) {
  const out = [];
  for (const [category, byStatus] of Object.entries(data?.projects || {})) {
    for (const [construction, list] of Object.entries(byStatus || {})) {
      for (const p of Array.isArray(list) ? list : []) {
        if (p?.project_id && p.status !== 'inactive') out.push({ id: Number(p.project_id), name: String(p.project_name || ''), category, construction });
      }
    }
  }
  return out;
}

// One unit -> the fields an employee needs to talk about it. No internal ids, links or images.
export function compactUnit(u, productType) {
  const price = n(u.total_unit_price);
  const plan = [];
  if (n(u.down_payment)) plan.push(`${pkr(n(u.down_payment))} down`);
  if (n(u.monthly_installment)) plan.push(`${pkr(n(u.monthly_installment))} a month`);
  if (n(u.max_rental)) plan.push(`rental ${pkr(n(u.min_rental))} to ${pkr(n(u.max_rental))} a month`);
  if (n(u.max_appreciation)) plan.push(`appreciation up to ${pkr(n(u.max_appreciation))}`);
  return clean({
    code: u.unique_code || undefined,
    project: u.project_name || undefined,
    type: u.inventory_type || undefined,
    view: u.category_view || undefined,
    floor: u.floor_name || undefined,
    unit_no: u.shop_apartment_no || undefined,
    size_sqft: n(u.total_sq_ft) ?? undefined,
    rate_per_sqft: n(u.rate_per_sq_ft) ?? undefined,
    price: price ?? undefined,
    product: productType ? String(productType).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : undefined,
    plan: plan.join(' · ') || undefined,
  });
}

export function priceRange({ budget, min_price, max_price, around_pct }) {
  if (budget) return { lo: Math.round(budget * (1 - around_pct / 100)), hi: Math.round(budget * (1 + around_pct / 100)), target: budget };
  const lo = min_price ?? 0; const hi = max_price ?? Number.MAX_SAFE_INTEGER;
  if (hi < lo) throw new UserError('The highest price must be above the lowest price.');
  return { lo, hi, target: min_price && max_price ? (min_price + max_price) / 2 : max_price ?? min_price };
}

export function registerInventoryTools(server, ctx) {
  const uri = cardUri('report');
  const cfg = {
    title: 'Find units',
    description:
      'Find AVAILABLE units (shops, offices, apartments, suites) by budget across active projects, closest to the budget first. ' +
      '"around 1 crore" = budget 10000000 (plus or minus 10%); "under 80 lakh" = max_price 8000000; "1 to 1.5 crore" = min_price and max_price. ' +
      '1 crore = 10,000,000 PKR; 1 lakh = 100,000 PKR. Optional: project name, product (installment, rental, investment), unit type. ' +
      'Read only: holding or booking a unit is done in WorksApp.',
    inputSchema: {
      budget: z.number().positive().max(1e11).optional().describe('Target price in PKR (for "around X")'),
      around_pct: z.number().min(1).max(50).default(10).describe('How far from the budget, in percent (default 10)'),
      min_price: z.number().min(0).max(1e11).optional().describe('Lowest price in PKR'),
      max_price: z.number().positive().max(1e11).optional().describe('Highest price in PKR'),
      project: z.string().trim().min(2).max(60).optional().describe('Part of a project name, e.g. "Mall of Taxila"'),
      product: z.enum(['any', 'installment', 'rental', 'investment']).default('any'),
      unit_type: z.string().trim().min(2).max(30).optional().describe('e.g. Shop, Office, Apartment'),
      limit: z.number().int().min(1).max(20).default(5),
      offset: z.number().int().min(0).max(100).default(0),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  };
  const handler = guarded(ctx, 'find_units', 'read', async (a) => {
    if (!a.budget && !a.min_price && !a.max_price) throw new UserError('Tell me a budget, for example "around 1 crore" or "under 80 lakh".');
    const { lo, hi, target } = priceRange(a);
    const get = (path, query) => ctx.worksapp.get(`${BASE}/${path}`, query, { ttl: INV_TTL });

    let projects = flattenProjects(await get('projects'));
    if (a.project) {
      const q = a.project.toLowerCase();
      projects = projects.filter((p) => p.name.toLowerCase().includes(q));
      if (!projects.length) throw new UserError(`No active project called "${a.project}".`);
    }
    // Price ranges per category (design type) of every project, in parallel.
    const cats = (await mapLimit(projects, CONCURRENCY, async (p) => {
      const data = await get('combined-inventory-categories', { project_id: p.id, project_category_status: p.category, project_construction_status: p.construction }).catch(() => null);
      const out = [];
      for (const [productType, list] of Object.entries(data && typeof data === 'object' ? data : {})) {
        if (!Array.isArray(list)) continue;
        if (a.product !== 'any' && !PRODUCT[a.product].test(productType)) continue;
        for (const c of list) {
          const min = n(c.min_price); const max = n(c.max_price);
          if (min === null || max === null || !c.design_type_id) continue;
          out.push({ p, productType: c.product_type || productType, designTypeId: c.design_type_id, min, max });
        }
      }
      return out;
    })).flat();
    const distance = (c) => (c.max < target ? target - c.max : c.min > target ? c.min - target : 0);
    const inRange = cats.filter((c) => c.max >= lo && c.min <= hi).sort((x, y) => distance(x) - distance(y));
    const pick = (inRange.length ? inRange : [...cats].sort((x, y) => distance(x) - distance(y))).slice(0, MAX_CATEGORIES);

    const units = (await mapLimit(pick, CONCURRENCY, async (c) => {
      const data = await get('combined-inventories', {
        project_id: c.p.id, project_category_status: c.p.category, project_construction_status: c.p.construction,
        design_type_id: c.designTypeId, product_type: c.productType, page: 1, limit: UNITS_PER_CATEGORY,
      }).catch(() => null);
      return (Array.isArray(data?.data) ? data.data : []).map((u) => compactUnit(u, c.productType));
    })).flat()
      .filter((u) => u.price)
      .filter((u) => !a.unit_type || String(u.type || '').toLowerCase().includes(a.unit_type.toLowerCase()));
    const seen = new Set();
    const unique = units.filter((u) => (seen.has(u.code) ? false : seen.add(u.code)));
    const matches = unique.filter((u) => u.price >= lo && u.price <= hi);
    const exact = matches.length > 0;
    const list = (exact ? matches : unique).sort((x, y) => Math.abs(x.price - target) - Math.abs(y.price - target));
    const shown = list.slice(a.offset, a.offset + a.limit);
    const range = a.budget ? `PKR ${pkr(lo)} to ${pkr(hi)}` : a.min_price && a.max_price ? `PKR ${pkr(lo)} to ${pkr(hi)}` : a.max_price ? `under PKR ${pkr(hi)}` : `from PKR ${pkr(lo)}`;
    const projectsHit = new Set(list.map((u) => u.project)).size;
    const types = {};
    for (const u of list) types[u.type || 'Other'] = (types[u.type || 'Other'] || 0) + 1;
    const topTypes = Object.entries(types).sort((x, y) => y[1] - x[1]).slice(0, 2);
    const summary = exact
      ? `${list.length} available unit(s) ${range} across ${projectsHit} project(s). Showing ${shown.length}, closest to PKR ${pkr(target)} first.`
      : `No available units ${range}${a.project ? ` in ${a.project}` : ''}. Here are the closest by price.`;
    const more = list.length - a.offset - shown.length;
    return {
      result: clean({ summary, range: { min: lo, max: hi }, units: shown, more: more > 0 ? more : undefined, next_offset: more > 0 ? a.offset + shown.length : undefined,
        note: 'Prices and availability as WorksApp shows them now; confirm in WorksApp before quoting. Holding or booking is done in WorksApp.' }),
      structured: {
        card: 'report', kind: 'units', title: a.budget ? `Units around PKR ${pkr(target)}` : `Units ${range}`, sub: a.project ? `Available · ${a.project}` : 'Available · all active projects',
        hero: exact ? list.length : 0, hero_label: exact ? 'units match' : 'in range',
        chips: [range, a.project || 'All active projects', a.unit_type || 'Any unit type', a.product === 'any' ? 'Any product' : a.product],
        tiles: exact ? [{ value: projectsHit, label: 'projects with a match', kind: 'ok' }, ...topTypes.map(([t, c], i) => ({ value: c, label: t, kind: i ? 'p1' : 'info' }))] : [],
        sections: [
          ...(!exact ? [{ type: 'box', kind: 'wait', text: `Nothing available ${range}. These are the closest by price.` }] : []),
          { type: 'rows', label: exact ? `Closest to PKR ${pkr(target)}` : 'Closest by price', items: shown.map((u) => ({ icon: 'unit', name: u.project, meta: [u.code, u.type, u.floor, u.size_sqft ? `${u.size_sqft} sq ft` : null, u.rate_per_sqft ? `PKR ${u.rate_per_sqft.toLocaleString('en-US')}/sq ft` : null].filter(Boolean).join(' · '), sub: u.plan, right: `PKR ${pkr(u.price)}`, pill: u.product, pillKind: /rent/i.test(u.product || '') ? 'info' : /invest|apprec/i.test(u.product || '') ? 'p1' : 'ok' })) },
          { type: 'box', kind: 'soft', text: 'Prices and availability as WorksApp shows them now. Holding or booking a unit is done in WorksApp.' },
        ],
        buttons: [
          ...(more > 0 ? [ask(`Show ${Math.min(5, more)} more`, `Show ${Math.min(5, more)} more units ${range}${a.project ? ` in ${a.project}` : ''}.`, true)] : []),
          ...(shown[0] ? [ask(`Payment plan for ${shown[0].code}`, `What is the payment plan for unit ${shown[0].code}?`)] : []),
        ],
      },
      recordIds: shown.map((u) => u.code), rows: shown.length,
    };
  });
  return uri ? registerAppTool(server, 'find_units', { ...cfg, _meta: { ui: { resourceUri: uri } } }, handler) : server.registerTool('find_units', cfg, handler);
}

const ask = (label, message, primary = false) => ({ label, message, primary });
