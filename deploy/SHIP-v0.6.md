# WorksApp gateway v0.6.0: ship steps

Not deployed yet. Run these when you are ready.

1. Unzip worksapp-gateway-v0.6.zip over D:\workspace\worksapp-ai (replace files when asked).
2. In that folder:
   git add -A
   git commit -m "v0.6.0: upcoming meetings/calls, picker, default responses, WorksApp title, faster reads"
   git push
3. On the server:
   ssh -p 6062 superadmin@115.186.173.202
   sudo -iu appuser
   cd /opt/worksapp-ai && git pull && npm ci --omit=dev && pm2 restart worksapp-gateway
4. Check: curl -s https://ai.worksapp.com.pk/health   (shows "version":"0.6.0")
5. Optional .env additions (defaults are fine): READ_CACHE_SEC=30, OPEN_LIMIT_PER_MIN=30
6. In Claude: Settings > Connectors, rename "Worksapp MCP" to "WorksApp". No reconnect needed. Start a NEW chat.
7. Test prompts:
   - "list my upcoming meetings"
   - "my calls this week"
   - "meeting with abdullah tomorrow at 4pm"  (picker, then preview, then "Yes, save it")
   - "my day"

Roll back: git revert HEAD && git push, then step 3 again.
