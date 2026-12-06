import { supabase } from './supabase';

export const API_URL =
  ((import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:4000').replace(
    /\/$/,
    '',
  );

const SESSION_TOKEN_STORAGE_KEY = 'chatme_device_session_token';

export function getOrCreateDeviceSessionToken(): string {
  let token = localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
  if (!token) {
    token = `${crypto.randomUUID()}-${crypto.randomUUID()}`;
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
  }
  return token;
}

export function resetDeviceSessionToken(): void {
  localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
}

export async function warmUpServer(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${API_URL}/health`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (session?.access_token) {
    headers.set('Authorization', `Bearer ${session.access_token}`);
  }
  headers.set('x-chatme-session', getOrCreateDeviceSessionToken());

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    const body = await res.json().catch(() => ({}));
    if (body?.code === 'SESSION_REVOKED' && supabase) {
      await supabase.auth.signOut();
      resetDeviceSessionToken();
    }
    throw new Error(body?.error || 'Unauthorized');
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `Request failed (${res.status})`);
  }

  return res.json() as Promise<T>;
}
