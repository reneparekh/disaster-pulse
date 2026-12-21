import express from 'express';
import { GoogleGenAI } from '@google/genai';
import compression from 'compression';
import cors from 'cors';

const app = express();
const GEMINI_QUOTA_ERROR_MESSAGE =
  'Gemini AI has reached its current usage limit. Check Google AI Studio rate limits and billing, switch to a model with available quota, or try again after the quota resets.';

type ChatProvider = 'gemini' | 'openai' | 'anthropic';
type GroundingSource = { title: string; uri: string; type: 'web' | 'map' };

const DEFAULT_CHAT_MODELS: Record<ChatProvider, string> = {
  gemini: 'gemini-3.5-flash',
  openai: 'gpt-6-luna',
  anthropic: 'claude-haiku-5-5',
};

const CHAT_MODELS: Record<ChatProvider, string[]> = {
  gemini: ['gemini-3.5-flash', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite'],
  openai: ['gpt-6-luna', 'gpt-6.3-astra'],
  anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
};

const PROVIDER_LABELS: Record<ChatProvider, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Claude',
};

class ChatProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'ChatProviderError';
  }
}

function isChatProvider(value: unknown): value is ChatProvider {
  return value === 'gemini' || value === 'openai' || value === 'anthropic';
}

function isGeminiQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;

  const details = error as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const statusOrCode = [details.status, details.code];

  return (
    statusOrCode.some(value => value === 429 || value === '429' || value === 'RESOURCE_EXHAUSTED') ||
    (typeof details.message === 'string' &&
      /RESOURCE_EXHAUSTED|quota exceeded|rate limit/i.test(details.message))
  );
}

// Middleware setup - same as server.ts
app.use(compression({ level: 6, threshold: 1024 }));
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '30mb' }));

// Lazy initialization of Gemini AI client
let genAIClient: GoogleGenAI | null = null;
class GeminiConfigurationError extends Error {
  constructor() {
    super('Gemini AI is not configured. Add GEMINI_API_KEY as a server-side environment variable in Vercel Project Settings, then redeploy.');
    this.name = 'GeminiConfigurationError';
  }
}

function getGenAIClient(): GoogleGenAI {
  if (genAIClient) return genAIClient;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiConfigurationError();
  genAIClient = new GoogleGenAI({ apiKey });
  return genAIClient;
}

function buildSystemInstruction(role: unknown, responseLanguage: unknown, useSearch: boolean): string {
  let instruction = 'You are the Global Disaster Command Emergency Intelligence Core. Provide authoritative, concise, actionable disaster information.';
  if (role === 'medic') {
    instruction = 'You are the Chief Emergency Triage Medical Officer. Emphasize professional emergency response.';
  } else if (role === 'evacuation') {
    instruction = 'You are the Civil Defense Evacuation Specialist. Guide to safe zones.';
  }
  const languageNames = new Map([['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['hi', 'Hindi'], ['ar', 'Arabic']]);
  instruction += ` Respond in ${languageNames.get(responseLanguage as string) || 'English'}. Preserve place names, official alert levels, and source names accurately.`;
  if (useSearch) {
    instruction += ' Use web search for current or changing information, prioritize official emergency-management sources, and cite the sources used.';
  }
  return instruction;
}

async function readProviderResponse(response: Response, provider: Exclude<ChatProvider, 'gemini'>): Promise<any> {
  const providerName = PROVIDER_LABELS[provider];
  const responseText = await response.text();
  let data: any;
  try {
    data = JSON.parse(responseText);
  } catch {
    throw new ChatProviderError(
      `${providerName} returned an invalid response (HTTP ${response.status}).`,
      502,
      'AI_PROVIDER_ERROR',
    );
  }

  if (!response.ok) {
    const error = data?.error;
    const errorType = error?.type || error?.code;
    if (response.status === 429 || errorType === 'rate_limit_error' || errorType === 'insufficient_quota') {
      throw new ChatProviderError(
        `${providerName} has reached its current usage limit. Check that provider's API usage and billing, or try again later.`,
        429,
        'AI_QUOTA_EXCEEDED',
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ChatProviderError(
        `${providerName} rejected its API key or account access. Check the server-side ${provider === 'openai' ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY'} setting.`,
        502,
        'AI_PROVIDER_AUTH_ERROR',
      );
    }
    const detail = typeof error?.message === 'string' ? ` ${error.message}` : '';
    throw new ChatProviderError(
      `${providerName} request failed (HTTP ${response.status}).${detail}`,
      502,
      'AI_PROVIDER_ERROR',
    );
  }

  return data;
}

function normalizeWebSources(sources: unknown[]): GroundingSource[] {
  const uniqueSources = new Map<string, GroundingSource>();
  for (const source of sources) {
    if (typeof source !== 'object' || source === null) continue;
    const item = source as Record<string, unknown>;
    const uri = typeof item.url === 'string' ? item.url : typeof item.uri === 'string' ? item.uri : '';
    const title = typeof item.title === 'string' ? item.title : 'Web source';
    try {
      const parsed = new URL(uri);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !uniqueSources.has(parsed.href)) {
        uniqueSources.set(parsed.href, { title, uri: parsed.href, type: 'web' });
      }
    } catch {
      continue;
    }
  }
  return [...uniqueSources.values()];
}

async function generateOpenAIResponse(
  model: string,
  instruction: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  message: string,
  useSearch: boolean,
): Promise<{ text: string; groundingSources: GroundingSource[] }> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new ChatProviderError(
      'OpenAI is not configured. Add OPENAI_API_KEY as a server-side environment variable, then redeploy.',
      503,
      'AI_NOT_CONFIGURED',
    );
  }
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      instructions: instruction,
      input: [
        ...history.map(item => ({ role: item.role, content: item.text })),
        { role: 'user', content: message },
      ],
      store: false,
      ...(useSearch ? { tools: [{ type: 'web_search' }], include: ['web_search_call.action.sources'] } : {}),
      max_output_tokens: 1200,
    }),
  });
  const data = await readProviderResponse(response, 'openai');
  const output = Array.isArray(data.output) ? data.output : [];
  const textParts: string[] = [];
  const sources: unknown[] = [];

  if (typeof data.output_text === 'string') textParts.push(data.output_text);
  for (const item of output) {
    if (item.type === 'web_search_call' && Array.isArray(item.action?.sources)) {
      sources.push(...item.action.sources);
    }
    if (item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const block of item.content) {
      if (block.type !== 'output_text') continue;
      if (typeof block.text === 'string' && !data.output_text) textParts.push(block.text);
      if (Array.isArray(block.annotations)) {
        sources.push(...block.annotations.filter((annotation: any) => annotation.type === 'url_citation'));
      }
    }
  }

  const text = textParts.join('\n').trim();
  if (!text) throw new ChatProviderError('OpenAI returned no response text.', 502, 'AI_PROVIDER_ERROR');
  return { text, groundingSources: normalizeWebSources(sources) };
}

async function generateAnthropicResponse(
  model: string,
  instruction: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  message: string,
  useSearch: boolean,
): Promise<{ text: string; groundingSources: GroundingSource[] }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new ChatProviderError(
      'Claude is not configured. Add ANTHROPIC_API_KEY as a server-side environment variable, then redeploy.',
      503,
      'AI_NOT_CONFIGURED',
    );
  }
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      system: instruction,
      messages: [...history, { role: 'user', content: message }],
      ...(useSearch ? {
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
      } : {}),
    }),
  });
  const data = await readProviderResponse(response, 'anthropic');
  const blocks = Array.isArray(data.content) ? data.content : [];
  const text = blocks
    .filter((block: any) => block.type === 'text' && typeof block.text === 'string')
    .map((block: any) => block.text)
    .join('\n')
    .trim();
  const sources: unknown[] = [];
  for (const block of blocks) {
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      sources.push(...block.content);
    }
    if (block.type === 'text' && Array.isArray(block.citations)) {
      sources.push(...block.citations);
    }
  }
  if (!text) throw new ChatProviderError('Claude returned no response text.', 502, 'AI_PROVIDER_ERROR');
  return { text, groundingSources: normalizeWebSources(sources) };
}

// In-memory cache for USGS feed
// NOTE: In serverless environments, this cache will not persist across function invocations.
// Each cold start will reset the cache. For production, consider using a distributed cache
// like Redis or Vercel KV for better performance across invocations.
interface FeedCache { timestamp: number; data: any; }
let cachedUSGSFeed: FeedCache | null = null;
const CACHE_TTL = 60000;

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// USGS earthquake feed endpoint
app.get('/api/hazards/feed', async (req, res) => {
  const now = Date.now();
  if (cachedUSGSFeed && (now - cachedUSGSFeed.timestamp) < CACHE_TTL) {
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ 
      success: true, 
      cached: true, 
      cacheAgeSeconds: Math.round((now - cachedUSGSFeed.timestamp)/1000), 
      isStale: false, 
      data: cachedUSGSFeed.data, 
      source: 'USGS (Cached)' 
    });
  }
  
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(
      'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson', 
      { 
        signal: controller.signal, 
        headers: {'User-Agent':'DisasterPulse/1.0'} 
      }
    );
    clearTimeout(timeout);
    
    if (!response.ok) throw new Error('bad');
    
    const json = await response.json();
    cachedUSGSFeed = { timestamp: now, data: json };
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ 
      success: true, 
      cached: false, 
      isStale: false, 
      data: json, 
      source: 'USGS (Fresh)' 
    });
  } catch {
    if (cachedUSGSFeed) {
      res.set('Cache-Control', 'public, max-age=0');
      return res.json({ 
        success: true, 
        cached: true, 
        isStale: true, 
        data: cachedUSGSFeed.data, 
        source: 'USGS (Stale)' 
      });
    }
    return res.status(502).json({ success: false });
  }
});

// Chat endpoint with Gemini, OpenAI, or Claude
app.post('/api/chat', async (req, res) => {
  try {
    const { message, history = [], role = 'commander', responseLanguage = 'en', useSearch = false, useMaps = false, userLocation } = req.body || {};
    const providerValue = req.body?.provider ?? 'gemini';
    if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'Message required' });
    if (!isChatProvider(providerValue)) return res.status(400).json({ error: 'Unsupported AI provider.' });

    const provider = providerValue;
    const model = req.body?.model ?? DEFAULT_CHAT_MODELS[provider];
    if (typeof model !== 'string' || !CHAT_MODELS[provider].includes(model)) {
      return res.status(400).json({ error: `Unsupported ${PROVIDER_LABELS[provider]} model.` });
    }
    if (useMaps && provider !== 'gemini') {
      return res.status(400).json({ error: 'Google Maps grounding is currently available only with Gemini.' });
    }

    const systemInstruction = buildSystemInstruction(role, responseLanguage, Boolean(useSearch));
    const normalizedHistory = Array.isArray(history)
      ? history.slice(-12).flatMap((item: any) => {
          if (typeof item?.text !== 'string' || (item.role !== 'user' && item.role !== 'model')) return [];
          return [{ role: item.role === 'model' ? 'assistant' as const : 'user' as const, text: item.text }];
        })
      : [];

    if (provider === 'openai' || provider === 'anthropic') {
      const result = provider === 'openai'
        ? await generateOpenAIResponse(model, systemInstruction, normalizedHistory, message, Boolean(useSearch))
        : await generateAnthropicResponse(model, systemInstruction, normalizedHistory, message, Boolean(useSearch));
      return res.json({ ...result, modelUsed: model, providerUsed: provider });
    }

    const ai = getGenAIClient();
    const config: any = { systemInstruction };
    if (useMaps) {
      config.tools = [{ googleMaps: {} }];
      if (userLocation?.latitude && userLocation?.longitude) {
        config.toolConfig = { retrievalConfig: { latLng: userLocation } };
      }
    } else if (useSearch) {
      config.tools = [{ googleSearch: {} }];
    }

    const contents: any[] = normalizedHistory.map(item => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.text }],
    }));
    contents.push({ role: 'user', parts: [{ text: message }] });
    const response = await ai.models.generateContent({ model, contents, config });
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const groundingSources = chunks.map((chunk: any) =>
      chunk.web?.uri
        ? { title: chunk.web.title || 'Web', uri: chunk.web.uri, type: 'web' }
        : chunk.maps?.uri
          ? { title: chunk.maps.title || 'Maps', uri: chunk.maps.uri, type: 'map' }
          : null
    ).filter(Boolean);

    return res.json({ text: response.text || '', groundingSources, modelUsed: model, providerUsed: provider });
  } catch (e: any) {
    console.error('Chat error:', e);
    if (e instanceof ChatProviderError) {
      return res.status(e.status).json({ error: e.message, code: e.code });
    }
    if (e instanceof GeminiConfigurationError) {
      return res.status(503).json({ error: e.message, code: 'AI_NOT_CONFIGURED' });
    }
    if (isGeminiQuotaError(e)) {
      return res.status(429).json({ error: GEMINI_QUOTA_ERROR_MESSAGE, code: 'AI_QUOTA_EXCEEDED' });
    }
    return res.status(500).json({ error: e?.message || 'Failed to generate a response.' });
  }
});

// Transcribe audio endpoint
app.post('/api/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body;
    if (!audioBase64) return res.status(400).json({ error: 'required' });
    
    const ai = getGenAIClient();
    const response = await ai.models.generateContent({ 
      model: 'gemini-3.5-transcribe', 
      contents: { 
        parts: [
          { inlineData: { mimeType, data: audioBase64 } }, 
          { text: 'Transcribe accurately.' }
        ] 
      } 
    });
    
    return res.json({ text: response.text?.trim() || '' });
  } catch (e: any) {
    console.error('Transcription error:', e);
    if (e instanceof GeminiConfigurationError) {
      return res.status(503).json({ error: e.message, code: 'AI_NOT_CONFIGURED' });
    }
    if (isGeminiQuotaError(e)) {
      return res.status(429).json({ error: GEMINI_QUOTA_ERROR_MESSAGE, code: 'AI_QUOTA_EXCEEDED' });
    }
    return res.status(500).json({ error: e?.message || 'Failed to transcribe audio.' });
  }
});

// News/disaster articles endpoint
app.get('/api/news/disasters', async (req, res) => {
  try {
    const controller = new AbortController(); 
    const timeout = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(
      'https://api.gdeltproject.org/api/v2/doc/doc?query=disaster%20OR%20earthquake%20OR%20flood%20OR%20cyclone&mode=ArtList&maxrecords=30&format=json', 
      { 
        signal: controller.signal, 
        headers: {'User-Agent':'DisasterPulse'} 
      }
    );
    clearTimeout(timeout);
    
    const txt = await response.text();
    try { 
      const data = JSON.parse(txt); 
      return res.json({ 
        success: true, 
        count: data.articles?.length || 0, 
        articles: data.articles || [] 
      }); 
    } catch { 
      return res.json({ success: true, count: 0, articles: [] }); 
    }
  } catch { 
    return res.json({ success: true, count: 0, articles: [] }); 
  }
});

// Fallback for unmatched routes
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found', path: req.path });
  }
  res.status(404).send('Not found');
});

// Export the Express app as default for Vercel serverless functions
export default app;
