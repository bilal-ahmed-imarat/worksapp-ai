// Small encrypted JSON store for OAuth clients, sign-ins (grants) and tokens.
// Fine for local testing and a small pilot; swap for a database on the server.
// Tokens are stored only as SHA-256 hashes. WorksApp session cookies are encrypted (AES-256-GCM).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

const key = () => crypto.createHash('sha256').update(config.storeSecret).digest();

function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decrypt(box) {
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(box.iv, 'base64'));
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
}

export const db = { clients: {}, grants: {}, access: {}, refresh: {} };

export function loadStore() {
  try {
    const loaded = decrypt(JSON.parse(fs.readFileSync(config.storeFile, 'utf8')));
    Object.assign(db, { clients: {}, grants: {}, access: {}, refresh: {} }, loaded);
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[store] could not read store (wrong STORE_SECRET?), starting empty:', e.message);
  }
}

let timer = null;
export function saveStore() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(config.storeFile), { recursive: true });
      const tmp = config.storeFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(encrypt(db)));
      fs.renameSync(tmp, config.storeFile);
    } catch (e) {
      console.error('[store] save failed:', e.message);
    }
  }, 200);
}

export const hash = (t) => crypto.createHash('sha256').update(t).digest('base64url');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
