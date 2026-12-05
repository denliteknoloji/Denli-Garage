// Postgres bağlantısı ve şema kurulumu.
import { readFileSync } from 'node:fs';
import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

export const q = (text, params) => pool.query(text, params);

// Sistem kaydı (admin panel > Kayıtlar). Hata olursa asıl işlemi durdurmaz.
export const audit = (action, detail = '', userId = null) =>
  q('INSERT INTO admin_log (action, detail, user_id) VALUES ($1, $2, $3)', [action, String(detail).slice(0, 300), userId]).catch(() => {});

export async function migrate() {
  const sql = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
