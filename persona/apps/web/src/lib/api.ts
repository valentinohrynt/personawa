import { useAppStore } from './store';

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const csrf = useAppStore.getState().csrfToken;
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (csrf && init.method && !['GET', 'HEAD', 'OPTIONS'].includes(init.method.toUpperCase())) {
    headers.set('x-csrf-token', csrf);
  }

  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  if (res.status === 401) {
    useAppStore.getState().setUser(null, '');
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `HTTP ${res.status}`);
  }
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}
