// Per-user rate limits and write quotas (in memory; fine for one local process).
import { config } from '../config.js';

const calls = new Map();   // userKey -> [timestamps]
const writes = new Map();  // userKey -> { day, count }

export class LimitError extends Error {}

export function checkCallRate(userKey) {
  const now = Date.now();
  const recent = (calls.get(userKey) || []).filter((t) => now - t < 60_000);
  if (recent.length >= config.maxCallsPerMinute) {
    throw new LimitError(`Too many requests: limit is ${config.maxCallsPerMinute} per minute. Please wait a moment.`);
  }
  recent.push(now);
  calls.set(userKey, recent);
}

export function checkWriteQuota(userKey) {
  const day = new Date().toISOString().slice(0, 10);
  const entry = writes.get(userKey);
  const count = entry && entry.day === day ? entry.count : 0;
  if (count >= config.maxWritesPerDay) {
    throw new LimitError(`Daily limit of ${config.maxWritesPerDay} changes reached. Use WorksApp directly for more.`);
  }
  return () => writes.set(userKey, { day, count: count + 1 }); // call after a successful write
}

export function capRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return { rows: list.slice(0, config.maxRows), truncated: list.length > config.maxRows, total: list.length };
}
