import { handleOnDevice, isAndroidApp } from './onDevice';

// The website calls the server it was loaded from. The packaged apps have no server
// of their own: they use this address if one was set at build time. Without it, the
// Android app reads the news feeds itself and hides the features that need a server.
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

export const HEADLINES_ONLY = !API_BASE && isAndroidApp();

function isDesktopApp(): boolean {
  return window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost';
}

export async function postJson<T>(
  path: `/api/${string}`,
  body: Record<string, unknown>,
  failureMessage: string,
  signal?: AbortSignal
): Promise<T> {
  if (HEADLINES_ONLY) return (await handleOnDevice(path, body)) as T;
  if (!API_BASE && isDesktopApp()) {
    throw new Error('This app was built without a server address, so it cannot load live data.');
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || `${failureMessage} (${res.status})`);
  }
  return (await res.json()) as T;
}
