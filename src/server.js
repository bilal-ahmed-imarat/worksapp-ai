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
import { registerCards } from './ui/registry.js';
import { text } from './tools/helpers.js';

export const VERSION = '0.5.0';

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
    { name: 'worksapp', version: VERSION },
    {
      instructions:
        'Tools for the WorksApp CRM, acting as the signed-in employee. ' +
        'For any tool that changes data, always show the preview to the user and wait for their explicit yes before ' +
        'calling it again with the confirmation code. Never try to work around limits or errors. ' +
        'Bulk actions, exports, imports, deletes and transfers are not available here by design.',
    },
  );
  const gated = gate(server, ctx);
  registerCards(server);
  registerAccessTool(gated, ctx);
  registerMyDayTools(gated, ctx);
  registerTaskTools(gated, ctx);
  registerListTools(gated, ctx);
  return server;
}

function registerAccessTool(server, ctx) {
  server.registerTool(
    'my_access',
    {
      title: 'What can I do here?',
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
