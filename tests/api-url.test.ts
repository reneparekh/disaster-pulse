import { describe, expect, it } from 'vitest';
import { resolveApiUrl } from '../src/utils/api';

describe('resolveApiUrl', () => {
  it('uses the current HTTP origin for web deployments', () => {
    expect(resolveApiUrl('/api/chat', '', 'https://disaster-pulseai.vercel.app', 'https:'))
      .toBe('https://disaster-pulseai.vercel.app/api/chat');
  });

  it('uses the production API for non-web app origins', () => {
    expect(resolveApiUrl('/api/chat', '', 'capacitor://localhost', 'capacitor:'))
      .toBe('https://disaster-pulseai.vercel.app/api/chat');
  });

  it('uses a configured backend URL when provided', () => {
    expect(resolveApiUrl('/api/chat', 'https://api.example.test/', 'capacitor://localhost', 'capacitor:'))
      .toBe('https://api.example.test/api/chat');
  });
});
