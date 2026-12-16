/**
 * OpenRouter client for speech-to-text transcription with audio-capable chat
 * models (e.g. GPT-6.3 Astra). Uses the OpenAI-compatible chat-completions
 * endpoint with an `input_audio` content part. Prompt, audio format, effort
 * and output cap come from `openai-audio-request.ts`, shared with the direct
 * OpenAI route.
 */

import type { TranscriptionUsage } from '../shared/types';
import { TranscribeRequestOptions } from './gemini';
import { postJsonWithRetry } from './json-post-retry';
import {
  audioFormatForMimeType,
  buildOpenAiModelPrompt,
  OPENAI_MODEL_MAX_OUTPUT_TOKENS,
  OPENAI_MODEL_PROMPT_CACHE_OPTIONS,
  OPENAI_MODEL_REASONING_EFFORT,
} from './openai-audio-request';

export { audioFormatForMimeType };

export const OPENROUTER_CHAT_COMPLETIONS_URL = 'https://openrouter.ai/api/v1/chat/completions';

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
    reasoning: { effort: OPENAI_MODEL_REASONING_EFFORT },
    max_tokens: OPENAI_MODEL_MAX_OUTPUT_TOKENS,
    stream: false,
    prompt_cache_options: OPENAI_MODEL_PROMPT_CACHE_OPTIONS,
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
  const prompt = buildOpenAiModelPrompt(options);
  const requestBody = JSON.stringify(
    buildOpenRouterRequestBody(model, prompt, audioBase64, options?.mimeType)
  );

  console.log('[OpenRouter] transcription request:', {
    model,
    promptLength: prompt.length,
    format: audioFormatForMimeType(options?.mimeType),
    previousTranscriptsCount: options?.previousTranscripts?.length ?? 0,
  });

  return postJsonWithRetry({
    url: OPENROUTER_CHAT_COMPLETIONS_URL,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'X-Title': 'Nerd Dictum',
    },
    body: requestBody,
    signal: options?.signal,
    logTag: '[OpenRouter]',
    provider: 'OpenRouter',
    parse: (raw) => {
      const data = raw as OpenRouterResponse;
      const text = extractOpenRouterTranscript(data);
      const usage = extractOpenRouterUsage(data, model);
      console.log('[OpenRouter] usage:', usage);
      return { text, usage };
    },
  });
}
