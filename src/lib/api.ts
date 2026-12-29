// The website calls the server it was loaded from. The packaged Windows and
// Android apps have no server of their own, so they need its address at build time.
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

function isPackagedApp(): boolean {
  return (
    window.location.protocol === 'tauri:' ||
    window.location.hostname === 'tauri.localhost' ||
    'Capacitor' in window
  );
}

export async function postJson<T>(
  path: `/api/${string}`,
  body: unknown,
  failureMessage: string,
  signal?: AbortSignal
): Promise<T> {
  if (!API_BASE && isPackagedApp()) {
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
