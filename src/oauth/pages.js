// The sign-in page employees see when they click Connect in Claude.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const shell = (title, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f6f5;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;color:#1d2b24}
  .card{background:#fff;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.08);padding:32px;width:100%;max-width:380px;box-sizing:border-box}
  h1{font-size:20px;margin:0 0 6px} p{font-size:14px;line-height:1.5;color:#4a5a52;margin:0 0 16px}
  label{display:block;font-size:13px;font-weight:600;margin:14px 0 6px}
  input{width:100%;padding:10px 12px;border:1px solid #c9d3ce;border-radius:8px;font-size:15px;box-sizing:border-box}
  button{margin-top:20px;width:100%;padding:11px;border:0;border-radius:8px;background:#1f7a4d;color:#fff;font-size:15px;font-weight:600;cursor:pointer}
  .err{background:#fdecec;color:#9b1c1c;border-radius:8px;padding:10px 12px;font-size:14px;margin-bottom:8px}
  .note{font-size:12px;color:#6b7a72;margin-top:18px}
</style></head><body><div class="card">${body}</div></body></html>`;

export function signInPage({ txn, clientName, error, email, q }) {
  return shell('Sign in to WorksApp', `
    <h1>Sign in to WorksApp</h1>
    <p><strong>${esc(clientName)}</strong> wants to use WorksApp as you. It can read your own records and, after you confirm each one, make single changes like completing a task.</p>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <form method="post" action="/authorize" autocomplete="on">
      <input type="hidden" name="txn" value="${esc(txn)}">
      <input type="hidden" name="q" value="${esc(q)}">
      <label for="email">WorksApp email</label>
      <input id="email" name="email" type="email" required autofocus value="${esc(email)}">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" required>
      <button type="submit">Sign in and connect</button>
    </form>
    <p class="note">Your password goes only to WorksApp and is not stored. You can disconnect any time in Claude under Settings &gt; Connectors.</p>`);
}

export function errorPage(message) {
  return shell('WorksApp sign-in', `<h1>Can't continue</h1><div class="err">${esc(message)}</div><p>Go back to Claude and click Connect again.</p>`);
}
