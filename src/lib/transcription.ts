/**
 * Routes a transcription to the backend that serves the selected model:
 * Gemini direct for Gemini ids, OpenRouter for `vendor/model` ids.
 */

import { transcribeAudio, TranscribeRequestOptions } from './gemini';
import { isOpenRouterModel, transcribeAudioOpenRouter } from './openrouter';

export interface TranscriptionSettings {
  apiKey: string;
  openRouterApiKey?: string;
  model: string;
}

/** The API key the selected model needs ('' when it is not configured). */
export function apiKeyForModel(settings: TranscriptionSettings): string {
  return isOpenRouterModel(settings.model) ? settings.openRouterApiKey || '' : settings.apiKey;
}

/** Human-readable name of the key the selected model needs. */
export function apiKeyLabelForModel(model: string): string {
  return isOpenRouterModel(model) ? 'OpenRouter API key' : 'API key';
}

export function transcribe(
  audioBase64: string,
  settings: TranscriptionSettings,
  options?: TranscribeRequestOptions
): Promise<string> {
  const apiKey = apiKeyForModel(settings);
  if (isOpenRouterModel(settings.model)) {
    return transcribeAudioOpenRouter(audioBase64, apiKey, settings.model, options);
  }
  return transcribeAudio(audioBase64, apiKey, settings.model, options);
}
