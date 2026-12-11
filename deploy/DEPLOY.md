# Deploy the WorksApp gateway (Ubuntu server)

Run the server commands as a user with sudo. First, in every new server terminal, set your
domain once (change it to yours):
```bash
export DOMAIN=ai.example.com
```

## 0. Before you start
- DNS: an **A record** for your domain (e.g. `ai.worksapp.com.pk`) pointing to the server's public IP.
- Firewall: ports **80** and **443** open to the internet (Claude connects from Anthropic's cloud).
- The server must reach WorksApp. Check on the server:
  ```bash
  curl -sI https://uat.worksapp.com.pk | head -1
  ```
  You should see `HTTP/... 200` or `302`.

## 1. Install Node 22, Nginx, Certbot, PM2 (server)
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs nginx certbot python3-certbot-nginx
sudo npm install -g pm2
node -v
```

## 2. Copy the project to the server (from your laptop, PowerShell)
```powershell
cd D:\workspace\worksapp-ai
ssh USER@SERVER "sudo mkdir -p /opt/worksapp-ai && sudo chown $(whoami) /opt/worksapp-ai"
scp -r src scripts deploy package.json package-lock.json .env.example USER@SERVER:/opt/worksapp-ai/
```

## 3. Install packages (server)
```bash
cd /opt/worksapp-ai
npm install --omit=dev
```

## 4. Create the settings file (server)
```bash
cd /opt/worksapp-ai
cp .env.example .env
sed -i "s|^AUTH_MODE=.*|AUTH_MODE=oauth|" .env
sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=https://$DOMAIN|" .env
sed -i "s|^STORE_SECRET=.*|STORE_SECRET=$(openssl rand -base64 36 | tr -d '=+/')|" .env
sed -i "s|^CONFIRM_SECRET=.*|CONFIRM_SECRET=$(openssl rand -base64 36 | tr -d '=+/')|" .env
chmod 600 .env
grep -E '^(WORKSAPP_BASE_URL|AUTH_MODE|PUBLIC_URL|PORT)=' .env
```
Optional for the pilot: set `ALLOWED_EMAILS=a@company.com,b@company.com` in `.env`.
Leave `WORKSAPP_EMAIL` / `WORKSAPP_PASSWORD` empty on the server.

## 5. Start it with PM2 (server)
```bash
cd /opt/worksapp-ai
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup        # run the command it prints, once
pm2 logs worksapp-ai --lines 5 --nostream
```
Expect `{"ok":true,"mode":"oauth"}`.

## 6. Nginx + HTTPS (server)
```bash
sudo cp /opt/worksapp-ai/deploy/nginx-worksapp-ai.conf /etc/nginx/sites-available/worksapp-ai
sudo sed -i "s/ai.example.com/$DOMAIN/g" /etc/nginx/sites-available/worksapp-ai
sudo ln -sf /etc/nginx/sites-available/worksapp-ai /etc/nginx/sites-enabled/worksapp-ai
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d $DOMAIN
curl -s https://$DOMAIN/.well-known/oauth-authorization-server
```
The last command should print JSON that starts with `{"issuer":"https://` + your domain.

## 7. Add it in Claude (each employee)
1. Claude (web or desktop): **Settings > Connectors > Add custom connector**
2. Name: `WorksApp`, URL: `https://<your domain>/mcp`, leave advanced settings empty, **Add**
3. Click **Connect**, sign in with your own WorksApp email and password
4. In a chat, ask: *"Use WorksApp: what's on my day today?"*

## Everyday commands (server)
```bash
pm2 logs worksapp-ai          # live log
pm2 restart worksapp-ai       # after changing .env or code
tail -f /opt/worksapp-ai/logs/audit-$(date +%F).jsonl   # who did what
```
To sign everyone out: `pm2 stop worksapp-ai && rm /opt/worksapp-ai/data/store.json && pm2 start worksapp-ai`.

## Updating the code later
On the server, as `appuser`:

```bash
cd /opt/worksapp-ai
git pull
npm ci --omit=dev
pm2 restart worksapp-ai
pm2 logs worksapp-ai --lines 5 --nostream
```

The branded cards are already built (`ui-dist/` is in git), so the server needs no build step.
If you change anything in `src/ui/`, run `npm run build:ui` on your laptop and commit `ui-dist/`.
After an update that adds tools, employees may need to start a new chat to see them.
