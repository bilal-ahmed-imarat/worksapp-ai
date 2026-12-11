// The sign-in pages employees see when they click Connect in Claude.
// Branded WorksApp ("Energetic" theme), mobile-first, light and dark. Everything is inline:
// no outside fonts, images or scripts, so the strict CSP in http.js stays as tight as before.
import crypto from 'node:crypto';
import { LOGO_DATA_URI } from './logo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The only script: password eye toggle + "Signing in…" state. Allowed by its hash in the CSP.
const PAGE_SCRIPT = "(function(){var f=document.querySelector('form');if(!f)return;var p=document.getElementById('password'),e=document.getElementById('eye');e.addEventListener('click',function(){var s=p.type==='password';p.type=s?'text':'password';e.setAttribute('aria-pressed',s);e.setAttribute('aria-label',s?'Hide password':'Show password');p.focus();});f.addEventListener('submit',function(){var b=f.querySelector('button[type=submit]');b.disabled=true;b.classList.add('busy');b.firstChild.textContent='SIGNING IN';});})();";
export const SCRIPT_HASH = `'sha256-${crypto.createHash('sha256').update(PAGE_SCRIPT).digest('base64')}'`;

// Same look as the WorksApp login page: flowing teal waves, round W logo, glass card.
// The waves are inline SVG moved with CSS, so nothing is loaded from outside.
const CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{min-height:100vh;font-family:"Gilroy","Metropolis",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#18322B;
background:linear-gradient(180deg,#EEF6F2 0%,#BFE0D4 30%,#3FA58C 55%,#0E5747 72%,#06392F 100%);overflow-x:hidden}
.sea{position:fixed;inset:0;overflow:hidden;z-index:0}
.sea::before{content:"";position:absolute;inset:-20% -10% auto;height:70%;background:radial-gradient(60% 60% at 70% 30%,rgba(255,255,255,.75),transparent 70%);animation:glow 14s ease-in-out infinite alternate}
.wave{position:absolute;left:0;width:200%;height:60%;animation:drift linear infinite}
.wave svg{width:100%;height:100%;display:block}
.w1{top:18%;opacity:.55;animation-duration:38s}
.w2{top:30%;opacity:.6;animation-duration:28s;animation-direction:reverse}
.w3{top:42%;opacity:.7;animation-duration:22s}
.w4{top:55%;opacity:.85;animation-duration:32s;animation-direction:reverse}
@keyframes drift{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes glow{from{transform:translateX(-4%) scale(1)}to{transform:translateX(4%) scale(1.08)}}
main{position:relative;z-index:1;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 16px 64px}
.logo{width:96px;height:96px;border-radius:50%;box-shadow:0 10px 30px rgba(6,57,47,.35);animation:drop .7s cubic-bezier(.2,.8,.2,1) both}
.card{width:100%;max-width:350px;margin-top:40px;border-radius:12px;overflow:hidden;background:rgba(240,246,244,.82);
-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 18px 50px rgba(6,57,47,.35);animation:rise .7s .12s cubic-bezier(.2,.8,.2,1) both}
.card h1{margin:0;padding:24px 16px;text-align:center;font-size:17px;font-weight:700;color:#fff;background:rgba(63,140,128,.9);letter-spacing:.01em}
.card form,.card .inner{padding:22px 18px 18px}
.intro{margin:0 0 6px;font-size:12.5px;color:#4A6A61;text-align:center}
.field{position:relative;display:flex;align-items:center;gap:8px;border-bottom:1.5px solid #7E9993;margin-top:22px;transition:border-color .2s}
.field::after{content:"";position:absolute;left:0;bottom:-1.5px;height:2px;width:100%;background:#3F8C80;transform:scaleX(0);transform-origin:left;transition:transform .35s cubic-bezier(.2,.8,.2,1)}
.field:focus-within::after{transform:scaleX(1)}
.field svg{flex:none;width:16px;height:16px;fill:#33504A}
.field input{flex:1;min-width:0;border:0;background:transparent;padding:8px 0;font:inherit;font-size:16px;color:#18322B;outline:none}
.field input::placeholder{color:#6E8580}
.eye{border:0;background:transparent;padding:4px;margin:0;cursor:pointer;line-height:0;border-radius:6px}
.eye svg{width:22px;height:22px;fill:#3F8C80}
.eye[aria-pressed="true"] .open,.eye:not([aria-pressed="true"]) .shut{display:none}
.eye:focus-visible{outline:2px solid #3F8C80}
.err{margin:14px 0 0;padding:9px 12px;border-radius:8px;background:rgba(229,72,77,.12);color:#A4161A;font-size:13px;font-weight:600;animation:shake .4s ease both}
.go{display:block;margin:34px auto 4px;min-width:130px;padding:12px 26px;border:0;border-radius:6px;background:#3F8C80;color:#fff;font:inherit;font-size:14px;font-weight:800;letter-spacing:.06em;cursor:pointer;
box-shadow:0 4px 12px rgba(6,57,47,.3);transition:transform .12s,box-shadow .2s,background .2s}
.go:hover{background:#357A70;box-shadow:0 6px 16px rgba(6,57,47,.35)}
.go:active{transform:scale(.96)}
.go:focus-visible{outline:3px solid #0C4C38;outline-offset:3px}
.go.busy{cursor:default;opacity:.85}
.go.busy::after{content:"";display:inline-block;width:12px;height:12px;margin-left:8px;vertical-align:-1px;border:2px solid rgba(255,255,255,.5);border-top-color:#fff;border-radius:50%;animation:spin .7s linear infinite}
.fine{margin:12px 0 0;font-size:11.5px;line-height:1.45;color:#56706A;text-align:center}
.brandfoot{margin-top:34px;text-align:center;color:#fff;animation:fade 1s .35s both}
.imarat{font-family:"Trajan Pro","Cinzel",Georgia,"Times New Roman",serif;font-size:30px;letter-spacing:.06em;font-weight:500;line-height:1}
.rabt{margin-top:10px;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px}
.rabt .ur{font-size:17px;font-weight:600}
.rabt .bar{width:1px;height:18px;background:rgba(255,255,255,.8)}
.rabt .en{font-size:15px;letter-spacing:.35em;font-weight:800}
.copy{position:fixed;right:12px;bottom:10px;z-index:1;color:#fff;font-size:11px;font-weight:600;opacity:.9}
.done{text-align:center}
.done .inner{padding:30px 18px 26px}
.tick{width:76px;height:76px;margin:0 auto 12px}
.tick circle{fill:none;stroke:#3F8C80;stroke-width:4;stroke-dasharray:226;stroke-dashoffset:226;animation:draw .6s .1s ease-out forwards}
.tick path{fill:none;stroke:#3F8C80;stroke-width:5;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60;stroke-dashoffset:60;animation:draw .35s .6s ease-out forwards}
.done h2{margin:0;font-size:22px;color:#0C4C38;animation:fade .4s .8s both}
.done p{margin:6px 0 0;color:#4A6A61;font-size:14px;animation:fade .4s .9s both}
.done a{display:inline-block;margin-top:16px;color:#2F7A6E;font-weight:700;font-size:14px}
.bar2{height:3px;margin:18px auto 0;width:60%;border-radius:3px;background:rgba(63,140,128,.2);overflow:hidden}
.bar2 i{display:block;height:100%;width:100%;background:#3F8C80;transform-origin:left;animation:fill 1.2s linear both}
@keyframes drop{from{opacity:0;transform:translateY(-24px) scale(.8)}to{opacity:1;transform:none}}
@keyframes rise{from{opacity:0;transform:translateY(28px)}to{opacity:1;transform:none}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes shake{0%,100%{transform:none}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes draw{to{stroke-dashoffset:0}}
@keyframes fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media (max-width:480px){.card{margin-top:28px}.logo{width:80px;height:80px}.copy{position:static;margin-top:18px;text-align:center}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}
.tick circle,.tick path{stroke-dashoffset:0}.bar2 i{transform:none}}
`;

// One wave band: a long soft curve drawn twice side by side, so sliding it left loops seamlessly.
const wave = (cls, top, bottom, d) => `<div class="wave ${cls}"><svg viewBox="0 0 2880 400" preserveAspectRatio="none" aria-hidden="true">
<defs><linearGradient id="g${cls}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}" stop-opacity="0"/></linearGradient></defs>
<path fill="url(#g${cls})" d="${d}"/></svg></div>`;
const SEA = `<div class="sea" aria-hidden="true">
${wave('w1', '#ffffff', '#9ED5C3', 'M0 220 C 360 120 1080 300 1440 220 C 1800 120 2520 300 2880 220 L2880 400 L0 400Z')}
${wave('w2', '#7FD1B9', '#2E9C82', 'M0 180 C 300 300 760 80 1100 190 C 1280 250 1380 210 1440 180 C 1740 300 2200 80 2540 190 C 2720 250 2820 210 2880 180 L2880 400 L0 400Z')}
${wave('w3', '#38B094', '#0F6B57', 'M0 160 C 420 60 900 260 1440 160 C 1860 60 2340 260 2880 160 L2880 400 L0 400Z')}
${wave('w4', '#0F6B57', '#06392F', 'M0 120 C 360 220 1000 40 1440 120 C 1800 220 2440 40 2880 120 L2880 400 L0 400Z')}
</div>`;

const ICON_MAIL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5z"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8h-1V6a5 5 0 0 0-10 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0z"/></svg>';
const ICON_EYE = '<svg class="open" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5C7 4.5 2.7 7.6 1 12c1.7 4.4 6 7.5 11 7.5s9.3-3.1 11-7.5C21.3 7.6 17 4.5 12 4.5zM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>'
  + '<svg class="shut" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7a5 5 0 0 1 5 5c0 .65-.13 1.26-.36 1.83l2.92 2.92A11.8 11.8 0 0 0 23 12c-1.7-4.4-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16A4.9 4.9 0 0 1 12 7zM2 4.27l2.28 2.28.46.46A11.8 11.8 0 0 0 1 12c1.7 4.4 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55A2.8 2.8 0 0 0 9 12a3 3 0 0 0 3 3c.22 0 .44-.03.65-.08l1.55 1.55A4.96 4.96 0 0 1 7 12c0-.79.2-1.53.53-2.2z"/></svg>';

const FOOT = `<div class="brandfoot"><div class="imarat">IMARAT</div>
<div class="rabt"><span>Integrated with</span><span class="ur" lang="ur">ربط</span><span class="bar"></span><span class="en">RABT</span></div></div>`;

const shell = (title, inner, { head = '', end = '' } = {}) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="theme-color" content="#0C4C38">
<title>${esc(title)}</title><link rel="icon" href="${LOGO_DATA_URI}">${head}
<style>${CSS}</style></head><body>${SEA}<main>
<img class="logo" src="${LOGO_DATA_URI}" alt="WorksApp" width="96" height="96">
${inner}${FOOT}</main><div class="copy">Copyright 2024 © Designed and Developed by propmax.ai.</div>${end}</body></html>`;

export function signInPage({ txn, clientName, error, email, q }) {
  return shell('WorksApp · Login To Continue', `<section class="card">
  <h1>Login To Continue</h1>
  <form method="post" action="/authorize" autocomplete="on">
    <p class="intro">${esc(clientName || 'Claude')} is connecting to your WorksApp account.</p>
    ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
    <input type="hidden" name="txn" value="${esc(txn)}">
    <input type="hidden" name="q" value="${esc(q)}">
    <label class="field">${ICON_MAIL}<input id="email" name="email" type="email" inputmode="email" autocomplete="username" placeholder="Email ID" aria-label="Email ID" required ${email ? '' : 'autofocus'} value="${esc(email)}"></label>
    <div class="field">${ICON_LOCK}<input id="password" name="password" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" required ${email ? 'autofocus' : ''}>
      <button type="button" class="eye" id="eye" aria-label="Show password" aria-pressed="false">${ICON_EYE}</button></div>
    <button type="submit" class="go"><span>LOGIN</span></button>
    <p class="fine">Your password goes only to WorksApp and is never stored. Claude makes one change at a time, only after you say yes. No bulk actions, exports or deletes.</p>
  </form></section>`, { end: `<script>${PAGE_SCRIPT}</script>` });
}

// Shown after a good sign-in: the tick draws itself, then the browser goes back to Claude.
export function connectedPage(redirect) {
  const url = esc(redirect);
  return shell('WorksApp · Connected', `<section class="card done">
  <h1>Login To Continue</h1>
  <div class="inner">
    <svg class="tick" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36"/><path d="M24 41 l11 11 l21 -23"/></svg>
    <h2>Connected</h2>
    <p>Taking you back to Claude…</p>
    <div class="bar2"><i></i></div>
    <a href="${url}">Return to Claude</a>
  </div></section>`, { head: `<meta http-equiv="refresh" content="2;url=${url}">` });
}

export function errorPage(message) {
  return shell('WorksApp sign-in', `<section class="card">
  <h1>Can't continue</h1>
  <div class="inner"><div class="err" role="alert">${esc(message)}</div>
  <p class="fine">Go back to Claude and click Connect again.</p></div></section>`);
}
