// Bildirimler: admin panelden gelen anlık bildirimler (push) ve telefonda kurulan tarih hatırlatmaları.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { request } from './api';
import { useAuth } from './auth';
import { formatTR } from './dates';
import { IS_DEMO } from './demo';
import { loadRaw, saveRaw } from './storage';
import { remindersFor, useStore } from './store';
import type { MaintenancePlan, Vehicle } from './types';

const PUSH_KEY = 'denli-garage:push-token';
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

if (!IS_DEMO) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

async function ensurePermission(ask: boolean): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Hatırlatmalar',
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#E8B931',
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !ask) return current.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function registerPush() {
  if (!(await ensurePermission(true))) return; // izin, telefon içi hatırlatmalar için de gerekli
  if (!Device.isDevice || !projectId) return; // simülatörde ve EAS projesi bağlanmadan push token alınamaz
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await request('/push-token', { method: 'POST', body: { token, platform: Platform.OS } });
  saveRaw(PUSH_KEY, token);
}

export async function unregisterPush() {
  const token = loadRaw(PUSH_KEY);
  if (!token) return;
  await request('/push-token', { method: 'DELETE', body: { token } }).catch(() => {});
  saveRaw(PUSH_KEY, '');
}

const OFFSETS = [7, 1, 0]; // gün kala

/** Tüm hatırlatmaları yeniden kurar: 7 gün kala, 1 gün kala ve günü geldiğinde saat 10:00'da. */
async function scheduleReminders(vehicles: Vehicle[], plans: MaintenancePlan[]) {
  if (!(await ensurePermission(false))) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  const items: { date: Date; title: string; body: string }[] = [];
  for (const v of vehicles) {
    const name = v.nickname || [v.brand, v.model].filter(Boolean).join(' ') || v.plate || 'Aracın';
    for (const r of remindersFor(v, plans)) {
      for (const off of OFFSETS) {
        if (r.days < off) continue;
        const [y, m, d] = r.date.split('-').map(Number);
        const at = new Date(y, m - 1, d - off, 10, 0, 0);
        if (at.getTime() <= Date.now()) continue;
        const when = off === 0 ? 'bugün' : off === 1 ? 'yarın' : `${off} gün sonra`;
        items.push({ date: at, title: `${r.title} ${when}`, body: `${name} · ${formatTR(r.date)}` });
      }
    }
  }
  // iOS en fazla 64 bekleyen bildirim tutar; en yakın 60'ı kurulur.
  items.sort((a, b) => a.date.getTime() - b.date.getTime());
  for (const it of items.slice(0, 60)) {
    await Notifications.scheduleNotificationAsync({
      content: { title: it.title, body: it.body, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: it.date, channelId: 'default' },
    });
  }
}

/** Giriş yapınca push için izin ister; araç tarihleri değişince hatırlatmaları yeniler. */
export function Notifier() {
  const { user } = useAuth();
  const { state } = useStore();

  useEffect(() => {
    if (IS_DEMO || !user) return;
    registerPush()
      .catch((e) => console.warn('push kaydı', e?.message))
      .finally(() => scheduleReminders(state.vehicles, state.plans).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const key = JSON.stringify([
    state.vehicles.map((v) => [v.id, v.nickname, v.brand, v.model, v.plate, v.type, v.inspectionDate, v.insuranceEnd, v.cascoEnd, v.soldDate]),
    state.plans.map((p) => [p.id, p.title, p.everyMonths, p.lastDate]),
  ]);
  useEffect(() => {
    if (IS_DEMO) return;
    scheduleReminders(state.vehicles, state.plans).catch((e) => console.warn('hatırlatma', e?.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return null;
}
