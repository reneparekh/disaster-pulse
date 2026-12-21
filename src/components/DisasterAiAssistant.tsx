import React, { useState, useRef, useEffect } from 'react';
import { 
  Bot, 
  Send, 
  Mic, 
  MicOff, 
  Globe2, 
  MapPin, 
  Search, 
  ExternalLink, 
  Sparkles, 
  ShieldAlert, 
  HeartPulse, 
  Compass, 
  Trash2, 
  Radio, 
  RefreshCw,
  AlertTriangle,
  Zap,
  Volume2
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  groundingSources?: Array<{
    title: string;
    uri: string;
    type: 'web' | 'map';
  }>;
}

type AssistantRole = 'commander' | 'medic' | 'evacuation';
type AssistantProvider = 'gemini' | 'openai' | 'anthropic';
type AssistantModel =
  | 'gemini-3.5-flash'
  | 'gemini-3.1-pro-preview'
  | 'gemini-3.1-flash-lite'
  | 'gpt-6-luna'
  | 'gpt-6.3-astra'
  | 'claude-haiku-5-5'
  | 'claude-sonnet-5-5';
type ResponseLanguage = 'en' | 'es' | 'fr' | 'hi' | 'ar';
type GroundingMode = 'search' | 'maps';

const PROVIDER_LABELS: Record<AssistantProvider, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Claude',
};

const MODEL_OPTIONS: Record<AssistantProvider, Array<{ value: AssistantModel; label: string }>> = {
  gemini: [
    { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
  ],
  openai: [
    { value: 'gpt-6-luna', label: 'GPT-6 Luna (efficient)' },
    { value: 'gpt-6.3-astra', label: 'GPT-6.3 Astra (advanced)' },
  ],
  anthropic: [
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fast)' },
    { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  ],
};

const RESPONSE_LANGUAGES: Array<{ code: ResponseLanguage; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية' },
];

export const DisasterAiAssistant: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'init-1',
      role: 'model',
      text: 'Global Disaster Command Emergency Intelligence Core online. I can assist with civil defense triage, evacuation routes, search grounding for live disaster bulletins, and Google Maps shelter navigation. How can I assist you?',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [inputQuery, setInputQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [role, setRole] = useState<AssistantRole>('commander');
  const [provider, setProvider] = useState<AssistantProvider>('gemini');
  const [model, setModel] = useState<AssistantModel>('gemini-3.5-flash');
  const [responseLanguage, setResponseLanguage] = useState<ResponseLanguage>(() => {
    try {
      const saved = localStorage.getItem('disaster_pulse_assistant_language');
      return RESPONSE_LANGUAGES.find(language => language.code === saved)?.code ?? 'en';
    } catch {
      return 'en';
    }
  });
  const [useSearch, setUseSearch] = useState<boolean>(true);
  const [useMaps, setUseMaps] = useState<boolean>(false);
  
  // Audio Transcription state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<any>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom of conversation
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  useEffect(() => {
    try {
      localStorage.setItem('disaster_pulse_assistant_language', responseLanguage);
    } catch (error) {
      console.warn('Could not save assistant language preference:', error);
    }
  }, [responseLanguage]);

  // Audio Recording with Microphone
  const startRecording = async () => {
    setMicError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicError('Microphone recording is not supported on this device/browser.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];

      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        // Stop all audio tracks
        stream.getTracks().forEach(track => track.stop());

        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        await handleAudioTranscribe(audioBlob);
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);

      recordTimerRef.current = setInterval(() => {
        setRecordingSeconds(prev => prev + 1);
      }, 1000);
    } catch (err: any) {
      console.error('Microphone access denied or error:', err);
      setMicError(err?.message ? `Microphone access error: ${err.message}` : 'Microphone permission denied.');
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
    }
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const handleAudioTranscribe = async (audioBlob: Blob) => {
    setIsTranscribing(true);
    try {
      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onloadend = async () => {
        const base64Data = (reader.result as string).split(',')[1];
        if (!base64Data) {
          setIsTranscribing(false);
          return;
        }

        const res = await fetch((await import('../utils/api')).apiUrl('/api/transcribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: base64Data,
            mimeType: 'audio/webm',
          }),
        });

        const data = await res.json();
        if (data.text) {
          setInputQuery(prev => (prev ? `${prev} ${data.text}` : data.text));
        }
        setIsTranscribing(false);
      };
    } catch (error) {
      console.error('Transcription error:', error);
      setIsTranscribing(false);
    }
  };

  // Submit User Message to Gemini
  const handleSendMessage = async (textToSend?: string, groundingMode?: GroundingMode) => {
    const text = (textToSend || inputQuery).trim();
    if (!text || isLoading) return;

    const shouldUseMaps = groundingMode ? groundingMode === 'maps' : useMaps;
    const shouldUseSearch = groundingMode ? groundingMode === 'search' : useSearch;
    if (groundingMode) {
      setUseMaps(shouldUseMaps);
      setUseSearch(shouldUseSearch);
    }

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages(prev => [...prev, userMsg]);
    setInputQuery('');
    setIsLoading(true);

    try {
      // Optional: Get user geolocation for Google Maps Grounding
      let userLocation: { latitude: number; longitude: number } | undefined;
      if (shouldUseMaps && 'geolocation' in navigator) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 });
          });
          userLocation = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          };
        } catch {
          // Default or fallback location if permission denied
        }
      }

      // Convert history for API
      const history = messages.slice(-8).map(m => ({
        role: m.role,
        text: m.text,
      }));

      const res = await fetch((await import('../utils/api')).apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history,
          provider,
          model,
          role,
          responseLanguage,
          useSearch: shouldUseSearch && !shouldUseMaps,
          useMaps: shouldUseMaps,
          userLocation,
        }),
      });

      const responseText = await res.text();
      let data: {
        error?: string;
        text?: string;
        groundingSources?: ChatMessage['groundingSources'];
      };
      try {
        data = JSON.parse(responseText);
      } catch {
        if (!res.ok) {
          throw new Error(`AI server failed with HTTP ${res.status} and returned a non-JSON response. Check the Vercel deployment's Runtime Logs.`);
        }
        throw new Error('AI server returned an invalid response.');
      }

      if (!res.ok) {
        throw new Error(data.error || `Failed to receive a ${PROVIDER_LABELS[provider]} response.`);
      }

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        role: 'model',
        text: data.text || 'No response text received.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        groundingSources: data.groundingSources,
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (error: any) {
      const errorMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        role: 'model',
        text: `⚠️ Emergency transmission error: ${error?.message || 'Server communication failed.'}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const clearChat = () => {
    setMessages([
      {
        id: `init-${Date.now()}`,
        role: 'model',
        text: 'Session history purged. Global Disaster Command Emergency Intelligence Core ready for new directive.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const samplePrompts: Array<{ title: string; prompt: string; detail: string; grounding?: GroundingMode }> = [
    { title: 'Earthquake safety', prompt: 'What are the primary structural evacuation protocols for an M7.5 earthquake?', detail: 'Immediate actions and safer locations' },
    { title: 'Volcanic ash exposure', prompt: 'What first aid should I give after someone breathes volcanic ash or gets ash in their eyes? Include immediate steps and symptoms that need urgent medical care.', detail: 'Protective steps and when to seek care' },
    { title: 'Find nearby shelters', prompt: 'Locate nearest disaster relief shelters & critical healthcare hubs with Google Maps', detail: 'Use map grounding for local places', grounding: 'maps' },
    { title: 'Latest hazard advisory', prompt: 'Search latest live civil defense advisory for active Pacific Ring of Fire storms', detail: 'Search for current official updates', grounding: 'search' },
  ];

  return (
    <section className="mx-auto flex h-[min(760px,calc(100dvh-190px))] min-h-[440px] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-800/90 bg-slate-950 shadow-[0_24px_70px_rgba(0,0,0,0.35)]">
      <header className="shrink-0 border-b border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/30">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-400/10 text-amber-300 shadow-inner shadow-amber-400/10">
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300">Disaster Pulse AI</span>
                <span className="rounded-full border border-slate-700 bg-slate-950/70 px-2 py-0.5 text-[10px] font-medium text-slate-400">{model}</span>
              </div>
              <h2 className="mt-0.5 text-base font-bold tracking-tight text-white sm:text-lg">Disaster response assistant</h2>
              <p className="mt-0.5 text-xs text-slate-400">Ask about hazards, preparedness, and evacuation guidance.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1 text-[10px] font-medium text-emerald-300 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {useMaps ? 'Maps context' : useSearch ? 'Search context' : 'General answers'}
            </span>
            <button
              onClick={clearChat}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 text-xs font-medium text-slate-400 transition hover:border-slate-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              title="Clear conversation thread"
              aria-label="Clear conversation"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-800/80 bg-slate-950/35 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Response mode</p>
            <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/80 p-1">
            <button
              onClick={() => setRole('commander')}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                role === 'commander'
                  ? 'bg-amber-400 text-slate-950 shadow-sm shadow-amber-950/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              Commander
            </button>
            <button
              onClick={() => setRole('medic')}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                role === 'medic'
                  ? 'bg-rose-500 text-white shadow-sm shadow-rose-950/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <HeartPulse className="h-3.5 w-3.5" />
              Medical Triage
            </button>
            <button
              onClick={() => setRole('evacuation')}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                role === 'evacuation'
                  ? 'bg-sky-400 text-slate-950 shadow-sm shadow-sky-950/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              Evacuation Route
            </button>
          </div>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-500">
              AI provider
              <select
                value={provider}
                onChange={(e) => {
                  const nextProvider = e.target.value as AssistantProvider;
                  setProvider(nextProvider);
                  setModel(MODEL_OPTIONS[nextProvider][0].value);
                  if (nextProvider !== 'gemini') {
                    setUseMaps(false);
                    setUseSearch(false);
                  }
                }}
                className="h-9 min-w-[125px] rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-[11px] text-slate-200 outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
              >
                <option value="gemini">Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Claude (Anthropic)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-500">
              AI model
              <select
                value={model}
                onChange={(e) => setModel(e.target.value as AssistantModel)}
                className="h-9 min-w-[170px] rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-[11px] text-slate-200 outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
              >
                {MODEL_OPTIONS[provider].map(option => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-500" htmlFor="assistant-response-language">
              Reply language
              <select
                id="assistant-response-language"
                value={responseLanguage}
                onChange={(e) => setResponseLanguage(e.target.value as ResponseLanguage)}
                className="h-9 min-w-[112px] rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-[11px] text-slate-200 outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
              >
                {RESPONSE_LANGUAGES.map(language => <option key={language.code} value={language.code}>{language.label}</option>)}
              </select>
            </label>
            <p className="basis-full text-[10px] text-slate-500">
              OpenAI and Claude require their own server API keys and may incur separate usage charges.
            </p>
          </div>
        </div>
      </header>

      {/* Grounding & Capability Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/45 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">Live context</span>

          {/* Google Search Grounding Toggle */}
          <button
            onClick={() => {
              setUseSearch(!useSearch);
              if (!useSearch) setUseMaps(false);
            }}
            aria-pressed={useSearch && !useMaps}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
              useSearch && !useMaps
                ? 'bg-emerald-950/50 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            <Search className="w-3 h-3" />
            <span>{provider === 'gemini' ? 'Google Search Grounding' : 'Web Search Grounding'}</span>
          </button>

          {/* Google Maps Grounding Toggle */}
          <button
            disabled={provider !== 'gemini'}
            onClick={() => {
              if (provider !== 'gemini') return;
              setUseMaps(!useMaps);
              if (!useMaps) setUseSearch(false);
            }}
            aria-pressed={useMaps}
            title={provider === 'gemini' ? 'Google Maps grounding' : 'Google Maps grounding is available with Gemini'}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              provider !== 'gemini'
                ? 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-600'
                : useMaps
                  ? 'cursor-pointer bg-sky-950/50 text-sky-300 border-sky-500/40'
                  : 'cursor-pointer bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            <MapPin className="w-3 h-3" />
            <span>Google Maps Grounding</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
          <Sparkles className="h-3 w-3 text-amber-400/80" />
          <span>{useMaps ? 'Location-aware place results' : useSearch ? 'Web-grounded answers' : 'AI knowledge'}</span>
        </div>
      </div>

      {/* Scrollable Conversation Thread */}
      <div ref={scrollRef} aria-live="polite" className="flex-1 min-h-0 space-y-5 overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(30,41,59,0.35),transparent_65%)] p-4 sm:p-6">
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 sm:gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
            >
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold ${
                  isUser
                    ? 'bg-amber-400 text-slate-950 shadow-lg shadow-amber-950/30'
                    : 'border border-amber-400/20 bg-amber-400/10 text-amber-300'
                }`}
              >
                {isUser ? 'YOU' : <Bot className="w-4 h-4" />}
              </div>

              <div
                className={`max-w-[88%] rounded-2xl p-3.5 text-[13px] leading-6 sm:max-w-[78%] sm:p-4 ${
                  isUser
                    ? 'rounded-tr-md border border-amber-400/25 bg-gradient-to-br from-amber-500/10 to-amber-950/20 text-amber-50 shadow-lg shadow-black/10'
                    : 'rounded-tl-md border border-slate-800 bg-slate-900/80 text-slate-200 shadow-lg shadow-black/10'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-slate-700/60 pb-2 text-[10px] text-slate-500">
                  <span className="font-semibold text-slate-400">{isUser ? 'You' : 'Disaster Pulse AI'}</span>
                  <time className="shrink-0 font-mono">{msg.timestamp}</time>
                </div>

                <div className="whitespace-pre-wrap break-words">{msg.text}</div>

                {/* Grounding Citations & Direct Google Maps / Search Links */}
                {msg.groundingSources && msg.groundingSources.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-slate-700/70 pt-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      <ExternalLink className="w-3 h-3" />
                      <span>Verified Grounding Intelligence Sources</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.groundingSources.map((source, idx) => (
                        <a
                          key={idx}
                          href={source.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[10px] text-sky-300 transition hover:border-sky-500/50 hover:bg-slate-900 hover:text-sky-200"
                        >
                          {source.type === 'map' ? (
                            <MapPin className="w-2.5 h-2.5 text-rose-400" />
                          ) : (
                            <Search className="w-2.5 h-2.5 text-amber-400" />
                          )}
                          <span className="max-w-[200px] truncate">{source.title}</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-70" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {isLoading && (
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400 shrink-0">
              <RefreshCw className="w-4 h-4 animate-spin" />
            </div>
            <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-slate-800 bg-slate-900/80 p-3.5 text-xs text-slate-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400"></span>
              <span>Preparing a response…</span>
            </div>
          </div>
        )}

      {/* Suggested Prompt Chips */}
      {messages.length === 1 && (
        <div className="ml-11 space-y-2.5 sm:ml-12">
          <div>
            <p className="text-xs font-semibold text-slate-200">What can I help with?</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Choose a starting point or write your own question.</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {samplePrompts.map(({ title, prompt, detail, grounding }) => (
              <button
                key={title}
                disabled={grounding === 'maps' && provider !== 'gemini'}
                onClick={() => handleSendMessage(prompt, grounding)}
                className="group rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-left transition hover:border-amber-400/40 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="block text-xs font-semibold text-slate-200 group-hover:text-amber-200">{title}</span>
                <span className="mt-1 block text-[10px] leading-relaxed text-slate-500">{detail}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      </div>

      {/* Bottom Input Area with Audio Transcription Microphone */}
      <footer className="shrink-0 border-t border-slate-800 bg-slate-950/95 p-3.5 sm:p-4">
        <p className="mb-2.5 flex items-center gap-1.5 text-[10px] text-slate-500">
          <ShieldAlert className="h-3 w-3 text-amber-400/80" />
          For immediate danger, contact local emergency services and follow official alerts.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="flex items-center gap-2"
        >
          {/* Audio Recording Toggle */}
          <button
            type="button"
            onClick={isRecording ? stopRecording : startRecording}
            aria-label={isRecording ? 'Stop voice recording' : 'Start voice recording'}
            className={`flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              isRecording
                ? 'bg-rose-600 text-white border-rose-500 animate-pulse'
                : 'bg-slate-900 text-slate-300 hover:text-white border-slate-800 hover:border-slate-700'
            }`}
            title={isRecording ? 'Stop Recording' : 'Voice Input (Microphone Transcribe)'}
          >
            {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {isRecording && (
              <span className="text-[11px] font-mono font-bold">
                {recordingSeconds}s
              </span>
            )}
          </button>

          {/* Text Input Field */}
          <div className="flex-1 relative">
            <input
              type="text"
              value={inputQuery}
              onChange={(e) => setInputQuery(e.target.value)}
              placeholder={
                isTranscribing
                  ? 'Transcribing speech with gemini-3.5-transcribe...'
                  : isRecording
                  ? 'Listening to microphone... Speak clearly...'
                  : 'Ask about emergency protocols, evacuation coordinates, or medical triage...'
              }
              disabled={isRecording || isTranscribing}
              className="h-11 w-full rounded-xl border border-slate-700 bg-slate-900 px-4 pr-28 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/15 disabled:opacity-70"
            />
            {isTranscribing && (
              <div className="absolute right-3 top-3 flex items-center gap-1 text-[10px] font-medium text-amber-300">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Transcribing...</span>
              </div>
            )}
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={!inputQuery.trim() || isLoading}
            aria-label="Send message"
            title="Send message"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              inputQuery.trim() && !isLoading
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow-md shadow-amber-500/20'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        {micError && (
          <div role="alert" className="mt-2 flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-950/40 px-2.5 py-2 text-[11px] text-rose-300">
            <span>⚠️ {micError}</span>
            <button
              onClick={() => setMicError(null)}
              className="text-xs text-rose-300 hover:text-white cursor-pointer ml-2"
            >
              ✕
            </button>
          </div>
        )}
      </footer>
    </section>
  );
};
