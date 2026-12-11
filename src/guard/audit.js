// Append-only audit log: one JSON line per tool call, one file per day.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export function audit(entry) {
  try {
    fs.mkdirSync(config.auditDir, { recursive: true });
    const file = path.join(config.auditDir, `audit-${new Date().toISOString().slice(0, 10)}.jsonl`);
    fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch (e) {
    console.error('[audit] could not write audit log:', e.message); // stderr only: stdout is the MCP channel
  }
}
