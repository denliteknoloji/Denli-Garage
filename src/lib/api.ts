// Denli Garage sunucusuyla konuşan küçük istemci. Oturum token'ı telefonun güvenli deposunda tutulur.
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { AppState } from './types';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://garage.getdenli.com/api';
const TOKEN_KEY = 'denli-garage.token';

export interface User {
  id: string;
  email: string | null;
  name: string | null;
  plus: boolean;
  plusUntil: string | null;
  emailVerified?: boolean;
  marketingOptIn?: boolean;
  providers: { password: boolean; google: boolean; apple: boolean };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: any = null,
  ) {
    super(message);
  }
}

// Web deneme sürümünde hesap yok; güvenli depo yalnızca telefonda kullanılır.
export const getToken = (): string | null => (Platform.OS === 'web' ? null : SecureStore.getItem(TOKEN_KEY));
export function setToken(token: string | null) {
  if (Platform.OS === 'web') return;
  if (token) SecureStore.setItem(TOKEN_KEY, token);
  else SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
}

export async function request<T = any>(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-platform': Platform.OS };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'İnternet bağlantısı yok gibi görünüyor.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error ?? 'Bir şeyler ters gitti. Tekrar dene.', json);
  return json as T;
}

/** Fotoğrafı ham gövde olarak gönderir (belge fotoğrafı, fiş okutma). */
export async function uploadImage<T = any>(path: string, uri: string, mime = 'image/jpeg'): Promise<T> {
  let blob: Blob;
  try {
    blob = await (await fetch(uri)).blob();
  } catch {
    throw new ApiError(0, 'Fotoğraf okunamadı.');
  }
  const headers: Record<string, string> = { 'content-type': mime, 'x-platform': Platform.OS };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: 'POST', headers, body: blob });
  } catch {
    throw new ApiError(0, 'İnternet bağlantısı yok gibi görünüyor.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error ?? 'Fotoğraf gönderilemedi. Tekrar dene.', json);
  return json as T;
}

/** Yetkili fotoğraf adresi: expo-image'a başlıkla birlikte verilir. */
export function imageSource(id: string) {
  return { uri: `${API_URL}/files/${id}`, headers: { authorization: `Bearer ${getToken() ?? ''}` }, cacheKey: `file-${id}` };
}

export type AuthResult = { token: string; user: User };
export type RemoteData = { data: AppState | null; version: number };
