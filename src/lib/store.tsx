// Uygulama verisi: cihazda saklanan tek bir durum nesnesi.
// Hesaplı kullanımda sync.tsx bu durumu sunucuyla eşitler.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { daysUntil, nextMTVDeadline } from './dates';
import { sampleState } from './demo';
import { uid } from './format';
import { clearRaw, demoExpiresAt, loadRaw, saveRaw } from './storage';
import { nextPlanDate } from './insights';
import type { AppState, Expense, MaintenancePlan, Vehicle, VehicleDoc } from './types';

const KEY = 'denli-garage:v1';

const EMPTY: AppState = { version: 1, onboarded: false, vehicles: [], expenses: [], docs: [], plans: [] };

export function normalize(parsed: Partial<AppState> | null | undefined): AppState {
  if (!parsed || typeof parsed !== 'object') return EMPTY;
  return {
    version: 1,
    onboarded: Boolean(parsed.onboarded),
    vehicles: Array.isArray(parsed.vehicles) ? parsed.vehicles : [],
    expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
    docs: Array.isArray(parsed.docs) ? parsed.docs : [],
    plans: Array.isArray(parsed.plans) ? parsed.plans : [],
  };
}

function load(): AppState {
  const raw = loadRaw(KEY);
  if (!raw) return EMPTY;
  try {
    return normalize(JSON.parse(raw));
  } catch {
    return EMPTY;
  }
}

/** İki cihazın verisini birleştirir: kimliği aynı kayıtta yerel sürüm kazanır, yalnız bir tarafta olan kayıtlar korunur.
 *  shortcut: başka cihazda silinen kayıt geri gelebilir; silme kaydı (tombstone) gerekirse eklenir. */
export function mergeState(remote: AppState, local: AppState): AppState {
  const byId = <T extends { id: string }>(a: T[], b: T[]) => {
    const map = new Map(a.map((x) => [x.id, x]));
    for (const x of b) map.set(x.id, x);
    return [...map.values()];
  };
  return {
    version: 1,
    onboarded: remote.onboarded || local.onboarded,
    vehicles: byId(remote.vehicles, local.vehicles),
    expenses: byId(remote.expenses, local.expenses),
    docs: byId(remote.docs, local.docs),
    plans: byId(remote.plans, local.plans),
  };
}

export type NewVehicle = Omit<Vehicle, 'id' | 'createdAt'>;
export type NewExpense = Omit<Expense, 'id'>;
export type NewDoc = Omit<VehicleDoc, 'id'>;
export type NewPlan = Omit<MaintenancePlan, 'id'>;

interface Store {
  state: AppState;
  finishOnboarding: () => void;
  addVehicle: (v: NewVehicle) => Vehicle;
  updateVehicle: (id: string, patch: Partial<NewVehicle>) => void;
  removeVehicle: (id: string) => void;
  addExpense: (e: NewExpense) => void;
  updateExpense: (id: string, patch: Partial<NewExpense>) => void;
  removeExpense: (id: string) => void;
  addDoc: (d: NewDoc) => void;
  removeDoc: (id: string) => void;
  addPlan: (p: NewPlan) => void;
  updatePlan: (id: string, patch: Partial<NewPlan>) => void;
  removePlan: (id: string) => void;
  resetAll: () => void;
  /** Web deneme sürümü: örnek garajı yükler */
  loadSample: () => void;
  /** Web deneme sürümü: verileri silip hoş geldin ekranına döner */
  clearDemo: () => void;
  /** Senkron: sunucudan gelen veriyle değiştirir */
  replaceState: (s: AppState) => void;
  /** Çıkışta: bu telefondaki tüm veriyi siler */
  wipe: () => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(load);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    saveRaw(KEY, JSON.stringify(state));
  }, [state]);

  const finishOnboarding = useCallback(() => setState((s) => ({ ...s, onboarded: true })), []);

  const addVehicle = useCallback((v: NewVehicle) => {
    const vehicle: Vehicle = { ...v, id: uid(), createdAt: new Date().toISOString() };
    setState((s) => ({ ...s, vehicles: [...s.vehicles, vehicle] }));
    return vehicle;
  }, []);

  const updateVehicle = useCallback((id: string, patch: Partial<NewVehicle>) => {
    setState((s) => ({ ...s, vehicles: s.vehicles.map((v) => (v.id === id ? { ...v, ...patch } : v)) }));
  }, []);

  const removeVehicle = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      vehicles: s.vehicles.filter((v) => v.id !== id),
      expenses: s.expenses.filter((e) => e.vehicleId !== id),
      docs: s.docs.filter((d) => d.vehicleId !== id),
      plans: s.plans.filter((p) => p.vehicleId !== id),
    }));
  }, []);

  const addExpense = useCallback((e: NewExpense) => {
    setState((s) => ({ ...s, expenses: [{ ...e, id: uid() }, ...s.expenses] }));
  }, []);

  const updateExpense = useCallback((id: string, patch: Partial<NewExpense>) => {
    setState((s) => ({ ...s, expenses: s.expenses.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  }, []);

  const removeExpense = useCallback((id: string) => {
    setState((s) => ({ ...s, expenses: s.expenses.filter((e) => e.id !== id) }));
  }, []);

  const addDoc = useCallback((d: NewDoc) => {
    setState((s) => ({ ...s, docs: [...s.docs, { ...d, id: uid() }] }));
  }, []);

  const removeDoc = useCallback((id: string) => {
    setState((s) => ({ ...s, docs: s.docs.filter((d) => d.id !== id) }));
  }, []);

  const addPlan = useCallback((p: NewPlan) => {
    setState((s) => ({ ...s, plans: [...s.plans, { ...p, id: uid() }] }));
  }, []);

  const updatePlan = useCallback((id: string, patch: Partial<NewPlan>) => {
    setState((s) => ({ ...s, plans: s.plans.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  }, []);

  const removePlan = useCallback((id: string) => {
    setState((s) => ({ ...s, plans: s.plans.filter((p) => p.id !== id) }));
  }, []);

  const resetAll = useCallback(() => setState({ ...EMPTY, onboarded: true }), []);

  const loadSample = useCallback(() => setState(sampleState()), []);

  const clearDemo = useCallback(() => {
    clearRaw(KEY);
    first.current = true; // boş durumu yeniden kaydetme; süre bir sonraki denemede baştan başlar
    setState(EMPTY);
  }, []);

  const replaceState = useCallback((s: AppState) => setState(normalize(s)), []);

  const wipe = useCallback(() => {
    clearRaw(KEY);
    setState(EMPTY);
  }, []);

  const value = useMemo<Store>(
    () => ({
      state,
      finishOnboarding,
      addVehicle,
      updateVehicle,
      removeVehicle,
      addExpense,
      updateExpense,
      removeExpense,
      addDoc,
      removeDoc,
      addPlan,
      updatePlan,
      removePlan,
      resetAll,
      loadSample,
      clearDemo,
      replaceState,
      wipe,
    }),
    [state, finishOnboarding, addVehicle, updateVehicle, removeVehicle, addExpense, updateExpense, removeExpense, addDoc, removeDoc, addPlan, updatePlan, removePlan, resetAll, loadSample, clearDemo, replaceState, wipe],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

/** Web deneme sürümünde verilerin silineceği zaman (ms) */
export function demoExpiry(): number | null {
  return demoExpiresAt(KEY);
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore, StoreProvider içinde kullanılmalı');
  return ctx;
}

export interface Reminder {
  key: string;
  vehicleId: string;
  title: string;
  date: string; // ISO
  days: number;
}

/** Bir aracın tüm hatırlatmaları (bakım planlarının tarihleri dahil), en yakın tarih önce */
export function remindersFor(v: Vehicle, plans: MaintenancePlan[] = []): Reminder[] {
  const list: Reminder[] = [];
  const push = (key: string, title: string, date: string | null) => {
    if (date) list.push({ key: `${v.id}:${key}`, vehicleId: v.id, title, date, days: daysUntil(date) });
  };
  push('muayene', 'Muayene', v.inspectionDate);
  push('sigorta', 'Trafik sigortası', v.insuranceEnd);
  push('kasko', 'Kasko', v.cascoEnd);
  if (!v.soldDate && (v.type !== 'traktor' || v.plate)) push('mtv', 'MTV taksidi', nextMTVDeadline());
  for (const p of plans) if (p.vehicleId === v.id) push(`plan-${p.id}`, p.title, nextPlanDate(p));
  return list.sort((a, b) => a.days - b.days);
}
