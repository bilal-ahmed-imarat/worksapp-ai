# WorksApp gateway v0.7.0: ship steps

Not deployed yet. No new settings needed.

1. Unzip worksapp-gateway-v0.7.zip over D:\workspace\worksapp-ai (replace files when asked).
2. In that folder:
   git add -A
   git commit -m "v0.7.0: reports and inventory (performance, units by budget, pipeline, overdue, week, bookings, rebates, lead profile)"
   git push
3. On the server:
   ssh -p 6062 superadmin@115.186.173.202
   sudo -iu appuser
   cd /opt/worksapp-ai && git pull && npm ci --omit=dev && pm2 restart worksapp-gateway
4. Check: curl -s https://ai.worksapp.com.pk/health   (shows "version":"0.7.0")
5. In Claude start a NEW chat (no reconnect needed) and try, signed in as an Advisor:
   - "How am I doing this month?"
   - "please share the available inventories of around 1 cr"
   - "Show my pipeline"
   - "What am I behind on?"
   - "How was my week?"
   - "What did I book this month?"
   - "Status of my rebates"
   - "Tell me about <one of your leads>"
   - "Export my bookings to Excel"   (must be refused)

Roll back: git revert HEAD && git push, then step 3 again.
