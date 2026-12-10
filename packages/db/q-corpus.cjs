const { neon } = require('@neondatabase/serverless');
const sql = neon(process.env.DATABASE_URL);
sql`
  select id, title, left(description, 160) as desc_snip
  from listings
  where lower(coalesce(title,'') || ' ' || coalesce(description,'')) ~ '(as.is|for parts|doesn.t work|not working|needs|broken|repair|motor|electric|treadmill|appliance|tv |television|bike|bicycle|car |truck |mower|sewing|engine|battery|lamp|vacuum|microwave|heater|fan |pump|generator|drill|saw )'
  order by created_at desc
  limit 40
`.then(r => r.forEach(x => console.log(`${x.id} | ${x.title} | ${x.desc_snip?.replace(/\n/g,' ')}`)))
  .catch(e => { console.error('ERR', e.message); process.exit(1); });
