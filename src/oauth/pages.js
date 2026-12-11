// The sign-in pages employees see when they click Connect in Claude.
// Branded WorksApp ("Energetic" theme), mobile-first, light and dark. Everything is inline:
// no outside fonts, images or scripts, so the strict CSP in http.js stays as tight as before.
import crypto from 'node:crypto';
import { LOGO_DATA_URI } from './logo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The only script: shows "Signing in…" and stops double clicks. Allowed by its hash in the CSP.
const SUBMIT_SCRIPT = "document.querySelector('form').addEventListener('submit',function(){var b=this.querySelector('button');b.disabled=true;b.textContent='Signing in\\u2026';});";
export const SCRIPT_HASH = `'sha256-${crypto.createHash('sha256').update(SUBMIT_SCRIPT).digest('base64')}'`;

const CSS = `
:root{--teal:#4F9A90;--green:#0C4C38;--grad:linear-gradient(120deg,#0C4C38 0%,#13805F 55%,#2FC79D 100%);
--bg:#F3F6F5;--card:#fff;--fg:#14201C;--fg2:#5A6661;--line:#D5DFDB;--err-bg:#FDECEC;--err:#9B1C1C;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0E1412;--card:#161E1B;--fg:#E9F2EE;--fg2:#9DB0A8;--line:#2A3833;--err-bg:#3A1C1C;--err:#FFB4B4}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--bg);color:var(--fg);
font-family:Figtree,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:15px;line-height:1.5}
.card{width:100%;max-width:400px;background:var(--card);border-radius:18px;overflow:hidden;box-shadow:0 10px 40px rgba(12,76,56,.18)}
.head{background:var(--grad);color:#fff;padding:22px 24px 20px;position:relative;overflow:hidden}
.head::after{content:"";position:absolute;right:-50px;top:-70px;width:200px;height:200px;border-radius:50%;background:rgba(255,255,255,.09)}
.brand{display:flex;align-items:center;gap:12px;position:relative;z-index:1}
.brand img{width:44px;height:44px;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.15)}
.brand b{font-size:20px;font-weight:800;letter-spacing:-.01em}
.brand span{display:block;font-size:12px;opacity:.85;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.head h1{margin:16px 0 0;font-size:22px;line-height:1.2;font-weight:800;position:relative;z-index:1}
.ur{margin:4px 0 0;font-size:15px;opacity:.9;position:relative;z-index:1}
.body{padding:20px 24px 24px}
.who{margin:0 0 4px;color:var(--fg2);font-size:14px}
label{display:block;font-size:13px;font-weight:700;margin:14px 0 6px}
input{width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:12px;font:inherit;font-size:16px;background:transparent;color:var(--fg)}
input:focus{outline:none;border-color:var(--teal);box-shadow:0 0 0 3px rgba(79,154,144,.25)}
button{margin-top:20px;width:100%;padding:13px;border:0;border-radius:999px;background:var(--grad);color:#fff;font:inherit;font-size:16px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(19,128,95,.35)}
button:disabled{opacity:.7;cursor:default}
button:focus-visible{outline:3px solid var(--teal);outline-offset:3px}
.err{background:var(--err-bg);color:var(--err);border-radius:12px;padding:10px 14px;font-size:14px;margin:12px 0 0;font-weight:600}
.can{margin:16px 0 0;padding:0;list-style:none;font-size:13px;color:var(--fg2)}
.can li{padding-left:22px;position:relative;margin:4px 0}
.can li::before{content:"";position:absolute;left:2px;top:7px;width:8px;height:8px;border-radius:50%;background:var(--teal)}
.can li.no::before{background:#E5484D}
.note{font-size:12px;color:var(--fg2);margin:16px 0 0;text-align:center}
.done{text-align:center;padding:30px 24px 28px}
.tick{width:72px;height:72px;margin:0 auto 14px;border-radius:50%;background:var(--grad);color:#fff;display:grid;place-items:center;font-size:38px;font-weight:800;animation:pop .5s cubic-bezier(.2,.8,.2,1) both}
.done h1{margin:0 0 6px;font-size:24px}
.done p{margin:0;color:var(--fg2)}
.done a{display:inline-block;margin-top:18px;color:var(--teal);font-weight:700}
@keyframes pop{0%{transform:scale(.5);opacity:0}70%{transform:scale(1.08)}100%{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.tick{animation:none}}
`;

const shell = (title, inner, { head = '', end = '' } = {}) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="theme-color" content="#0C4C38">
<title>${esc(title)}</title><link rel="icon" href="${LOGO_DATA_URI}">${head}
<style>${CSS}</style></head><body><main class="card">${inner}</main>${end}</body></html>`;

const brand = `<div class="brand"><img src="${LOGO_DATA_URI}" alt="" width="44" height="44"><div><b>WorksApp</b><span>for Claude</span></div></div>`;
const header = (title, urdu) => `<div class="head">${brand}
  <h1>${esc(title)}</h1>${urdu ? `<p class="ur" lang="ur" dir="rtl">${esc(urdu)}</p>` : ''}</div>`;

export function signInPage({ txn, clientName, error, email, q }) {
  return shell('Sign in to WorksApp', `${header('Connect WorksApp to Claude', 'اپنے WorksApp اکاؤنٹ سے سائن ان کریں')}
  <div class="body">
    <p class="who">Sign in with the same email and password you use for WorksApp.</p>
    ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
    <form method="post" action="/authorize" autocomplete="on">
      <input type="hidden" name="txn" value="${esc(txn)}">
      <input type="hidden" name="q" value="${esc(q)}">
      <label for="email">WorksApp email</label>
      <input id="email" name="email" type="email" inputmode="email" autocomplete="username" required ${email ? '' : 'autofocus'} value="${esc(email)}">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required ${email ? 'autofocus' : ''}>
      <button type="submit">Sign in and connect</button>
    </form>
    <ul class="can">
      <li>${esc(clientName || 'Claude')} works as you, with your own WorksApp access.</li>
      <li>It reads your records, and changes one thing at a time only after you say yes.</li>
      <li class="no">No bulk changes, exports, deletes or transfers.</li>
    </ul>
    <p class="note">Your password goes only to WorksApp and is never stored. Disconnect any time in Claude under Settings &gt; Connectors.</p>
  </div>`, { end: `<script>${SUBMIT_SCRIPT}</script>` });
}

// Shown for a moment after a good sign-in; then the browser goes back to Claude by itself.
export function connectedPage(redirect) {
  const url = esc(redirect);
  return shell('Connected to WorksApp', `<div class="head" style="padding:16px 24px">${brand}</div>
  <div class="done">
    <div class="tick" aria-hidden="true">✓</div>
    <h1>Connected</h1>
    <p>Taking you back to Claude…</p>
    <a href="${url}">Return to Claude</a>
  </div>`, { head: `<meta http-equiv="refresh" content="1;url=${url}">` });
}

export function errorPage(message) {
  return shell('WorksApp sign-in', `${header("Can't continue")}
  <div class="body"><div class="err" role="alert">${esc(message)}</div>
  <p class="note">Go back to Claude and click Connect again.</p></div>`);
}
