// Garaj verisini hesapla eşitler: girişte sunucudan çeker, her değişiklikten kısa süre sonra gönderir,
// uygulama öne gelince yeniler. İnternet yoksa değişiklik bekletilir ve sonra gönderilir.
import { useCallback, useEffect, useRef } from 'react';
import { AppState as RNAppState } from 'react-native';

import { ApiError, request, type RemoteData } from './api';
import { useAuth } from './auth';
import { IS_DEMO } from './demo';
import { loadRaw, saveRaw } from './storage';
import { mergeState, normalize, useStore } from './store';
import type { AppState } from './types';

const META_KEY = 'denli-garage:sync';
type Meta = { userId: string | null; version: number; dirty: boolean };

function loadMeta(): Meta {
  try {
    return { userId: null, version: 0, dirty: false, ...JSON.parse(loadRaw(META_KEY) ?? '{}') };
  } catch {
    return { userId: null, version: 0, dirty: false };
  }
}

const hasContent = (s: AppState) => s.vehicles.length + s.expenses.length + s.docs.length > 0;

export function Sync() {
  const { user, remoteVersion } = useAuth();
  const { state, replaceState, wipe } = useStore();
  const meta = useRef<Meta>(loadMeta());
  const latest = useRef(state);
  const applying = useRef(false);
  const busy = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latest.current = state; // diğer efektlerden önce çalışır (tanım sırası)
  }, [state]);

  const saveMeta = (patch: Partial<Meta>) => {
    meta.current = { ...meta.current, ...patch };
    saveRaw(META_KEY, JSON.stringify(meta.current));
  };

  const apply = useCallback(
    (s: AppState) => {
      applying.current = true;
      replaceState(s);
    },
    [replaceState],
  );

  const push = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await request<{ version: number }>('/data', {
            method: 'PUT',
            body: { data: latest.current, baseVersion: meta.current.version },
          });
          saveMeta({ version: r.version, dirty: false });
          break;
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            // Başka cihaz daha yeni veri yazmış: birleştir, sunucu sürümünün üstüne tekrar yaz.
            apply(mergeState(normalize(e.body?.data), latest.current));
            saveMeta({ version: e.body?.version ?? 0 });
            continue;
          }
          if (e instanceof ApiError && (e.status === 402 || e.status === 400)) saveMeta({ dirty: false });
          break; // bağlantı yok ya da sunucu hatası: dirty kalır, sonra tekrar denenir
        }
      }
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        push();
      }
    }
  }, [apply]);

  const pull = useCallback(
    async (initial: boolean) => {
      let remote: RemoteData;
      try {
        remote = await request<RemoteData>('/data');
      } catch {
        return;
      }
      if (!remote.data) {
        saveMeta({ version: 0, dirty: true });
        return push();
      }
      if (initial && meta.current.version === 0 && hasContent(latest.current)) {
        // Hesap açılmadan önce telefona girilmiş veri: sunucudakiyle birleştirilip yüklenir.
        apply(mergeState(normalize(remote.data), latest.current));
        saveMeta({ version: remote.version, dirty: true });
        return push();
      }
      if (meta.current.dirty) return push();
      if (initial || remote.version !== meta.current.version) {
        apply(normalize(remote.data));
        saveMeta({ version: remote.version });
      }
    },
    [apply, push],
  );

  // Giriş / çıkış
  useEffect(() => {
    if (IS_DEMO) return;
    if (!user) {
      if (meta.current.userId) {
        wipe(); // başka biri giriş yaparsa önceki hesabın verisi görünmesin
        saveMeta({ userId: null, version: 0, dirty: false });
      }
      return;
    }
    const initial = meta.current.userId !== user.id;
    if (initial) saveMeta({ userId: user.id, version: 0 });
    pull(initial);
  }, [user, pull, wipe]);

  // Yerel değişiklik: 1,5 sn sonra gönder
  const firstState = useRef(true);
  useEffect(() => {
    if (firstState.current) {
      firstState.current = false; // açılıştaki ilk durum değişiklik sayılmaz
      return;
    }
    if (IS_DEMO || !user) return;
    if (applying.current) {
      applying.current = false;
      return;
    }
    saveMeta({ dirty: true });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(push, 1500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Başka cihaz veri yazdı (canlı bekleme yeni sürüm getirdi): çek
  useEffect(() => {
    if (IS_DEMO || !user || remoteVersion == null) return;
    if (remoteVersion !== meta.current.version && !busy.current) pull(false);
  }, [remoteVersion, user, pull]);

  // Uygulama öne gelince
  useEffect(() => {
    if (IS_DEMO || !user) return;
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active') pull(false);
    });
    return () => sub.remove();
  }, [user, pull]);

  return null;
}
