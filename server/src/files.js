// Belge fotoğrafları: kullanıcı başına klasörde JPEG olarak saklanır. Konum bilgisi (EXIF) silinir.
import { mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { q } from './db.js';

export const FILES_DIR = process.env.FILES_DIR ?? '/data/files';
export const FREE_PHOTO_LIMIT = 3;

const pathFor = (userId, id) => join(FILES_DIR, userId, `${id}.jpg`);

export async function saveImage(userId, buffer, kind = 'doc') {
  const { default: sharp } = await import('sharp');
  // rotate(): EXIF yönünü uygular; sharp çıktıya EXIF/GPS yazmaz.
  const jpg = await sharp(buffer).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  const { rows } = await q('INSERT INTO files (user_id, kind, size) VALUES ($1, $2, $3) RETURNING id', [userId, kind, jpg.length]);
  const id = rows[0].id;
  await mkdir(join(FILES_DIR, userId), { recursive: true });
  await writeFile(pathFor(userId, id), jpg);
  return id;
}

export async function readImage(userId, id) {
  const { rows } = await q('SELECT 1 FROM files WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!rows[0]) return null;
  return readFile(pathFor(userId, id)).catch(() => null);
}

export async function deleteImage(userId, id) {
  const { rows } = await q('DELETE FROM files WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
  if (rows[0]) await unlink(pathFor(userId, id)).catch(() => {});
  return !!rows[0];
}

export async function countImages(userId) {
  const { rows } = await q('SELECT count(*)::int AS n FROM files WHERE user_id = $1', [userId]);
  return rows[0].n;
}

/** Hesap silinince tüm fotoğrafları diskten kaldırır (veritabanı kayıtları CASCADE ile gider). */
export async function removeUserFiles(userId) {
  await rm(join(FILES_DIR, userId), { recursive: true, force: true });
}
