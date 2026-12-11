# WorksApp gateway (local development)

Lets employees use WorksApp from Claude, with guardrails. It is a separate app:
**nothing in the WorksApp Laravel application changes.**

Version 0.3 runs on your laptop against WorksApp **UAT**. In HTTP mode each employee
signs in with **their own WorksApp account** (OAuth). Claude never sees the password, and
the gateway keeps only the WorksApp session, encrypted, never the password.

## Tools in this version (0.5.0)

Each employee only sees the tools their own WorksApp role allows. The gateway reads the
employee's permission names from WorksApp at sign-in and every 6 hours (role + permission
names only; nothing else from that page is kept). Ask Claude "what can I do here?" to see them.

| Tool | What it does | Needs WorksApp permission | Changes data? |
|---|---|---|---|
| `my_access` | Your role and the tools you have | (everyone) | No |
| `get_my_day` | My Day (today, overdue, done, all), grouped by step. Shows the branded My Day card | `myday.more-data` | No |
| `find_lead` | Find a lead in your own list by name or Lead ID (max 10) | `myday.more-data` | No |
| `list_my_tasks` | Diary tasks for a day or a date range (max 31 days) | `tasks.diary` | No |
| `complete_task` | Mark one task done, after a preview + confirmation | `tasks.complete` | Yes |
| `create_task` | Schedule one meeting or call for one of your own leads, after a preview + your yes. Shows the follow-up card. Turn off with `ENABLE_CREATE_TASK=false` | `tasks.store` | Yes |
| `list_my_deals` | Your deals with step and status, filter by step or name | `more_deals` | No |
| `list_my_clients` | Your clients with step and next action | `more_clients` | No |
| `list_my_leads` | Your leads with next action and time | `more_leads` | No |
| `list_my_data_bank` | Your Data Bank items (names and IDs) | `more.leads.bank.items` | No |
| `list_projects` | Active projects (name, code, id) | `active-projects` | No |
| `search_inventory` | Available units by project, type, bedrooms (12 per page) | `capstone.inventories` | No |
| `list_my_rebates` | Your rebate requests with amount and status | `rebates.more-data` | No |

No bulk, ever: bulk, import/CSV, export/download, delete, transfer/share, assign and admin
routes (and every DELETE request) are hard-blocked in `src/worksapp/client.js`, even if they
were added to the allowlist by mistake, and a request may change only one record.
`npm test` checks this against 104 real WorksApp routes.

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

**Claude desktop app with your own WorksApp login, all on 127.0.0.1 (no tunnel).**
This runs the real employee sign-in, but locally. `mcp-remote` is a small bridge that the
desktop app starts; it opens the sign-in page in your browser and keeps the token.

1. In `.env`: `AUTH_MODE=oauth`, `PUBLIC_URL=http://127.0.0.1:3100`, `PORT=3100`, and a
   `STORE_SECRET`.
2. Start the gateway and leave the window open: `npm run start:http`
3. Claude desktop app > **Settings > Developer > Edit Config**, replace the `worksapp` entry with:
   ```json
   {
     "mcpServers": {
       "worksapp": {
         "command": "C:\\Program Files\\nodejs\\npx.cmd",
         "args": ["-y", "mcp-remote", "http://127.0.0.1:3100/mcp"]
       }
     }
   }
   ```
4. Fully quit Claude (also from the system tray) and reopen it. Your browser opens the
   "Sign in to WorksApp" page: sign in with your WorksApp email and password. The page then
   says you can close it.
5. In a chat ask *"What's on my day today?"*

To sign in again as someone else: quit Claude, delete the folder
`%USERPROFILE%\.mcp-auth`, and reopen Claude.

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

## 5. create_task (new follow-up)

On by default since 0.5.0. The request format was checked on UAT on 11 Dec 2026: the gateway
sends the same body as the WorksApp diary form (`type`, `desc`, `start_date`, `end_date`,
`start_time`/`end_time` as UTC times, `lead_id`, `done`). Rules: one task per request, only for a
lead in the employee's own WorksApp list, at most 90 days ahead, a preview first and the user's
yes in chat before it saves, and at most 30 changes a day. To switch it off, set
`ENABLE_CREATE_TASK=false` in `.env` and restart.

## Files

```
src/index.js              stdio mode (Claude desktop starts it)
src/http.js               HTTP mode on 127.0.0.1:<PORT>
src/server.js             builds the MCP server and tools
src/oauth/                sign-in page, OAuth server, encrypted sign-in store
src/config.js             settings from .env
src/worksapp/client.js    WorksApp session login + allowlist of addresses
src/guard/                limits, confirm codes, audit log, masking
src/tools/                the tools (format.js turns WorksApp rows into short answers)
src/worksapp/permissions.js  which tools each role gets
src/ui/                   branded cards (source); ui-dist/ = built cards (committed)
scripts/build-ui.mjs      builds the cards: npm run build:ui
scripts/probe.js          read-only connection check
test/                     npm test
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
