/**
 * Direct OpenAI API client for speech-to-text with GPT-6.3 Astra, using the
 * user's own OpenAI key. Same prompt, audio format, reasoning effort and
 * output cap as the OpenRouter route (`openai-audio-request.ts`).
 *
 * Audio goes through the Responses API (`POST /v1/responses`) as an
 * `input_audio` item with a base64 data URL — the route OpenAI documents for
 * audio understanding ("Only GPT-6.3 Astra currently supports audio
 * understanding in the Responses API").
 *
 * OpenAI returns token counts but no price, so the cost is computed from
 * `usage` and the price table below.
 */

import type { TranscriptionUsage } from '../shared/types';
import { TranscribeRequestOptions } from './gemini';
import { postJsonWithRetry } from './json-post-retry';
import {
  audioMediaTypeForMimeType,
  buildOpenAiModelPrompt,
  OPENAI_MODEL_MAX_OUTPUT_TOKENS,
  OPENAI_MODEL_PROMPT_CACHE_OPTIONS,
  OPENAI_MODEL_REASONING_EFFORT,
} from './openai-audio-request';
import type { TranscriptionResult } from './openrouter';

export const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';

/**
 * Settings ids of direct-OpenAI models carry this prefix. It keeps them apart
 * from OpenRouter (`vendor/model`, always a slash) and Gemini (`gemini-*`).
 */
export const OPENAI_MODEL_PREFIX = 'openai:';

export interface OpenAiModelOption {
  id: string;
  displayName: string;
}

/** Direct-OpenAI models offered in the settings dropdown. */
export const OPENAI_MODELS: OpenAiModelOption[] = [
  { id: 'openai:gpt-6.3-astra', displayName: 'GPT-6.3 Astra (OpenAI)' },
];

export function isOpenAiModel(model: string | undefined): boolean {
  return Boolean(model && model.startsWith(OPENAI_MODEL_PREFIX));
}

/** `openai:gpt-6.3-astra` → `gpt-6.3-astra`, the id the OpenAI API expects. */
export function toOpenAiApiModel(model: string): string {
  return isOpenAiModel(model) ? model.slice(OPENAI_MODEL_PREFIX.length) : model;
}

interface TokenRates {
  input: number;
  cachedInput: number;
  cacheWrite30m: number;
  cacheWrite12h: number;
  output: number;
}

export interface OpenAiModelPricing extends TokenRates {
  /** Above this many input tokens the long-context rates apply to the whole request */
  longContextThreshold?: number;
  longContext?: TokenRates;
}

/**
 * USD per 1M tokens, Standard tier.
 * Source: OpenAI API pricing, https://developers.openai.com/api/docs/pricing
 * (gpt-6.3-astra row, checked 2026-12-16): input $8, cached input $0.40,
 * cache writes $10 (30 min) / $20 (12 h), output $40; above 272k input tokens
 * $16 / $0.80 / $20 / $40 / $60 for the whole request.
 *
 * Audio input is billed at the text input rate. `usage.input_tokens` already
 * counts audio at the billed 20 tokens/s (the documented 2× audio multiplier
 * is included — measured: 60 s of audio adds ~1,220 input tokens), so no
 * extra multiplier is applied here. Reasoning tokens are part of
 * `output_tokens` and billed as output.
 */
export const OPENAI_PRICING: Record<string, OpenAiModelPricing> = {
  'gpt-6.3-astra': {
    input: 8,
    cachedInput: 0.4,
    cacheWrite30m: 10,
    cacheWrite12h: 20,
    output: 40,
    longContextThreshold: 272000,
    longContext: { input: 16, cachedInput: 0.8, cacheWrite30m: 20, cacheWrite12h: 40, output: 60 },
  },
};

export interface OpenAiUsage {
  input_tokens?: number;
  input_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
    cache_write_tokens_details?: {
      ttl_30m_tokens?: number;
      ttl_12h_tokens?: number;
    };
  };
  output_tokens?: number;
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
  total_tokens?: number;
}

/**
 * Price multiplier per `service_tier` the response reports. Fast mode
 * (formerly Priority; `fast` or `priority`) is "twice the Standard rate"
 * (same pricing page, Fast table: $16 / $0.80 / $80 for gpt-6.3-astra). The
 * app never requests it, but a project-level "Project Service Tier: Fast"
 * setting in the OpenAI dashboard applies it silently.
 */
const SERVICE_TIER_MULTIPLIER: Record<string, number> = { fast: 2, priority: 2 };

/**
 * USD cost of one request from its `usage`, or undefined for a model with no
 * price entry. Ordinary input = input − cached − cache writes; each part is
 * billed at its own rate (cache writes replace, not add to, the input rate).
 */
export function computeOpenAiCostUsd(
  apiModel: string,
  usage: OpenAiUsage | undefined,
  serviceTier?: string
): number | undefined {
  const pricing = OPENAI_PRICING[apiModel];
  if (!pricing || !usage) return undefined;

  const inputTokens = usage.input_tokens ?? 0;
  const outputTokens = usage.output_tokens ?? 0;
  const details = usage.input_tokens_details;
  const cached = details?.cached_tokens ?? 0;
  const writeTotal = details?.cache_write_tokens ?? 0;
  // Without the per-lifetime split every write is the default 30-minute one
  const write12h = details?.cache_write_tokens_details?.ttl_12h_tokens ?? 0;
  const write30m = details?.cache_write_tokens_details ? details.cache_write_tokens_details.ttl_30m_tokens ?? 0 : writeTotal;
  const ordinaryInput = Math.max(0, inputTokens - cached - write30m - write12h);

  const rates =
    pricing.longContext && pricing.longContextThreshold !== undefined && inputTokens > pricing.longContextThreshold
      ? pricing.longContext
      : pricing;

  const tierMultiplier = SERVICE_TIER_MULTIPLIER[serviceTier ?? ''] ?? 1;

  return (
    ((ordinaryInput * rates.input +
      cached * rates.cachedInput +
      write30m * rates.cacheWrite30m +
      write12h * rates.cacheWrite12h +
      outputTokens * rates.output) *
      tierMultiplier) /
    1_000_000
  );
}

export function buildOpenAiRequestBody(
  apiModel: string,
  prompt: string,
  audioBase64: string,
  mimeType?: string
) {
  return {
    model: apiModel,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          {
            type: 'input_audio',
            audio_url: `data:${audioMediaTypeForMimeType(mimeType)};base64,${audioBase64}`,
          },
        ],
      },
    ],
    reasoning: { effort: OPENAI_MODEL_REASONING_EFFORT },
    max_output_tokens: OPENAI_MODEL_MAX_OUTPUT_TOKENS,
    // Dictations are one-shot: do not keep them on OpenAI's side for 30 days
    store: false,
    prompt_cache_options: OPENAI_MODEL_PROMPT_CACHE_OPTIONS,
  };
}

interface OpenAiResponse {
  id?: string;
  model?: string;
  status?: string;
  service_tier?: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string; code?: string } | null;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string; refusal?: string }>;
  }>;
  usage?: OpenAiUsage;
}

export function extractOpenAiTranscript(data: OpenAiResponse): string {
  if (data.error) {
    throw new Error(data.error.message || 'OpenAI error');
  }

  const parts = (data.output ?? [])
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content ?? []);
  const text = parts
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text ?? '')
    .join('');

  if (!text.trim()) {
    const refusal = parts.find((part) => part.type === 'refusal')?.refusal;
    if (refusal) {
      throw new Error(`Transcription failed: model refused (${refusal})`);
    }
    if (data.status && data.status !== 'completed') {
      const reason = data.incomplete_details?.reason;
      throw new Error(
        `Transcription failed: model stopped with status=${data.status}${reason ? ` (${reason})` : ''}.`
      );
    }
    throw new Error('Empty response from API');
  }

  return text.trim();
}

/** Token counts + computed USD cost from a Responses API reply. */
export function extractOpenAiUsage(data: OpenAiResponse, requestedModel: string): TranscriptionUsage {
  const apiModel = toOpenAiApiModel(requestedModel);
  const usage: TranscriptionUsage = { model: requestedModel };
  const u = data.usage;
  const cost = computeOpenAiCostUsd(apiModel, u, data.service_tier);
  if (cost !== undefined) {
    usage.costUsd = cost;
    usage.costEstimated = true;
  }
  if (typeof u?.input_tokens === 'number') usage.promptTokens = u.input_tokens;
  if (typeof u?.output_tokens === 'number') usage.completionTokens = u.output_tokens;
  const cached = u?.input_tokens_details?.cached_tokens;
  if (typeof cached === 'number' && cached > 0) usage.cachedTokens = cached;
  const written = u?.input_tokens_details?.cache_write_tokens;
  if (typeof written === 'number' && written > 0) usage.cacheWriteTokens = written;
  const reasoning = u?.output_tokens_details?.reasoning_tokens;
  if (typeof reasoning === 'number' && reasoning > 0) usage.reasoningTokens = reasoning;
  if (data.id) usage.generationId = data.id;
  return usage;
}

export async function transcribeAudioOpenAi(
  audioBase64: string,
  apiKey: string,
  model: string,
  options?: TranscribeRequestOptions
): Promise<TranscriptionResult> {
  const apiModel = toOpenAiApiModel(model);
  const prompt = buildOpenAiModelPrompt(options);
  const requestBody = JSON.stringify(buildOpenAiRequestBody(apiModel, prompt, audioBase64, options?.mimeType));

  console.log('[OpenAI] transcription request:', {
    model: apiModel,
    promptLength: prompt.length,
    mediaType: audioMediaTypeForMimeType(options?.mimeType),
    previousTranscriptsCount: options?.previousTranscripts?.length ?? 0,
  });

  return postJsonWithRetry({
    url: OPENAI_RESPONSES_URL,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: requestBody,
    signal: options?.signal,
    logTag: '[OpenAI]',
    provider: 'OpenAI',
    parse: (raw) => {
      const data = raw as OpenAiResponse;
      const text = extractOpenAiTranscript(data);
      const usage = extractOpenAiUsage(data, model);
      console.log('[OpenAI] usage:', usage, data.service_tier ? { serviceTier: data.service_tier } : {});
      return { text, usage };
    },
  });
}
