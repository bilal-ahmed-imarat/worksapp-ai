// Per-user rate limits and write quotas (in memory; fine for one local process).
import { config } from '../config.js';

const calls = new Map();   // userKey -> [timestamps]
const writes = new Map();  // userKey -> { day, count }

export class LimitError extends Error {}

export function checkCallRate(userKey) {
  const now = Date.now();
  const recent = (calls.get(userKey) || []).filter((t) => now - t < 60_000);
  if (recent.length >= config.maxCallsPerMinute) {
    throw new LimitError(`Too many requests in one minute (limit ${config.maxCallsPerMinute}). Please wait a moment and ask again.`);
  }
  recent.push(now);
  calls.set(userKey, recent);
}

export function checkWriteQuota(userKey) {
  const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10); // resets at midnight Pakistan time
  const entry = writes.get(userKey);
  const count = entry && entry.day === day ? entry.count : 0;
  if (count >= config.maxWritesPerDay) {
    throw new LimitError(`You have reached today's ${config.maxWritesPerDay} changes through Claude. Reading still works; changes open again at midnight (Pakistan time), or make this one in WorksApp. Nothing was changed.`);
  }
  return () => writes.set(userKey, { day, count: count + 1 }); // call after a successful write
}

// How many changes this employee has made through Claude today (for the preview meter).
export function writesToday(userKey) {
  const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const entry = writes.get(userKey);
  return { used: entry && entry.day === day ? entry.count : 0, limit: config.maxWritesPerDay };
}

export function capRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return { rows: list.slice(0, config.maxRows), truncated: list.length > config.maxRows, total: list.length };
}

// Raw rows handed to Claude for custom dashboards (v0.9): a daily cap per employee, so rows
// can't be paged out in bulk. Totals and groups don't count against it.
const rowsUsed = new Map(); // userKey -> { day, count }
export function takeRows(userKey, wanted) {
  const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const entry = rowsUsed.get(userKey);
  const used = entry && entry.day === day ? entry.count : 0;
  const grant = Math.max(0, Math.min(wanted, config.maxDataRowsPerDay - used));
  rowsUsed.set(userKey, { day, count: used + grant });
  return { grant, left: config.maxDataRowsPerDay - used - grant, limit: config.maxDataRowsPerDay };
}
