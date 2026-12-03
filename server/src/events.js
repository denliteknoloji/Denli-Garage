// Hesap değişikliği olayları (Plus verildi, askıya alındı): bekleyen uygulamalar anında haber alır.
// shortcut: tek süreç içi; sunucu birden fazla kopya çalışırsa Postgres LISTEN/NOTIFY'a geçilmeli.
import { EventEmitter } from 'node:events';

export const userEvents = new EventEmitter();
userEvents.setMaxListeners(0);

export const notifyUser = (id) => userEvents.emit(`user:${id}`);

/** Kullanıcı için olay gelene ya da süre dolana kadar bekler; olay geldiyse true */
export function waitForUser(id, ms, signal) {
  return new Promise((resolve) => {
    const key = `user:${id}`;
    const done = (v) => {
      clearTimeout(t);
      userEvents.off(key, onEvent);
      signal?.removeEventListener('abort', onAbort);
      resolve(v);
    };
    const onEvent = () => done(true);
    const onAbort = () => done(false);
    const t = setTimeout(() => done(false), ms);
    userEvents.once(key, onEvent);
    signal?.addEventListener('abort', onAbort);
  });
}
