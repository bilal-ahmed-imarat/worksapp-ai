// Central settings, read from .env (loaded by `node --env-file=.env`).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== undefined ? Number(v) : d);
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  baseUrl: (process.env.WORKSAPP_BASE_URL || 'https://uat.worksapp.com.pk').replace(/\/+$/, ''),

  // AUTH_MODE=oauth (default for HTTP): every employee signs in with their own WorksApp account.
  // AUTH_MODE=dev: everyone uses the single .env account below (localhost testing only).
  authMode: (process.env.AUTH_MODE || 'oauth').toLowerCase(),
  email: process.env.WORKSAPP_EMAIL || '',
  password: process.env.WORKSAPP_PASSWORD || '',

  // Public HTTPS address of this gateway (the tunnel URL now, the server URL later).
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  // Encrypts the stored sign-ins (WorksApp session cookies) in data/store.json.
  storeSecret: process.env.STORE_SECRET || '',
  storeFile: path.resolve(projectRoot, process.env.STORE_FILE || 'data/store.json'),
  // Optional pilot list: only these WorksApp emails may sign in. Empty = any active WorksApp user.
  allowedEmails: list(process.env.ALLOWED_EMAILS).map((e) => e.toLowerCase()),
  // Where the sign-in may send people back to. Loopback (localhost/127.0.0.1, any port) is always allowed.
  allowedRedirectUris: list(process.env.ALLOWED_REDIRECT_URIS || 'https://claude.ai/api/mcp/auth_callback,https://claude.com/api/mcp/auth_callback'),
  accessTokenTtlSec: num(process.env.ACCESS_TOKEN_TTL_SEC, 3600),
  refreshTokenTtlDays: num(process.env.REFRESH_TOKEN_TTL_DAYS, 30),

  confirmSecret: process.env.CONFIRM_SECRET || '',
  maxRows: num(process.env.MAX_ROWS, 20),
  maxCallsPerMinute: num(process.env.MAX_CALLS_PER_MINUTE, 60),
  maxWritesPerDay: num(process.env.MAX_WRITES_PER_DAY, 30),
  maxDataRowsPerDay: num(process.env.MAX_DATA_ROWS_PER_DAY, 1000), // v0.9: raw rows for custom dashboards, per employee per day
  maxDataRowsPerCall: 200,
  enableCreateTask: String(process.env.ENABLE_CREATE_TASK).toLowerCase() !== 'false', // payload confirmed on UAT 2026-12-11
  auditDir: path.resolve(projectRoot, process.env.AUDIT_DIR || 'logs'),
};

const weak = (s) => !s || s.length < 24 || s.startsWith('change-me');

// mode: 'stdio' | 'http'
export function assertConfig(mode) {
  const missing = [];
  if (weak(config.confirmSecret)) missing.push('CONFIRM_SECRET (24+ random characters)');
  const dev = mode === 'stdio' || config.authMode === 'dev';
  if (dev) {
    if (!config.email) missing.push('WORKSAPP_EMAIL');
    if (!config.password) missing.push('WORKSAPP_PASSWORD');
  } else {
    // https for a real server; plain http only on this computer (127.0.0.1 / localhost).
    const localHttp = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(config.publicUrl);
    if (!/^https:\/\//.test(config.publicUrl) && !localHttp) missing.push('PUBLIC_URL (https://your-server, or http://127.0.0.1:<PORT> for local testing)');
    if (weak(config.storeSecret)) missing.push('STORE_SECRET (24+ random characters)');
  }
  if (missing.length) throw new Error(`Missing or weak settings in .env: ${missing.join(', ')}`);
}
