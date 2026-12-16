export type HoldToRecordKey =
  | 'LeftControl'
  | 'RightControl'
  | 'LeftAlt'
  | 'RightAlt'
  | 'LeftMeta'
  | 'RightMeta'
  | 'LeftShift'
  | 'RightShift';

export interface AppSettings {
  apiKey: string;
  /** OpenRouter key, used only when `model` is an OpenRouter `vendor/model` id */
  openRouterApiKey: string;
  /** OpenAI key, used only when `model` is a direct-OpenAI `openai:<model>` id */
  openAiApiKey: string;
  model: string;
  languages: string[];
  speechDomain: string;
  customDomainHint: string;
  customKeywords: string;
  microphoneDeviceId: string;
  silenceDetectionEnabled: boolean;
  silenceDurationMs: number;
  launchAtStartup: boolean;
  clarificationEnabled: boolean;
  previousTranscriptContextEnabled: boolean;
  soundEnabled: boolean;
  hotkey: string;
  widgetHidden: boolean;
  holdToRecordEnabled: boolean;
  holdToRecordKey: HoldToRecordKey;
  autoPasteEnabled: boolean;
}

export interface DailyStats {
  date: string; // ISO format: "2025-01-15"
  transcriptions: number;
  words: number;
  characters: number;
  recordingTimeMs: number;
  /** USD spent on paid backends (OpenRouter, OpenAI) that day; absent in older stats files */
  costUsd?: number;
}

/** Per-request usage reported by the transcription backend */
export interface TranscriptionUsage {
  model: string;
  /**
   * USD for the request: exact when the backend reports it (OpenRouter
   * `usage.cost`), computed from token counts and a price table otherwise
   * (direct OpenAI, see `costEstimated`)
   */
  costUsd?: number;
  /** True when `costUsd` was computed locally rather than reported by the backend */
  costEstimated?: boolean;
  promptTokens?: number;
  completionTokens?: number;
  /** Input tokens billed at the cached-input rate */
  cachedTokens?: number;
  /** Input tokens billed at the cache-write rate */
  cacheWriteTokens?: number;
  /** Reasoning tokens (already included in completionTokens) */
  reasoningTokens?: number;
  generationId?: string;
}

export interface StatsData {
  totalTranscriptions: number;
  totalWords: number;
  totalCharacters: number;
  totalRecordingTimeMs: number;
  /** USD spent on paid backends (OpenRouter, OpenAI); absent in older stats files */
  totalCostUsd?: number;
  firstUseDate: string; // ISO date
  lastUseDate: string; // ISO date
  dailyStats: DailyStats[];
}

export interface DerivedStats {
  averageWordsPerTranscription: number;
  mostActiveDay: string;
  timeSavedSeconds: number;
}

export type StatsWithDerived = StatsData & DerivedStats;
