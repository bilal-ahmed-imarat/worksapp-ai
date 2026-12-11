// Builds the MCP server for one employee (ctx). Shared by stdio and HTTP modes.
// Only the tools the employee's own WorksApp permissions allow are registered, so Claude
// never even sees the others. WorksApp still checks every call on its side as well.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { config } from './config.js';
import { WorksAppClient } from './worksapp/client.js';
import { canUse, allowedTools, fetchAccess, ACCESS_MAX_AGE_MS } from './worksapp/permissions.js';
import { registerMyDayTools } from './tools/myday.js';
import { registerTaskTools } from './tools/tasks.js';
import { registerListTools } from './tools/lists.js';
import { registerScheduleTools } from './tools/schedule.js';
import { registerReportTools } from './tools/reports.js';
import { registerTeamTools } from './tools/team.js';
import { registerDataTools } from './tools/data.js';
import { registerInventoryTools } from './tools/inventory.js';
import { registerCards } from './ui/registry.js';
import { text } from './tools/helpers.js';

export const VERSION = '0.9.0';

// The approved default responses (design canvas, "Default responses" page, 2026-12-11).
export const INSTRUCTIONS = [
  'You are connected to WorksApp, the Imarat real-estate CRM, as the signed-in employee. Use only their own data.',
  'Answer in one short sentence first, then the card. Use WorksApp words: My Day, P1, KYC, booking form, diary.',
  'Greeting ("hi", "salam", "help"): greet by first name and offer: show my day, find a lead, prep a meeting, add a follow-up. First time, call my_access.',
  'All dates and times are Pakistan time (PKT). "today", "tomorrow", "Monday" are worked out in Pakistan time; never use a past time, ask instead.',
  'Defaults: meeting 30 min, call 15 min, note "Meeting with <name>" / "Call with <name>". If the type is unclear, meeting. Ask one short question only for a missing detail that has no default (usually the time).',
  'Upcoming meetings or calls on any day: use list_my_schedule (not get_my_day, not list_my_tasks).',
  'If several leads match, show the find_lead picker and ask "Which one?". Never guess between people. None: "No lead called <name> in your leads." and suggest the lead ID.',
  'Before any change, show the preview and say "Nothing is saved until you say yes." Save only after a clear yes (yes, ok, haan, theek hai). One record per yes.',
  'Requests for many records at once ("mark all overdue done"): "I can change one record at a time, after your yes. Which one first?"',
  'Bulk changes, exports, imports, deletes and transfers are not available, for any role: "That is not available in Claude, for anyone. Nothing was changed." and offer a safe next step.',
  'Something WorksApp can do but these tools cannot: "That is not something I can do from Claude yet. You can do it in WorksApp."',
  'Reports (own figures only, read only): "how am I doing" -> my_performance; "my pipeline" -> my_pipeline; "behind on / overdue" -> my_overdue; "my week" or "day-end report" -> week_in_review; "what did I book" -> my_bookings; "tell me about <lead>" -> find_lead then lead_profile. NC = New connects, CR = Client registration.',
  'Units by price ("inventory around 1 cr", "shops under 80 lakh"): find_units. 1 crore = 10,000,000 PKR, 1 lakh = 100,000 PKR; "around" = plus or minus 10%.',
  'Team analytics (only offered to managers whose WorksApp role already shows other advisors): "top 10 advisors", "November and December performance of my advisors", "how is <advisor> doing" -> team_leaderboard; "how is my team doing" -> team_activity. They cover only the advisors WorksApp shows that manager; 10 per answer.',
  'Exports and downloads are not available in Claude. Without the team tools, other people\'s figures are not available: "Team figures are for managers in WorksApp, so Claude shows your own." Never other branches beyond what WorksApp shows. Reports cover up to 3 months per answer.',
  'Custom charts or dashboards the cards do not cover ("dashboard of my bookings by project", "chart my meetings per week", "compare regions"): call report_data with group_by, then draw an on-screen chart or dashboard as the employee describes. Prefer totals; ask for rows only when the view needs them. Never turn WorksApp data into a CSV, Excel, PDF or other downloadable file: "That is not available in Claude, for anyone."',
  'Off-topic questions: answer normally without WorksApp tools, and never invent WorksApp data.',
  'Never show phone numbers or CNIC. Never work around a limit or an error; say what happened and that nothing was changed.',
].join('\n');

// Wraps the server so registerTool() silently skips tools this employee may not use.
function gate(server, ctx) {
  return new Proxy(server, {
    get(target, prop) {
      if (prop === 'registerTool') {
        return (name, ...rest) => (canUse(ctx.access, name) ? target.registerTool(name, ...rest) : undefined);
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

// ctx = { userKey, worksapp: WorksAppClient, access: { role, permissions }, onSessionExpired? }
export function createServer(ctx) {
  const server = new McpServer(
    { name: 'worksapp', title: 'WorksApp', version: VERSION },
    { instructions: INSTRUCTIONS },
  );
  const gated = gate(server, ctx);
  registerCards(server);
  registerAccessTool(gated, ctx);
  registerMyDayTools(gated, ctx);
  registerTaskTools(gated, ctx);
  registerScheduleTools(gated, ctx);
  registerListTools(gated, ctx);
  registerReportTools(gated, ctx);
  registerTeamTools(gated, ctx);
  registerDataTools(gated, ctx);
  registerInventoryTools(gated, ctx);
  return server;
}

function registerAccessTool(server, ctx) {
  server.registerTool(
    'my_access',
    {
      title: 'My access',
      description: "Show the employee's WorksApp role and which WorksApp actions are available to them through Claude.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => text({
      role: ctx.access?.role,
      tools: allowedTools(ctx.access).filter((t) => t !== 'my_access' && (t !== 'create_task' || config.enableCreateTask)),
      note: 'Based on your WorksApp role. Bulk, export, import, delete and transfer actions are never available through Claude.',
    }),
  );
}

// Dev/stdio: one shared session for the .env account.
let dev = null;
export async function devContext() {
  if (!dev) {
    dev = { userKey: config.email.toLowerCase(), worksapp: new WorksAppClient({ email: config.email, password: config.password }) };
  }
  if (!dev.access || Date.now() - dev.access.at > ACCESS_MAX_AGE_MS) dev.access = await fetchAccess(dev.worksapp);
  return dev;
}
