// Fiş okutma: fotoğraf sunucuda (Türkiye) metne çevrilir, tutar/tarih/litre/kategori çıkarılır. Fotoğraf saklanmaz.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

let workerPromise = null;
async function worker() {
  if (!workerPromise) {
    const { createWorker } = await import('tesseract.js');
    const langPath = join(dirname(require.resolve('@tesseract.js-data/tur/package.json')), '4.0.0_best_int');
    workerPromise = createWorker('tur', 1, { langPath, cacheMethod: 'none', gzip: true });
  }
  return workerPromise;
}

/** Testlerde ve kapanışta OCR işçisini durdurur. */
export async function closeOcr() {
  if (workerPromise) await (await workerPromise).terminate();
  workerPromise = null;
}

export async function ocr(buffer) {
  const { default: sharp } = await import('sharp');
  // Gri ton, büyüt, keskinleştir: termal fişlerde tanımayı belirgin artırır.
  const img = await sharp(buffer).rotate().resize({ width: 1600 }).grayscale().normalize().sharpen().png().toBuffer();
  const w = await worker();
  const { data } = await w.recognize(img);
  return data.text ?? '';
}

const upper = (s) => s.toLocaleUpperCase('tr-TR');

/** "1.234,56" / "1234,56" / "1,234.56" / "*1.850,00" → sayı */
export function parseMoney(raw) {
  let s = String(raw).replace(/[^\d.,]/g, '');
  if (!s) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    const thousands = dec === '.' ? ',' : '.';
    s = s.split(thousands).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (lastDot >= 0 && s.length - lastDot - 1 !== 2) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const MONEY_RE = /(\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+[.,]\d{2})(?!\d)/g;

const CATEGORY_RULES = [
  ['Yakıt', /OPET|SHELL|PETROL OF|\bBP\b|TOTAL|AYTEM[İI]Z|LUKOIL|AKARYAKIT|BENZ[İI]N|MOTOR[İI]N|D[İI]ZEL|\bLPG\b|KURŞUNSUZ|KURSUNSUZ|AUTOGAS|M[İI]LANGAZ|AYGAZ/],
  ['Yıkama', /YIKAMA|OTO KUAF[ÖO]R/],
  ['Otopark ve yol', /OTOPARK|\bHGS\b|\bOGS\b|K[ÖO]PR[ÜU]|OTOYOL|GE[ÇC][İI]Ş [ÜU]CRET/],
  ['Lastik', /LAST[İI]K/],
  ['Sigorta', /S[İI]GORTA|POL[İI][ÇC]E/],
  ['Muayene', /MUAYENE|T[ÜU]VT[ÜU]RK/],
  ['Bakım', /SERV[İI]S|BAKIM|YA[ĞG] DE[ĞG]|F[İI]LTRE|AK[ÜU]|BALATA|YEDEK PAR[ÇC]A|OTO SANAY/],
];

// Bilinen akaryakıt istasyonları, servisler ve marketler: OCR bozuk okusa da gövdede bir kez geçmesi yeter.
const BRANDS = [
  [/\bOPET\b/, 'Opet'],
  [/\bSHELL\b/, 'Shell'],
  [/\bBP\b|BRITISH\s*PETROL/, 'BP'],
  [/PETROL\s*OF[İI]S[İI]/, 'Petrol Ofisi'],
  [/TOTAL\s*ENERG|\bTOTAL\b/, 'TotalEnergies'],
  [/AYTEM[İI]Z/, 'Aytemiz'],
  [/LUKO[İI]L/, 'Lukoil'],
  [/\bTP\b.*PETROL|TÜRK[İI]YE\s*PETROL/, 'TP'],
  [/ALPET/, 'Alpet'],
  [/MOIL\b/, 'Moil'],
  [/SUNPET/, 'Sunpet'],
  [/KADOOIL|KADOİL/, 'Kadoil'],
  [/M[İI]GROS/, 'Migros'],
  [/CARREFOUR/, 'CarrefourSA'],
  [/\bA101\b/, 'A101'],
  [/\bB[İI]M\b/, 'BİM'],
  [/\bŞOK\b/, 'ŞOK'],
  [/[İI]SPARK|ISPARK/, 'İSPARK'],
  [/OTOYOL|KGM|HGS\b/, 'Otoyol / köprü'],
  [/PET[ROL]*\s*L[İI]MAN/, 'Petrol Limanı'],
];

/** Fişten okunaklı işletme adı: önce bilinen marka, yoksa ilk satırlardan temiz görünen bir satır; emin değilse null. */
function findMerchant(all, lines) {
  for (const [re, name] of BRANDS) if (re.test(all)) return name;
  for (const raw of lines.slice(0, 6)) {
    const l = raw.replace(/\s+/g, ' ').trim();
    const chars = l.replace(/\s/g, '');
    const letters = (chars.match(/[A-Za-zÇĞİÖŞÜçğıöşü]/g) ?? []).length;
    const words = l.split(' ').filter((w) => /^[A-Za-zÇĞİÖŞÜçğıöşü.&-]{3,}$/.test(w));
    // Bozuk OCR satırları (|, tek harfler, sembol yığını) not alanına girmesin
    if (chars.length >= 4 && letters / chars.length >= 0.8 && words.length >= 1 && words.join('').length >= 5 && !/[|_~^*#@]/.test(l)) {
      return l.slice(0, 40);
    }
  }
  return null;
}

export function parseReceipt(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // OCR gürültüsü: "1.,850,00" → "1.850,00", "1 850,00" → "1850,00"
  const U = lines.map((l) => upper(l).replace(/(\d)[.,]{2,}(\d)/g, '$1.$2').replace(/(\d) (\d{3}[.,]\d{2})(?!\d)/g, '$1$2'));
  const all = U.join('\n');

  // Tutar: "TOPLAM" satırları öncelikli (KDV toplamı hariç), yoksa yıldızlı en büyük tutar.
  let amount = null;
  const totals = [];
  U.forEach((l, i) => {
    if (/TOPLAM|TUTAR|[ÖO]DENECEK|GENEL TOP|KRED[İI] KART|NAK[İI]T|BANKA KART/.test(l) && !/KDV|TOPKDV|VERG[İI]/.test(l)) {
      const own = [...l.matchAll(MONEY_RE)].map((m) => parseMoney(m[1])).filter(Boolean);
      const nextLine = own.length ? [] : [...(U[i + 1] ?? '').matchAll(MONEY_RE)].map((m) => parseMoney(m[1])).filter(Boolean);
      const nums = own.length ? own : nextLine;
      if (nums.length) totals.push(nums[nums.length - 1]);
    }
  });
  if (totals.length) amount = Math.max(...totals);
  else {
    const starred = [...all.matchAll(/\*\s?(\d[\d.,]*[.,]\d{2})(?!\d)/g)].map((m) => parseMoney(m[1])).filter(Boolean);
    if (starred.length) amount = Math.max(...starred);
  }

  // Tarih: GG.AA.YYYY, bugünden ileri olamaz.
  let date = null;
  const today = new Date();
  for (const m of all.matchAll(/\b(\d{2})[./-](\d{2})[./-](\d{4}|\d{2})\b/g)) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    const dt = new Date(y, mo - 1, d);
    if (dt.getMonth() === mo - 1 && dt.getDate() === d && y > 2000 && dt <= today) {
      date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      break;
    }
  }

  const litreMatch = all.match(/(\d+[.,]\d{1,3})\s*(?:LT\b|L[İI]TRE|L\s*[X*])/);
  let liters = null;
  if (litreMatch) {
    const v = Number(litreMatch[1].replace(',', '.'));
    if (Number.isFinite(v) && v > 0 && v < 2000) liters = Math.round(v * 100) / 100;
  }

  let category = 'Diğer';
  for (const [cat, re] of CATEGORY_RULES) {
    if (re.test(all)) {
      category = cat;
      break;
    }
  }

  const merchant = findMerchant(all, lines);
  return { amount, date, liters, category, merchant };
}
