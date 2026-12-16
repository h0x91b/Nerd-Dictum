/**
 * Routes a transcription to the backend that serves the selected model:
 * Gemini direct for Gemini ids, OpenRouter for `vendor/model` ids, the
 * OpenAI API directly for `openai:<model>` ids.
 */

import { transcribeAudio, TranscribeRequestOptions } from './gemini';
import { isOpenAiModel, transcribeAudioOpenAi } from './openai';
import { isOpenRouterModel, transcribeAudioOpenRouter, TranscriptionResult } from './openrouter';

export type { TranscriptionResult };

export type TranscriptionProvider = 'gemini' | 'openrouter' | 'openai';

export interface TranscriptionSettings {
  apiKey: string;
  openRouterApiKey?: string;
  openAiApiKey?: string;
  model: string;
}

export function providerForModel(model: string | undefined): TranscriptionProvider {
  if (isOpenAiModel(model)) return 'openai';
  if (isOpenRouterModel(model)) return 'openrouter';
  return 'gemini';
}

/**
 * OpenAI audio models (on either route) take WAV/MP3, not the recorder's
 * default webm/opus, so the recorder must keep a 16 kHz WAV copy for them.
 */
export function modelNeedsWav(model: string | undefined): boolean {
  return providerForModel(model) !== 'gemini';
}

/** The API key the selected model needs ('' when it is not configured). */
export function apiKeyForModel(settings: TranscriptionSettings): string {
  switch (providerForModel(settings.model)) {
    case 'openai':
      return settings.openAiApiKey || '';
    case 'openrouter':
      return settings.openRouterApiKey || '';
    default:
      return settings.apiKey;
  }
}

/** Human-readable name of the key the selected model needs. */
export function apiKeyLabelForModel(model: string): string {
  switch (providerForModel(model)) {
    case 'openai':
      return 'OpenAI API key';
    case 'openrouter':
      return 'OpenRouter API key';
    default:
      return 'API key';
  }
}

export async function transcribe(
  audioBase64: string,
  settings: TranscriptionSettings,
  options?: TranscribeRequestOptions
): Promise<TranscriptionResult> {
  const apiKey = apiKeyForModel(settings);
  switch (providerForModel(settings.model)) {
    case 'openai':
      return transcribeAudioOpenAi(audioBase64, apiKey, settings.model, options);
    case 'openrouter':
      return transcribeAudioOpenRouter(audioBase64, apiKey, settings.model, options);
    default: {
      // Gemini reports no price; usage carries only the model so stats stay uniform
      const text = await transcribeAudio(audioBase64, apiKey, settings.model, options);
      return { text, usage: { model: settings.model } };
    }
  }
}
