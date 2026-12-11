// Registers the built cards (ui-dist/) as MCP App resources. If the cards were not built,
// tools still work and answer in text only.
import fs from 'node:fs';
import path from 'node:path';
import { registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { projectRoot } from '../config.js';

const dist = path.join(projectRoot, 'ui-dist');
const cards = (() => {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
    const out = {};
    for (const [name, m] of Object.entries(manifest)) {
      out[name] = { uri: m.uri, html: fs.readFileSync(path.join(dist, m.file), 'utf8') };
    }
    return out;
  } catch {
    console.error('[ui] no built cards in ui-dist/ (run npm run build:ui); answering in text only');
    return {};
  }
})();

export const cardUri = (name) => cards[name]?.uri;

export function registerCards(server) {
  for (const [name, c] of Object.entries(cards)) {
    registerAppResource(server, `WorksApp ${name} card`, c.uri, { description: `WorksApp ${name} card` }, async () => ({
      contents: [{ uri: c.uri, mimeType: RESOURCE_MIME_TYPE, text: c.html, _meta: { ui: { prefersBorder: false } } }],
    }));
  }
}
