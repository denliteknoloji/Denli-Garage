// Hesaplamalar: masraf istatistikleri, yakıt tüketimi, bakım planı durumu, al-sat kârı.
// Saf fonksiyonlar; arayüzden bağımsız, test edilebilir.
import { daysUntil, fromISO, monthKey, toISO, todayISO } from './dates';
import type { Expense, ExpenseCategory, MaintenancePlan, Vehicle } from './types';

export interface MonthTotal {
  key: string; // "2026-11"
  total: number;
}

/** Son `months` ayın toplamları, eskiden yeniye; masrafı olmayan aylar 0 */
export function monthlyTotals(expenses: Expense[], months = 6, today = todayISO()): MonthTotal[] {
  const t = fromISO(today);
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) keys.push(monthKey(toISO(new Date(t.getFullYear(), t.getMonth() - i, 1))));
  const sums = new Map(keys.map((k) => [k, 0]));
  for (const e of expenses) {
    const k = monthKey(e.date);
    if (sums.has(k)) sums.set(k, sums.get(k)! + e.amount);
  }
  return keys.map((key) => ({ key, total: sums.get(key)! }));
}

/** Kategori toplamları, büyükten küçüğe */
export function categoryTotals(expenses: Expense[]): { category: ExpenseCategory; total: number; share: number }[] {
  const sums = new Map<ExpenseCategory, number>();
  for (const e of expenses) sums.set(e.category, (sums.get(e.category) ?? 0) + e.amount);
  const all = [...sums.values()].reduce((a, b) => a + b, 0);
  return [...sums.entries()]
    .map(([category, total]) => ({ category, total, share: all ? total / all : 0 }))
    .sort((a, b) => b.total - a.total);
}

/** Km başına maliyet: masraf kayıtlarındaki en düşük km ile güncel km arasındaki fark üzerinden.
 *  En az 100 km kayıt aralığı yoksa null. */
export function costPerKm(expenses: Expense[], currentOdo: number | null): number | null {
  const odos = expenses.map((e) => e.odometer).filter((n): n is number => n != null);
  if (currentOdo != null) odos.push(currentOdo);
  if (odos.length < 2) return null;
  const span = Math.max(...odos) - Math.min(...odos);
  if (span < 100) return null;
  return expenses.reduce((s, e) => s + e.amount, 0) / span;
}

/** Ortalama yakıt tüketimi (L/100 km), "depo doldur" yöntemi: km ve litresi girilmiş yakıt kayıtları.
 *  İlk kaydın litresi sayılmaz (o depo önceki yolu karşılar). En az 2 kayıt ve 50 km gerekir. */
export function fuelConsumption(expenses: Expense[]): number | null {
  const fills = expenses
    .filter((e) => e.category === 'Yakıt' && e.odometer != null && e.liters != null && e.liters > 0)
    .sort((a, b) => a.odometer! - b.odometer!);
  if (fills.length < 2) return null;
  const km = fills[fills.length - 1].odometer! - fills[0].odometer!;
  if (km < 50) return null;
  const liters = fills.slice(1).reduce((s, e) => s + e.liters!, 0);
  return (liters / km) * 100;
}

export function addMonths(iso: string, months: number): string {
  const d = fromISO(iso);
  const r = new Date(d.getFullYear(), d.getMonth() + months, 1);
  r.setDate(Math.min(d.getDate(), new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
  return toISO(r);
}

/** Planın süreye göre sonraki tarihi (süre kuralı ya da son tarih yoksa null) */
export function nextPlanDate(p: MaintenancePlan): string | null {
  return p.everyMonths && p.lastDate ? addMonths(p.lastDate, p.everyMonths) : null;
}

export interface PlanStatus {
  nextKm: number | null;
  kmLeft: number | null; // negatifse geçmiş
  nextDate: string | null;
  daysLeft: number | null;
  level: 'ok' | 'soon' | 'due' | 'unknown';
}

/** Hangisi önce gelirse (km ya da tarih) ona göre durum. "Yakın": 1.000 km / 30 gün (traktörde 50 saat). */
export function planStatus(p: MaintenancePlan, odometer: number | null, isTractor = false): PlanStatus {
  const nextKm = p.everyKm && p.lastKm != null ? p.lastKm + p.everyKm : null;
  const kmLeft = nextKm != null && odometer != null ? nextKm - odometer : null;
  const nextDate = nextPlanDate(p);
  const daysLeft = nextDate ? daysUntil(nextDate) : null;
  const soonKm = isTractor ? 50 : 1000;
  let level: PlanStatus['level'] = 'unknown';
  if (kmLeft != null || daysLeft != null) {
    if ((kmLeft != null && kmLeft <= 0) || (daysLeft != null && daysLeft <= 0)) level = 'due';
    else if ((kmLeft != null && kmLeft <= soonKm) || (daysLeft != null && daysLeft <= 30)) level = 'soon';
    else level = 'ok';
  }
  return { nextKm, kmLeft, nextDate, daysLeft, level };
}

export interface FlipSummary {
  purchase: number;
  costs: number; // alış tarihinden (satış tarihine kadar) masraflar
  sale: number | null;
  profit: number | null; // satış - alış - masraflar
  sold: boolean;
  days: number | null; // elde tutma süresi
}

/** Al-sat özeti: alış fiyatı girilmemişse null */
export function flipSummary(v: Vehicle, expenses: Expense[], today = todayISO()): FlipSummary | null {
  if (v.purchasePrice == null) return null;
  const from = v.purchaseDate ?? '0000-00-00';
  const to = v.soldDate ?? '9999-12-31';
  const costs = expenses.filter((e) => e.vehicleId === v.id && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);
  const sale = v.salePrice ?? null;
  const end = v.soldDate ?? today;
  const days = v.purchaseDate ? Math.max(0, Math.round((fromISO(end).getTime() - fromISO(v.purchaseDate).getTime()) / 86400000)) : null;
  return { purchase: v.purchasePrice, costs, sale, profit: sale != null ? sale - v.purchasePrice - costs : null, sold: Boolean(v.soldDate), days };
}
