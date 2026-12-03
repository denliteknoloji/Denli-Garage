// Hesap ve oturum: e-posta/şifre, Apple, Google. Oturum çıkış yapılana kadar açık kalır.
import * as AppleAuthentication from 'expo-apple-authentication';
import Constants from 'expo-constants';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { ApiError, getToken, request, setToken, type AuthResult, type User } from './api';
import { loadRaw, saveRaw } from './storage';

const USER_KEY = 'denli-garage:user';
const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | boolean | undefined>;
const GOOGLE_WEB_CLIENT_ID = (extra.googleWebClientId as string) || undefined;
const GOOGLE_IOS_CLIENT_ID = (extra.googleIosClientId as string) || undefined;

// Google: Expo Go'da yerel modül yok; yalnızca gerçek derlemede ve kimlikler girilmişse gösterilir.
export const googleAvailable =
  Platform.OS !== 'web' && Constants.executionEnvironment !== 'storeClient' && !!GOOGLE_WEB_CLIENT_ID && (Platform.OS !== 'ios' || !!GOOGLE_IOS_CLIENT_ID);
/** Ücretsiz Apple hesabıyla Xcode kurulumunda Apple girişi çalışmaz. */
export const appleSignInAllowed = Platform.OS === 'ios' && extra.freeSigning !== true;

function cachedUser(): User | null {
  if (!getToken()) return null;
  try {
    return JSON.parse(loadRaw(USER_KEY) ?? 'null');
  } catch {
    return null;
  }
}

interface Auth {
  user: User | null;
  signInEmail: (mode: 'login' | 'register', email: string, password: string, name?: string) => Promise<void>;
  signInApple: () => Promise<void>;
  signInGoogle: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Sunucudaki garaj verisinin sürümü (canlı bekleme döndükçe güncellenir; Sync farklıysa çeker) */
  remoteVersion: number | null;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  updateName: (name: string) => Promise<void>;
  setCredentials: (body: { email?: string; password: string; currentPassword?: string }) => Promise<void>;
  sendVerification: () => Promise<void>;
  /** Giriş yapmış hesaba Google/Apple bağlar ya da bağlantıyı kaldırır */
  linkProvider: (kind: 'google' | 'apple') => Promise<void>;
  unlinkProvider: (kind: 'google' | 'apple') => Promise<void>;
  setMarketing: (on: boolean) => Promise<void>;
  verifyEmail: (code: string) => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
  resetPassword: (email: string, code: string, password: string) => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

/** Apple oturum penceresi: kimlik token'ı ve (yalnız ilk seferde gelen) ad */
async function appleCredential(): Promise<{ identityToken: string; fullName: string }> {
  let cred: AppleAuthentication.AppleAuthenticationCredential;
  try {
    cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
  } catch (e: any) {
    if (e?.code === 'ERR_REQUEST_CANCELED') throw new Cancelled();
    throw new Error('Apple ile giriş açılamadı.');
  }
  if (!cred.identityToken) throw new Error('Apple ile giriş tamamlanamadı.');
  return { identityToken: cred.identityToken, fullName: [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ') };
}

/** Google oturum penceresi: kimlik token'ı */
async function googleIdToken(): Promise<string> {
  // Yerel modül Expo Go'da yok; yalnızca gerçek uygulama derlemesinde yüklenir.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GoogleSignin, statusCodes } = require('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID });
  let idToken: string | null = null;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    await GoogleSignin.signOut().catch(() => {}); // her seferinde hesap seçtir (bağlarken yanlış hesap olmasın)
    const res = await GoogleSignin.signIn();
    if (res.type === 'cancelled') throw new Cancelled();
    idToken = res.data?.idToken ?? null;
  } catch (e) {
    if (e instanceof Cancelled || (e as any)?.code === statusCodes.SIGN_IN_CANCELLED) throw new Cancelled();
    throw new Error('Google ile giriş açılamadı.');
  }
  if (!idToken) throw new Error('Google ile giriş tamamlanamadı.');
  return idToken;
}

/** Kullanıcı girişten vazgeçti: hata gösterilmez. */
export class Cancelled extends Error {}

export function AuthProvider({ children, beforeSignOut }: { children: ReactNode; beforeSignOut?: () => Promise<void> }) {
  const [user, setUserState] = useState<User | null>(cachedUser);
  const [remoteVersion, setRemoteVersion] = useState<number | null>(null);

  const setUser = useCallback((u: User | null) => {
    setUserState(u);
    saveRaw(USER_KEY, JSON.stringify(u));
  }, []);

  const finish = useCallback(
    (r: AuthResult) => {
      setToken(r.token);
      setUser(r.user);
    },
    [setUser],
  );

  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
  }, [setUser]);

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    try {
      const { user: u } = await request<{ user: User }>('/me');
      setUser(u);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) clearSession();
    }
  }, [setUser, clearSession]);

  // Açılışta hesabı yenile (Plus durumu, askı vb.)
  useEffect(() => {
    if (!getToken()) return;
    request<{ user: User }>('/me').then(
      ({ user: u }) => setUser(u),
      (e) => {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) clearSession();
      },
    );
  }, [setUser, clearSession]);

  // Canlı hesap: uygulama açıkken sunucuda uzun bekleme (/me/wait); admin panelden Plus verilince saniyesinde görünür.
  const userId = user?.id;
  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    let stop = false;
    let active = AppState.currentState === 'active';
    let running = false;
    const loop = async () => {
      if (running) return; // önceki döngü hâlâ bekliyorsa ikinciyi açma
      running = true;
      try {
        await poll();
      } finally {
        running = false;
      }
    };
    const poll = async () => {
      while (!stop && active && getToken()) {
        try {
          const r = await request<{ user: User; dataVersion: number }>('/me/wait');
          if (!stop) {
            setUser(r.user);
            setRemoteVersion(r.dataVersion);
          }
        } catch (e) {
          if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return clearSession();
          await new Promise((r) => setTimeout(r, 5000)); // ağ hatası: biraz bekle, tekrar dene
        }
      }
    };
    loop();
    const sub = AppState.addEventListener('change', (st) => {
      const was = active;
      active = st === 'active';
      if (active && !was) {
        refresh();
        loop();
      }
    });
    return () => {
      stop = true;
      sub.remove();
    };
  }, [userId, setUser, clearSession, refresh]);

  const signInEmail = useCallback(
    async (mode: 'login' | 'register', email: string, password: string, name?: string) => {
      finish(await request<AuthResult>(`/auth/${mode}`, { method: 'POST', body: { email, password, name } }));
    },
    [finish],
  );

  const signInApple = useCallback(async () => {
    const { identityToken, fullName } = await appleCredential();
    finish(await request<AuthResult>('/auth/apple', { method: 'POST', body: { identityToken, fullName } }));
  }, [finish]);

  const signInGoogle = useCallback(async () => {
    finish(await request<AuthResult>('/auth/google', { method: 'POST', body: { idToken: await googleIdToken() } }));
  }, [finish]);

  const linkProvider = useCallback(
    async (kind: 'google' | 'apple') => {
      const body = kind === 'google' ? { idToken: await googleIdToken() } : { identityToken: (await appleCredential()).identityToken };
      const { user: u } = await request<{ user: User }>(`/me/link/${kind}`, { method: 'POST', body });
      setUser(u);
    },
    [setUser],
  );

  const unlinkProvider = useCallback(
    async (kind: 'google' | 'apple') => {
      const { user: u } = await request<{ user: User }>(`/me/unlink/${kind}`, { method: 'POST' });
      setUser(u);
    },
    [setUser],
  );

  const setMarketing = useCallback(
    async (on: boolean) => {
      const { user: u } = await request<{ user: User }>('/me', { method: 'PATCH', body: { marketingOptIn: on } });
      setUser(u);
    },
    [setUser],
  );

  const signOut = useCallback(async () => {
    await beforeSignOut?.().catch(() => {});
    await request('/auth/logout', { method: 'POST' }).catch(() => {});
    clearSession();
  }, [beforeSignOut, clearSession]);

  const deleteAccount = useCallback(async () => {
    await request('/me', { method: 'DELETE' });
    clearSession();
  }, [clearSession]);

  const updateName = useCallback(
    async (name: string) => {
      const { user: u } = await request<{ user: User }>('/me', { method: 'PATCH', body: { name } });
      setUser(u);
    },
    [setUser],
  );

  const setCredentials = useCallback(
    async (body: { email?: string; password: string; currentPassword?: string }) => {
      const { user: u } = await request<{ user: User }>('/me/credentials', { method: 'POST', body });
      setUser(u);
    },
    [setUser],
  );

  const sendVerification = useCallback(async () => {
    await request('/me/verify-email/send', { method: 'POST' });
  }, []);

  const verifyEmail = useCallback(
    async (code: string) => {
      const { user: u } = await request<{ user: User }>('/me/verify-email', { method: 'POST', body: { code } });
      setUser(u);
    },
    [setUser],
  );

  const forgotPassword = useCallback(async (email: string) => {
    await request('/auth/forgot', { method: 'POST', body: { email } });
  }, []);

  const resetPassword = useCallback(
    async (email: string, code: string, password: string) => {
      finish(await request<AuthResult>('/auth/reset', { method: 'POST', body: { email, code, password } }));
    },
    [finish],
  );

  const value = useMemo<Auth>(
    () => ({
      user,
      remoteVersion,
      signInEmail,
      signInApple,
      signInGoogle,
      refresh,
      signOut,
      deleteAccount,
      updateName,
      setCredentials,
      sendVerification,
      linkProvider,
      unlinkProvider,
      setMarketing,
      verifyEmail,
      forgotPassword,
      resetPassword,
    }),
    [user, remoteVersion, signInEmail, signInApple, signInGoogle, refresh, signOut, deleteAccount, updateName, setCredentials, sendVerification, linkProvider, unlinkProvider, setMarketing, verifyEmail, forgotPassword, resetPassword],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth, AuthProvider içinde kullanılmalı');
  return ctx;
}
