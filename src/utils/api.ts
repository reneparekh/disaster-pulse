const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').trim();

export function apiUrl(path: string): string {
  const apiPath = path.startsWith('/') ? path : `/${path}`;
  const base = API_BASE || (typeof window !== 'undefined' ? window.location.origin : '');

  if (!base) return apiPath;

  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
    const url = new URL(`${base.replace(/\/+$/, '')}${apiPath}`, origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported protocol');
    return url.toString();
  } catch {
    throw new Error('Invalid API endpoint. Set VITE_API_BASE_URL to an HTTP(S) URL or open Disaster Pulse from its web address.');
  }
}

export { API_BASE };
