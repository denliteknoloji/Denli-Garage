// Araç geçmişi raporu: bakım ve masraf kayıtlarından PDF üretip paylaşır (satışta alıcıya göstermek için).
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { TYPE_LABEL, odometerUnit } from './catalog';
import { formatTR, todayISO } from './dates';
import { formatNumber, formatTL } from './format';
import { planStatus } from './insights';
import type { AppState, Expense, Vehicle } from './types';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function reportHtml(v: Vehicle, state: AppState, withPrices: boolean): string {
  const unit = odometerUnit(v.type);
  const expenses = state.expenses.filter((e) => e.vehicleId === v.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const service = expenses.filter((e) => ['Bakım', 'Lastik', 'Muayene'].includes(e.category));
  const plans = state.plans.filter((p) => p.vehicleId === v.id);
  const docs = state.docs.filter((d) => d.vehicleId === v.id);
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const name = esc([v.brand, v.model, v.year ?? ''].join(' ').trim());

  const info: [string, string][] = [
    ['Tür', TYPE_LABEL[v.type]],
    ['Marka / model', `${v.brand} ${v.model}`],
    ['Model yılı', v.year ? String(v.year) : ''],
    ['Yakıt', v.fuel ?? ''],
    ['Vites', v.gear ?? ''],
    ['Plaka', v.plate],
    [v.type === 'traktor' ? 'Motor saati' : 'Kilometre', v.odometer != null ? `${formatNumber(v.odometer)} ${unit}` : ''],
    ['Sonraki muayene', formatTR(v.inspectionDate)],
  ].filter(([, val]) => val) as [string, string][];

  const rows = (list: Expense[]) =>
    list
      .map(
        (e) =>
          `<tr><td>${formatTR(e.date)}</td><td>${esc(e.category)}</td><td>${e.odometer != null ? formatNumber(e.odometer) : ''}</td><td>${esc(e.note)}</td>${
            withPrices ? `<td class="r">${formatTL(e.amount)}</td>` : ''
          }</tr>`,
      )
      .join('');
  const head = `<tr><th>Tarih</th><th>Tür</th><th>${unit}</th><th>Not</th>${withPrices ? '<th class="r">Tutar</th>' : ''}</tr>`;

  const planTable = plans.length
    ? `<h2>Periyodik bakım</h2><table><tr><th>Bakım</th><th>Son yapıldığı</th><th>Sıradaki</th></tr>${plans
        .map((p) => {
          const st = planStatus(p, v.odometer, v.type === 'traktor');
          const last = [p.lastKm != null ? `${formatNumber(p.lastKm)} ${unit}` : '', formatTR(p.lastDate)].filter(Boolean).join(' · ') || '—';
          const next = [st.nextKm != null ? `${formatNumber(st.nextKm)} ${unit}` : '', formatTR(st.nextDate)].filter(Boolean).join(' · ') || '—';
          return `<tr><td>${esc(p.title)}</td><td>${last}</td><td>${next}</td></tr>`;
        })
        .join('')}</table>`
    : '';

  const docTable = docs.length
    ? `<h2>Belgeler</h2><table><tr><th>Belge</th><th>Geçerlilik</th></tr>${docs
        .map((d) => `<tr><td>${esc(d.type)}</td><td>${d.endDate ? formatTR(d.endDate) : '—'}</td></tr>`)
        .join('')}</table>`
    : '';

  const allTable = withPrices
    ? `<h2>Tüm masraflar (${expenses.length}) · Toplam ${formatTL(total)}</h2>${expenses.length ? `<table>${head}${rows(expenses)}</table>` : ''}`
    : '';

  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><style>
  @page { margin: 18mm 14mm; }
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #10261E; font-size: 11pt; }
  .top { display:flex; justify-content:space-between; align-items:flex-end; border-bottom: 3px solid #E8B931; padding-bottom: 10px; }
  .brand { font-weight: 700; color: #0F3D2E; font-size: 12pt; }
  h1 { margin: 6px 0 0; font-size: 22pt; letter-spacing: -0.5px; }
  h2 { font-size: 13pt; margin: 22px 0 8px; color: #0F3D2E; }
  .muted { color: #5D6B64; font-size: 9.5pt; }
  table { width: 100%; border-collapse: collapse; }
  td, th { text-align: left; padding: 6px 8px; border-bottom: 1px solid #E3DFD3; vertical-align: top; }
  th { font-size: 9pt; color: #5D6B64; font-weight: 600; }
  .r { text-align: right; white-space: nowrap; }
  .info td:first-child { color: #5D6B64; width: 38%; }
  .plate { display:inline-block; border: 2px solid #10261E; border-radius: 4px; padding: 2px 8px; font-weight: 700; letter-spacing: 1px; }
  .note { margin-top: 28px; padding: 10px 12px; background: #F4F1E8; border-radius: 8px; font-size: 9pt; color: #5D6B64; }
  </style></head><body>
  <div class="top"><div><div class="brand">Denli Garage · Araç geçmişi</div><h1>${name}</h1></div>
  <div class="r">${v.plate ? `<span class="plate">${esc(v.plate)}</span><br>` : ''}<span class="muted">Rapor tarihi ${formatTR(todayISO())}</span></div></div>
  <h2>Araç bilgileri</h2>
  <table class="info">${info.map(([k, val]) => `<tr><td>${k}</td><td>${esc(val)}</td></tr>`).join('')}</table>
  ${planTable}
  <h2>Bakım, lastik ve muayene kayıtları (${service.length})</h2>
  ${service.length ? `<table>${head}${rows(service)}</table>` : '<p class="muted">Kayıt yok.</p>'}
  ${docTable}
  ${allTable}
  <div class="note">Bu rapor araç sahibinin Denli Garage uygulamasına girdiği kayıtlardan oluşturulmuştur. Kayıtlar resmi bir kurum tarafından doğrulanmamıştır; satın almadan önce ekspertiz ve resmi sorgulama yaptırmanız önerilir.</div>
  </body></html>`;
}

/** PDF'i oluşturup paylaşım menüsünü açar */
export async function shareReport(v: Vehicle, state: AppState, withPrices: boolean): Promise<void> {
  const html = reportHtml(v, state, withPrices);
  if (Platform.OS === 'web') return Print.printAsync({ html }); // tarayıcıda yazdır / PDF olarak kaydet
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Araç geçmişi raporu' });
  } else {
    await Print.printAsync({ uri });
  }
}
