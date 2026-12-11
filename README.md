# WorksApp gateway (local development)

Lets employees use WorksApp from Claude, with guardrails. It is a separate app:
**nothing in the WorksApp Laravel application changes.**

Version 0.3 runs on your laptop against WorksApp **UAT**. In HTTP mode each employee
signs in with **their own WorksApp account** (OAuth). Claude never sees the password, and
the gateway keeps only the WorksApp session, encrypted, never the password.

## Tools in this version

| Tool | What it does | Changes data? |
|---|---|---|
| `get_my_day` | My Day list (today, overdue, done, all), 20 per page | No |
| `find_lead` | Find a lead in your own list by name or Lead ID (max 10) | No |
| `list_my_tasks` | Diary tasks for one day, optional text filter | No |
| `complete_task` | Mark one task done, after a preview + confirmation | Yes |
| `create_task` | Create one task, after a preview + confirmation. **Off by default**, see below | Yes |

Guardrails: the gateway can only call the WorksApp addresses listed in
`src/worksapp/client.js` (everything else is blocked), max 20 rows per answer,
60 calls a minute, 30 changes a day, confirm-before-save codes that expire in
5 minutes, and an audit log in `logs/audit-YYYY-MM-DD.jsonl`.

## 1. Install (once)

1. Install **Node.js 20 LTS or newer** from https://nodejs.org (tick "Add to PATH").
2. Open PowerShell in `D:\workspace\worksapp-ai` and run:
   ```powershell
   npm install
   copy .env.example .env
   ```
3. Open `.env` in a text editor and fill in:
   - `WORKSAPP_EMAIL` / `WORKSAPP_PASSWORD`: a **UAT** test account
   - `CONFIRM_SECRET`: any long random text

## 2. Check the connection (read-only)

```powershell
npm run probe
```
It signs in and prints only the field names WorksApp returns, never the data.
You should see `Login: OK` and three `OK` sections. If login fails, check the
account in the browser first (OTP or captcha on login would need extra work).

## 3. Run it on 127.0.0.1 (HTTP mode)

For a quick local test with the `.env` account, set `AUTH_MODE=dev` in `.env`, then:

```powershell
npm run start:http
```
It prints `MCP endpoint: http://127.0.0.1:3100/mcp`. Change the port with `PORT=` in `.env`.
It only listens on 127.0.0.1, so nothing else on your network can reach it. Leave this
window open while you test.

**Test it in MCP Inspector** (in a second PowerShell window):
```powershell
npx @modelcontextprotocol/inspector
```
In the page that opens, set **Transport Type** to *Streamable HTTP*, **URL** to
`http://127.0.0.1:3100/mcp`, click **Connect**, then **Tools > List Tools**.

## 4. Use it from Claude

**Claude desktop app (on this laptop).** The desktop app can't take a `127.0.0.1` URL in
"Add custom connector", because those connectors connect from Anthropic's cloud. So it's
added once in the config file instead:

1. Claude desktop app > **Settings > Developer > Edit Config** (opens
   `%APPDATA%\Claude\claude_desktop_config.json`).
2. Paste one of these, then fully quit Claude (also from the system tray) and reopen it.

   *Simplest, no server window needed* (Claude starts the gateway itself):
   ```json
   {
     "mcpServers": {
       "worksapp": {
         "command": "node",
         "args": ["--env-file=D:\\workspace\\worksapp-ai\\.env", "D:\\workspace\\worksapp-ai\\src\\index.js"]
       }
     }
   }
   ```
   *Or use the 127.0.0.1 server* (keep `npm run start:http` running):
   ```json
   {
     "mcpServers": {
       "worksapp": {
         "command": "npx",
         "args": ["-y", "mcp-remote", "http://127.0.0.1:3100/mcp"]
       }
     }
   }
   ```
3. In a new chat ask: *"What's on my day today in WorksApp?"*

**claude.ai "Add custom connector" with your own WorksApp login (the real employee flow).**
Claude's connectors connect from Anthropic's cloud, so the gateway needs a public HTTPS
address. Use a temporary Cloudflare tunnel in front of 127.0.0.1:

1. Install cloudflared once: `winget install --id Cloudflare.cloudflared`
2. Start the tunnel and leave it open:
   ```powershell
   cloudflared tunnel --url http://127.0.0.1:3100
   ```
   It prints an address like `https://random-words.trycloudflare.com`.
3. In `.env` set:
   ```
   AUTH_MODE=oauth
   PUBLIC_URL=https://random-words.trycloudflare.com
   STORE_SECRET=<long random string>
   ```
   (Optional for the pilot: `ALLOWED_EMAILS=you@company.com,colleague@company.com`.)
4. Start the gateway in a second window: `npm run start:http`. It prints the
   connector URL, `https://random-words.trycloudflare.com/mcp`.
5. In Claude (web or desktop): **Settings > Connectors > Add custom connector**, paste that
   URL, leave the advanced settings empty, click **Add**, then **Connect**.
6. A "Sign in to WorksApp" page opens. Sign in with your own WorksApp email and password.
   You're sent back to Claude, connected.
7. In a chat, turn WorksApp on from the **+** menu and ask *"What's on my day today?"*

Notes:
- The quick-tunnel address changes every time you restart cloudflared. Then update
  `PUBLIC_URL`, restart the gateway, and remove + re-add the connector in Claude.
- Sign-ins are saved encrypted in `data/store.json`, so restarting the gateway does not
  sign people out. Deleting that file signs everyone out.
- If WorksApp ends someone's session, their next request tells them to reconnect, and
  Claude shows the sign-in again.
- Every sign-in (including failed ones) and every tool call is in `logs/audit-*.jsonl`.
- 5 failed sign-ins from one IP or for one email locks sign-in for 15 minutes.

## 5. Turning on create_task

Its request format is not confirmed yet. In the WorksApp web app on UAT:

1. Open DevTools (F12) > **Network**, create one task normally.
2. Click the `store` request, copy its **Payload**.
3. Update `buildTaskPayload()` in `src/tools/tasks.js` to send the same field names.
4. Set `ENABLE_CREATE_TASK=true` in `.env` and restart.

## Files

```
src/index.js              stdio mode (Claude desktop starts it)
src/http.js               HTTP mode on 127.0.0.1:<PORT>
src/server.js             builds the MCP server and tools
src/oauth/                sign-in page, OAuth server, encrypted sign-in store
src/config.js             settings from .env
src/worksapp/client.js    WorksApp session login + allowlist of addresses
src/guard/                limits, confirm codes, audit log, masking
src/tools/                the tools
scripts/probe.js          read-only connection check
```

## Production server (about 700 employees)

- The gateway runs as **one** Node process (rate limits and confirm codes are kept in memory).
  Run it with PM2 as a single instance behind Nginx; one process easily handles 700 users,
  because each call is just a request to WorksApp.
- Nginx: `https://ai.worksapp.com.pk` → `http://127.0.0.1:3100`, pass the Host header
  (`proxy_set_header Host $host;`), TLS via Let's Encrypt. Set `PUBLIC_URL` to that address.
- `data/store.json` is fine for the pilot. Before rolling out to everyone, the next step is to
  move sign-ins and the audit log to the server's database (MySQL or PostgreSQL), plus an
  admin page to list and revoke connected employees.
- Back up `.env` (especially `STORE_SECRET`) and `logs/`.
