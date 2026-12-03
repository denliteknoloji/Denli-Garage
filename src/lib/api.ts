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

export type AuthResult = { token: string; user: User };
export type RemoteData = { data: AppState | null; version: number };
