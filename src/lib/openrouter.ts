/**
 * OpenRouter client for speech-to-text transcription with audio-capable chat
 * models (e.g. GPT-6.3 Astra). Uses the OpenAI-compatible chat-completions
 * endpoint with an `input_audio` content part and a compact version of the
 * Gemini prompt (`buildOpenRouterPrompt`): text tokens are billed like audio.
 */

import type { TranscriptionUsage } from '../shared/types';
import {
  ApiResponseError,
  TranscribeRequestOptions,
  TranscriptionCancelledError,
  waitForRetryDelayMs,
} from './gemini';
import { buildOpenRouterPrompt } from './openrouter-prompt';

export const OPENROUTER_CHAT_COMPLETIONS_URL = 'https://openrouter.ai/api/v1/chat/completions';

/** Reasoning effort sent with every OpenRouter transcription request. */
export const OPENROUTER_REASONING_EFFORT = 'low';

/**
 * Output cap (reasoning + transcript). Without it OpenRouter reserves credit
 * for the model maximum (65536 for GPT-6.3 Astra) and rejects keys with a
 * lower spend limit with 402. A 15-minute dictation is ~2.5k words, roughly
 * 5–8k tokens in Russian/Hebrew, so 16k leaves room for low-effort reasoning.
 */
export const OPENROUTER_MAX_TOKENS = 16384;

export interface OpenRouterModelOption {
  id: string;
  displayName: string;
}

/** OpenRouter models offered in the settings dropdown. */
export const OPENROUTER_MODELS: OpenRouterModelOption[] = [
  { id: 'openai/gpt-6.3-astra', displayName: 'GPT-6.3 Astra (OpenRouter)' },
];

/**
 * OpenRouter model ids are always `vendor/model`; Gemini model ids never
 * contain a slash. A slash therefore routes the request to OpenRouter.
 */
export function isOpenRouterModel(model: string | undefined): boolean {
  return Boolean(model && model.includes('/'));
}

const INITIAL_TIMEOUT_MS = 30000;
const RETRY_TIMEOUT_MS = 120000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1000;
const AUTH_ERROR_STATUSES = new Set([401, 403]);

const MIME_TO_FORMAT: Record<string, string> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp3': 'mp3',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
  'audio/aiff': 'aiff',
};

/** Maps a recording mime type to OpenRouter's `input_audio.format`. */
export function audioFormatForMimeType(mimeType?: string): string {
  if (!mimeType) return 'wav';
  const bare = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_TO_FORMAT[bare] || bare.replace(/^audio\//, '') || 'wav';
}

export function buildOpenRouterRequestBody(
  model: string,
  prompt: string,
  audioBase64: string,
  mimeType?: string
) {
  return {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          {
            type: 'input_audio',
            input_audio: {
              data: audioBase64,
              format: audioFormatForMimeType(mimeType),
            },
          },
        ],
      },
    ],
    reasoning: { effort: OPENROUTER_REASONING_EFFORT },
    max_tokens: OPENROUTER_MAX_TOKENS,
    stream: false,
  };
}

export interface TranscriptionResult {
  text: string;
  usage?: TranscriptionUsage;
}

interface OpenRouterResponse {
  id?: string;
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
  };
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }> | null;
      refusal?: string | null;
    };
    finish_reason?: string | null;
    error?: { message?: string; code?: number | string };
  }>;
  error?: {
    message?: string;
    code?: number | string;
  };
}

/** Usage + exact cost from an OpenRouter response (`usage.cost` is in USD). */
export function extractOpenRouterUsage(
  data: OpenRouterResponse,
  requestedModel: string
): TranscriptionUsage {
  const usage: TranscriptionUsage = { model: data.model || requestedModel };
  if (typeof data.usage?.cost === 'number') usage.costUsd = data.usage.cost;
  if (typeof data.usage?.prompt_tokens === 'number') usage.promptTokens = data.usage.prompt_tokens;
  if (typeof data.usage?.completion_tokens === 'number') {
    usage.completionTokens = data.usage.completion_tokens;
  }
  if (data.id) usage.generationId = data.id;
  return usage;
}

export function extractOpenRouterTranscript(data: OpenRouterResponse): string {
  if (data.error) {
    throw new Error(data.error.message || 'OpenRouter error');
  }

  const choice = data.choices?.[0];
  if (choice?.error) {
    throw new Error(choice.error.message || 'OpenRouter provider error');
  }

  const content = choice?.message?.content;
  const text = Array.isArray(content)
    ? content.map((part) => part.text ?? '').join('')
    : content ?? '';

  if (!text.trim()) {
    if (choice?.message?.refusal) {
      throw new Error(`Transcription failed: model refused (${choice.message.refusal})`);
    }
    if (choice?.finish_reason && choice.finish_reason !== 'stop') {
      throw new Error(
        `Transcription failed: model stopped with finish_reason=${choice.finish_reason}.`
      );
    }
    throw new Error('Empty response from API');
  }

  return text.trim();
}

export async function transcribeAudioOpenRouter(
  audioBase64: string,
  apiKey: string,
  model: string,
  options?: TranscribeRequestOptions
): Promise<TranscriptionResult> {
  const requestSignal = options?.signal;
  const prompt = buildOpenRouterPrompt(options);
  const requestBody = JSON.stringify(
    buildOpenRouterRequestBody(model, prompt, audioBase64, options?.mimeType)
  );

  console.log('[OpenRouter] transcription request:', {
    model,
    promptLength: prompt.length,
    format: audioFormatForMimeType(options?.mimeType),
    previousTranscriptsCount: options?.previousTranscripts?.length ?? 0,
  });

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const timeoutMs = attempt === 0 ? INITIAL_TIMEOUT_MS : RETRY_TIMEOUT_MS;

    try {
      if (requestSignal?.aborted) {
        throw new TranscriptionCancelledError();
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const abortHandler = requestSignal ? () => controller.abort() : null;
      if (requestSignal && abortHandler) {
        requestSignal.addEventListener('abort', abortHandler, { once: true });
      }

      try {
        const response = await fetch(OPENROUTER_CHAT_COMPLETIONS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'X-Title': 'Nerd Dictum',
          },
          body: requestBody,
          signal: controller.signal,
        });

        if (AUTH_ERROR_STATUSES.has(response.status)) {
          const body = await response.text();
          throw new ApiResponseError('Invalid or missing API key', response.status, body);
        }

        if (response.status >= 400 && response.status < 500) {
          const body = await response.text();
          let message = 'Bad request';
          try {
            message = JSON.parse(body).error?.message || message;
          } catch {
            // Not JSON — keep the generic message, raw body goes to the error window
          }
          // Prefix keeps it non-retryable and classifiable regardless of provider wording
          throw new ApiResponseError(
            message === 'Bad request' ? message : `Bad request: ${message}`,
            response.status,
            body
          );
        }

        if (!response.ok) {
          const body = await response.text();
          throw new ApiResponseError(`HTTP error: ${response.status}`, response.status, body);
        }

        const data: OpenRouterResponse = await response.json();
        const text = extractOpenRouterTranscript(data);
        const usage = extractOpenRouterUsage(data, model);
        console.log('[OpenRouter] usage:', usage);
        return { text, usage };
      } finally {
        clearTimeout(timeoutId);
        if (requestSignal && abortHandler) {
          requestSignal.removeEventListener('abort', abortHandler);
        }
      }
    } catch (error) {
      if (error instanceof TranscriptionCancelledError || requestSignal?.aborted) {
        throw new TranscriptionCancelledError();
      }

      lastError = error as Error;
      console.error(`[OpenRouter] Attempt ${attempt + 1} failed:`, {
        name: lastError.name,
        message: lastError.message,
        ...(lastError instanceof ApiResponseError && {
          statusCode: lastError.statusCode,
          responseBody: lastError.responseBody?.slice(0, 2000),
        }),
      });

      if (lastError.message.includes('API key') || lastError.message.startsWith('Bad request')) {
        throw lastError;
      }

      if (attempt < MAX_ATTEMPTS - 1) {
        await waitForRetryDelayMs(RETRY_DELAY_MS, requestSignal);
      }
    }
  }

  throw lastError || new Error('Transcription failed');
}
