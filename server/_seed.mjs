process.env.DATABASE_URL = 'postgres://postgres@127.0.0.1:5544/postgres';
process.env.ADMIN_HOST = 'localhost';
process.env.ADMIN_EMAIL = 'admin@test.dev';
const { hashPassword } = await import('/home/claude/denli-garage/server/src/security.js');
process.env.ADMIN_PASSWORD_HASH = await hashPassword('admin-sifre-123456');
const { pool, migrate } = await import('/home/claude/denli-garage/server/src/db.js');
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await migrate();
const brands = [['Fiat','Egea'],['Renault','Clio'],['Toyota','Corolla'],['Honda','PCX'],['New Holland','TD75'],['Volkswagen','Passat']];
const names = ['Ali Yılmaz','Ayşe Demir','Mehmet Kaya','Zeynep Çelik','Emre Şahin','Elif Arslan','Can Doğan','Selin Koç'];
for (let i = 0; i < 24; i++) {
  const n = names[i % names.length];
  const { rows } = await pool.query(`INSERT INTO users (email, name, password_hash, google_sub, apple_sub, plus_until, plus_source, created_at, last_seen_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7, now() - make_interval(days => $8), now() - make_interval(hours => $9)) RETURNING id`,
    [`uye${i}@ornek.com`, n, i%3===0?'x':null, i%3===1?`g${i}`:null, i%3===2?`a${i}`:null, i%4===0? new Date(Date.now()+ (i===4?3:60)*86400000):null, i%4===0?'admin':null, (i*1.3|0)%30, i*7]);
  const b = brands[i % brands.length];
  const type = b[0]==='Honda'?'motosiklet':b[0]==='New Holland'?'traktor':'otomobil';
  await pool.query('INSERT INTO user_data (user_id, data) VALUES ($1,$2)', [rows[0].id, { vehicles: [{ id:'v', type, brand:b[0], model:b[1], year: 2019, plate: type==='traktor'?'':'26 ADG '+(10+i), odometer: 40000+i*1000 }], expenses: Array.from({length: i%5}, (_,k)=>({id:'e'+k, amount: 1500, category:'Yakıt', date:'2026-11-0'+(k+1)})), docs: [], plans: [] }]);
  await pool.query('INSERT INTO sessions (token_hash, user_id, platform) VALUES ($1,$2,$3)', [Buffer.from('t'+i), rows[0].id, i%2?'ios':'android']);
}
await pool.query(`INSERT INTO announcements (title, body, target) VALUES ('Kış lastiği zamanı', 'Kış lastiklerini taktırdın mı? Masrafını eklemeyi unutma.', 'all')`);
await pool.query(`INSERT INTO notifications (title, body, target, sent, failed) VALUES ('Muayene haftası', 'Muayenesi yaklaşan araçlar için hatırlatma.', 'all', 18, 1)`);
await pool.query(`INSERT INTO admin_log (action, detail) VALUES ('notify', 'Muayene haftası → all (18/19)')`);
const { app } = await import('/home/claude/denli-garage/server/src/index.js');
const { serve } = await import('@hono/node-server');
serve({ fetch: app.fetch, port: 3999 }, () => console.log('up'));
