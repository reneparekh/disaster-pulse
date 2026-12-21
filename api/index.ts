import express from 'express';
import { GoogleGenAI } from '@google/genai';
import compression from 'compression';
import cors from 'cors';

const app = express();
const GEMINI_QUOTA_ERROR_MESSAGE =
  'Gemini AI has reached its current usage limit. Check Google AI Studio rate limits and billing, switch to a model with available quota, or try again after the quota resets.';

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

// Chat endpoint with Gemini AI
app.post('/api/chat', async (req, res) => {
  try {
    const { 
      message, 
      history = [], 
      model = 'gemini-3.5-flash', 
      role = 'commander', 
      responseLanguage = 'en',
      useSearch = false, 
      useMaps = false, 
      userLocation 
    } = req.body;
    
    if (!message) return res.status(400).json({ error: 'Message required' });
    
    const ai = getGenAIClient();
    
    // Set system instruction based on role
    let systemInstruction = 'You are the Global Disaster Command Emergency Intelligence Core. Provide authoritative, concise, actionable disaster information.';
    if (role === 'medic') {
      systemInstruction = 'You are the Chief Emergency Triage Medical Officer. Emphasize professional emergency response.';
    } else if (role === 'evacuation') {
      systemInstruction = 'You are the Civil Defense Evacuation Specialist. Guide to safe zones.';
    }
    const languageNames = new Map([['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['hi', 'Hindi'], ['ar', 'Arabic']]);
    systemInstruction += ` Respond in ${languageNames.get(responseLanguage) || 'English'}. Preserve place names, official alert levels, and source names accurately.`;
    
    const config: any = { systemInstruction };
    
    // Configure tools based on request
    if (useMaps) {
      config.tools = [{ googleMaps: {} }];
      if (userLocation?.latitude && userLocation?.longitude) {
        config.toolConfig = { retrievalConfig: { latLng: userLocation } };
      }
    } else if (useSearch) {
      config.tools = [{ googleSearch: {} }];
    }
    
    // Build conversation history
    const contents: any[] = [];
    for (const item of (history || []).slice(-12)) {
      if (item.text && item.role) {
        contents.push({ 
          role: item.role === 'model' ? 'model' : 'user', 
          parts: [{ text: item.text }] 
        });
      }
    }
    contents.push({ role: 'user', parts: [{ text: message }] });
    
    // Select model
    const targetModel = model === 'gemini-3.1-pro-preview' 
      ? 'gemini-3.1-pro-preview' 
      : model === 'gemini-3.1-flash-lite' 
        ? 'gemini-3.1-flash-lite' 
        : 'gemini-3.5-flash';
    
    // Generate response
    const response = await ai.models.generateContent({ 
      model: targetModel, 
      contents, 
      config 
    });
    
    // Extract grounding sources
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const groundingSources = chunks.map((c: any) => 
      c.web?.uri 
        ? { title: c.web.title||'Web', uri: c.web.uri, type:'web' } 
        : c.maps?.uri 
          ? { title: c.maps.title||'Maps', uri: c.maps.uri, type:'map' } 
          : null
    ).filter(Boolean);
    
    return res.json({ 
      text: response.text || '', 
      groundingSources, 
      modelUsed: targetModel 
    });
  } catch (e: any) {
    console.error('Chat error:', e);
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
