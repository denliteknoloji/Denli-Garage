import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseMoney, parseReceipt } from '../src/receipt.js';

test('para biçimleri', () => {
  assert.equal(parseMoney('1.234,56'), 1234.56);
  assert.equal(parseMoney('1234,56'), 1234.56);
  assert.equal(parseMoney('1,234.56'), 1234.56);
  assert.equal(parseMoney('*1.850,00'), 1850);
  assert.equal(parseMoney('850.00'), 850);
  assert.equal(parseMoney('abc'), null);
});

test('akaryakıt fişi', () => {
  const r = parseReceipt(`OPET PETROLCÜLÜK A.Ş.
ESKİŞEHİR ŞUBESİ
TARİH: 02.12.2026 SAAT: 18:42
KURŞUNSUZ 95
35,42 LT X 52,23
KDV %20 *308,30
TOPLAM *1.850,00
KREDİ KARTI *1.850,00`);
  assert.equal(r.amount, 1850);
  assert.equal(r.date, '2026-12-02');
  assert.equal(r.liters, 35.42);
  assert.equal(r.category, 'Yakıt');
  assert.equal(r.merchant, 'Opet');
});

test('servis faturası, toplam alt satırda, gelecek tarih yok sayılır', () => {
  const r = parseReceipt(`YILMAZ OTO SERVİS
01.01.2099
15.11.2026
Yağ değişimi
Filtre
GENEL TOPLAM
4.200,00`);
  assert.equal(r.amount, 4200);
  assert.equal(r.date, '2026-11-15');
  assert.equal(r.category, 'Bakım');
});

test('tanınmayan fiş', () => {
  const r = parseReceipt('bulanık yazı');
  assert.equal(r.amount, null);
  assert.equal(r.date, null);
  assert.equal(r.category, 'Diğer');
});

test('OCR gürültüsü: bozuk ayraç ve kart satırı', () => {
  const r = parseReceipt('OPET\nKDV “20 *308,30\nTOPLAM *1.,850,00\nKREDİ KARTI *1.850,00');
  assert.equal(r.amount, 1850);
});

test('bozuk OCR satırı işletme adı olarak alınmaz', () => {
  const r = parseReceipt('Mu | | İl yplir v\n12.11.2026\nTOPLAM *190,80');
  assert.equal(r.merchant, null);
  assert.equal(r.amount, 190.8);
  assert.equal(parseReceipt('KARDEŞLER OTO YIKAMA\nTOPLAM 250,00').merchant, 'KARDEŞLER OTO YIKAMA');
  assert.equal(parseReceipt('xx\nSHEL L PETROL\nSHELL\nTOPLAM 1.250,00').merchant, 'Shell');
});
