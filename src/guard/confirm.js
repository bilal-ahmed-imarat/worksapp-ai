// Confirm-before-write. Step 1 returns a preview plus a short code that is tied
// to the user, the tool and the exact arguments, and expires in 5 minutes.
// Step 2 must send the same arguments plus that code; only then do we save.
import crypto from 'node:crypto';
import { config } from '../config.js';

const TTL_MS = 5 * 60_000;
const used = new Set();

function canonical(args) {
  const clean = { ...args };
  delete clean.confirmation_code;
  return JSON.stringify(Object.keys(clean).sort().map((k) => [k, clean[k]]));
}

function sign(userKey, tool, args, expires) {
  return crypto.createHmac('sha256', config.confirmSecret)
    .update(`${userKey}|${tool}|${canonical(args)}|${expires}`)
    .digest('base64url').slice(0, 16);
}

export function issueCode(userKey, tool, args) {
  const expires = Date.now() + TTL_MS;
  return `${expires.toString(36)}.${sign(userKey, tool, args, expires)}`;
}

export function verifyCode(userKey, tool, args, code) {
  if (!code || typeof code !== 'string' || !code.includes('.')) return 'missing';
  const [expRaw, sig] = code.split('.');
  const expires = parseInt(expRaw, 36);
  if (!Number.isFinite(expires) || Date.now() > expires) return 'expired';
  const expected = sign(userKey, tool, args, expires);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return 'mismatch';
  if (used.has(code)) return 'used';
  used.add(code);
  return 'ok';
}
