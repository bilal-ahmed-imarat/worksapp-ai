import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signInPage, connectedPage, errorPage, SCRIPT_HASH } from '../src/oauth/pages.js';

test('sign-in page: only the hashed script, nothing loaded from outside, input escaped', () => {
  const html = signInPage({ txn: 't1', clientName: 'Claude', email: '"><script>x</script>', q: 'a=1&b=2' });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.equal(`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`, SCRIPT_HASH);
  assert.ok(!/(src|href)="https?:/i.test(html), 'no outside resources');
  assert.ok(html.includes('&quot;&gt;&lt;script&gt;'));
  assert.ok(!html.includes('password" value='), 'password is never echoed back');
});

test('connected page goes back to Claude by itself and escapes the address', () => {
  const html = connectedPage('https://claude.ai/api/mcp/auth_callback?code=abc&state=x"y');
  assert.match(html, /http-equiv="refresh" content="1;url=https:\/\/claude\.ai\/api\/mcp\/auth_callback\?code=abc&amp;state=x&quot;y"/);
  assert.match(html, /Connected/);
  assert.match(errorPage('<b>'), /&lt;b&gt;/);
});
