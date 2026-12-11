# WorksApp gateway v0.9.0: ship steps (team analytics + data for custom dashboards)

Not deployed yet. v0.9 includes everything in v0.8, so ship this one only.
New optional setting: MAX_DATA_ROWS_PER_DAY (default 1000 raw rows per employee per day).

1. Unzip worksapp-gateway-v0.9.zip over D:\workspace\worksapp-ai (replace files when asked).
2. Delete the old card file: D:\workspace\worksapp-ai\ui-dist\report-126c1066a4.html
3. In that folder:
   git add -A
   git commit -m "v0.9.0: team analytics for managers + report_data for custom dashboards"
   git push
4. On the server:
   ssh -p 6062 superadmin@115.186.173.202
   sudo -iu appuser
   cd /opt/worksapp-ai && git pull && npm ci --omit=dev && pm2 restart worksapp-gateway
5. Check: curl -s https://ai.worksapp.com.pk/health   (shows "version":"0.9.0")
6. In Claude start a NEW chat and try:
   As a Branch Manager or Super Admin:
   - "Give me the November and December performance of the top 10 advisors"
   - "Show the next 10" / "Rank my advisors by P1" / "How is <advisor name> doing?"
   - "How is my team doing this month?"   (Super Admin only today; about 30 s the first time)
   - "Build me a dashboard of cleared amount and P1 by region for October to December"
   As an Advisor:
   - "Make a dashboard of my bookings by project and by week this month"
   - "Chart my meetings and calls per day this week"
   - "Top 10 advisors"   (must answer with own figures only)
   Anyone:
   - "Put that data in an Excel file"   (must be refused)

Limits: up to 3 months per answer; totals and groups are unlimited; raw rows are at most 200 per
answer and 1000 per employee per day; no phone, CNIC or email ever leaves the gateway.

Roll back: git revert HEAD && git push, then step 4 again.
