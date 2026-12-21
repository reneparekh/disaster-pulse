const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').trim();
const PRODUCTION_API_BASE = 'https://disaster-pulseai.vercel.app';

export function resolveApiUrl(path: string, configuredBase: string, origin: string, protocol: string): string {
  const apiPath = path.startsWith('/') ? path : `/${path}`;
  const isWebOrigin = protocol === 'http:' || protocol === 'https:';
  const fallbackBase = isWebOrigin ? origin : PRODUCTION_API_BASE;
  const base = configuredBase.trim() || fallbackBase;

  try {
    const url = new URL(`${base.replace(/\/+$/, '')}${apiPath}`, isWebOrigin ? origin : undefined);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported protocol');
    return url.toString();
  } catch {
    throw new Error('Invalid API endpoint. Set VITE_API_BASE_URL to an HTTP(S) URL or open Disaster Pulse from its web address.');
  }
}

export function apiUrl(path: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const protocol = typeof window !== 'undefined' ? window.location.protocol : '';
  return resolveApiUrl(path, API_BASE, origin, protocol);
}

export { API_BASE };
