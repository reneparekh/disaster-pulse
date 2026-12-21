import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../api/index';

const nativeFetch = globalThis.fetch.bind(globalThis);
let server: Server;
let endpoint: string;

async function postChat(body: Record<string, unknown>) {
  const response = await nativeFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

beforeEach(async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test-openai-key');
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-anthropic-key');
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not start.');
  endpoint = `http://127.0.0.1:${address.port}/api/chat`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('chat provider routes', () => {
  it('uses OpenAI web search and returns cited sources', async () => {
    let requestBody: any;
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        output_text: 'Evacuate only when authorities instruct.',
        output: [{
          type: 'message',
          content: [{
            type: 'output_text',
            text: 'Evacuate only when authorities instruct.',
            annotations: [{ type: 'url_citation', title: 'Official alert', url: 'https://example.gov/alert' }],
          }],
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const result = await postChat({
      provider: 'openai',
      model: 'gpt-6-luna',
      message: 'What is the current advisory?',
      history: [{ role: 'user', text: 'Earlier question' }],
      useSearch: true,
    });

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      text: 'Evacuate only when authorities instruct.',
      modelUsed: 'gpt-6-luna',
      providerUsed: 'openai',
      groundingSources: [{ title: 'Official alert', uri: 'https://example.gov/alert', type: 'web' }],
    });
    expect(requestBody.input).toEqual([
      { role: 'user', content: 'Earlier question' },
      { role: 'user', content: 'What is the current advisory?' },
    ]);
    expect(requestBody.tools).toEqual([{ type: 'web_search' }]);
    expect(requestBody.store).toBe(false);
  });

  it('uses Claude web search and returns cited sources', async () => {
    let requestBody: any;
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        content: [
          {
            type: 'text',
            text: 'Follow local emergency instructions.',
            citations: [{ type: 'web_search_result_location', title: 'Official advisory', url: 'https://example.gov/advisory' }],
          },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const result = await postChat({
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      message: 'What is the current advisory?',
      useSearch: true,
    });

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      text: 'Follow local emergency instructions.',
      modelUsed: 'claude-haiku-5-5',
      providerUsed: 'anthropic',
      groundingSources: [{ title: 'Official advisory', uri: 'https://example.gov/advisory', type: 'web' }],
    });
    expect(requestBody.tools).toEqual([{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }]);
  });

  it('rejects Maps grounding for providers that do not support it', async () => {
    const result = await postChat({
      provider: 'openai',
      model: 'gpt-6-luna',
      message: 'Find a nearby shelter.',
      useMaps: true,
    });

    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({
      error: 'Google Maps grounding is currently available only with Gemini.',
    });
  });

  it('reports an unconfigured provider without making an upstream request', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const upstreamFetch = vi.fn();
    vi.stubGlobal('fetch', upstreamFetch);

    const result = await postChat({
      provider: 'openai',
      model: 'gpt-6-luna',
      message: 'Hello',
    });

    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({ code: 'AI_NOT_CONFIGURED' });
    expect(upstreamFetch).not.toHaveBeenCalled();
  });
});
