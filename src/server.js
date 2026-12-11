// Builds the MCP server with all tools for one employee (ctx). Shared by stdio and HTTP modes.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { config } from './config.js';
import { WorksAppClient } from './worksapp/client.js';
import { registerMyDayTools } from './tools/myday.js';
import { registerTaskTools } from './tools/tasks.js';

// ctx = { userKey, worksapp: WorksAppClient, onSessionExpired? }
export function createServer(ctx) {
  const server = new McpServer(
    { name: 'worksapp', version: '0.3.0' },
    {
      instructions:
        'Tools for the WorksApp CRM, acting as the signed-in employee. ' +
        'For any tool that changes data, always show the preview to the user and wait for their explicit yes before ' +
        'calling it again with the confirmation code. Never try to work around limits or errors.',
    },
  );
  registerMyDayTools(server, ctx);
  registerTaskTools(server, ctx);
  return server;
}

// Dev/stdio: one shared session for the .env account.
let dev = null;
export function devContext() {
  if (!dev) {
    dev = { userKey: config.email.toLowerCase(), worksapp: new WorksAppClient({ email: config.email, password: config.password }) };
  }
  return dev;
}
