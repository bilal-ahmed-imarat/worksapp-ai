#!/usr/bin/env node
// stdio mode: the Claude desktop app or MCP Inspector starts this process directly.
// Always uses the single .env account (local testing only).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config, assertConfig } from './config.js';

assertConfig('stdio');
const { createServer, devContext } = await import('./server.js');
await createServer(await devContext()).connect(new StdioServerTransport());
console.error(`[worksapp-gateway] running on stdio against ${config.baseUrl}`);
