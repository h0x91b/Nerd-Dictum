/**
 * Request shaping shared by every route that sends audio to an OpenAI audio
 * model (GPT-6.3 Astra via OpenRouter, and via the OpenAI API directly):
 * the prompt, the audio format, the reasoning effort and the output cap.
 *
 * Both routes build their request from here, so a change to the prompt or
 * these knobs reaches both. Audio prep (16 kHz mono WAV, see
 * `AudioRecorder.getWavBase64`) is shared through `modelNeedsWav`.
 */

import type { TranscribeOptions } from './gemini';
import { buildOpenRouterPrompt } from './openrouter-prompt';

/** Reasoning effort sent with every OpenAI-model transcription request. */
export const OPENAI_MODEL_REASONING_EFFORT = 'low';

/**
 * Output cap (reasoning + transcript). Without it OpenRouter reserves credit
 * for the model maximum (65536 for GPT-6.3 Astra) and rejects keys with a
 * lower spend limit with 402. A 15-minute dictation is ~2.5k words, roughly
 * 5–8k tokens in Russian/Hebrew, so 16k leaves room for low-effort reasoning.
 */
export const OPENAI_MODEL_MAX_OUTPUT_TOKENS = 16384;

/**
 * The transcription prompt for OpenAI audio models, on every route: the
 * compact prompt from `openrouter-prompt.ts` (text tokens cost the same as
 * audio on Astra, so the shorter prompt is cheaper on both routes).
 */
export function buildOpenAiModelPrompt(options?: TranscribeOptions): string {
  return buildOpenRouterPrompt(options);
}

/**
 * Opt out of implicit prompt caching. Once a request passes 1024 tokens
 * (dictations longer than ~25-40 s) OpenAI writes the whole user message to
 * the cache at 1.25x the input price ($10/M vs $8/M on Astra), and a one-shot
 * dictation never reads it back. Explicit mode with no breakpoints writes
 * nothing: a measured 60 s clip cost $0.025664 by default and $0.022360 with
 * this (-13%). OpenRouter forwards the field to OpenAI unchanged.
 */
export const OPENAI_MODEL_PROMPT_CACHE_OPTIONS = { mode: 'explicit' } as const;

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

/** Maps a recording mime type to the chat-completions `input_audio.format`. */
export function audioFormatForMimeType(mimeType?: string): string {
  if (!mimeType) return 'wav';
  const bare = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_TO_FORMAT[bare] || bare.replace(/^audio\//, '') || 'wav';
}

const FORMAT_TO_MEDIA_TYPE: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
};

/**
 * Media type for a Responses API `input_audio` data URL. OpenAI documents
 * wav, mp3, m4a, webm, ogg (and raw pcm); aliases like audio/x-wav are
 * normalised to the documented type.
 */
export function audioMediaTypeForMimeType(mimeType?: string): string {
  return FORMAT_TO_MEDIA_TYPE[audioFormatForMimeType(mimeType)] ?? 'audio/wav';
}
