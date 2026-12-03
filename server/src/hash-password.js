// Admin şifresi için karma üretir: node src/hash-password.js 'şifre'
import { hashPassword } from './security.js';

const pw = process.argv[2];
if (!pw || pw.length < 12) {
  console.error('Kullanım: node src/hash-password.js "en-az-12-karakterli-şifre"');
  process.exit(1);
}
console.log(await hashPassword(pw));
