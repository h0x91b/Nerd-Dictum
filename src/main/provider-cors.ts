/**
 * Transcription requests run as `fetch` from the renderer, so Chromium
 * enforces CORS on them. OpenAI's preflight allows any origin, but its error
 * responses (verified: 401 for a bad key) carry no Access-Control-Allow-Origin
 * header. Chromium then hides the response and fetch rejects with
 * "TypeError: Failed to fetch" — the app could only say "Network error"
 * instead of "Invalid OpenAI API key".
 *
 * Main patches the header onto provider responses that lack it, so the
 * renderer can read the real status and error body. Requests are
 * non-credentialed, so a wildcard is enough.
 */

export const PROVIDER_CORS_URL_PATTERNS = [
  'https://api.openai.com/*',
  'https://openrouter.ai/*',
  'https://generativelanguage.googleapis.com/*',
];

export type ResponseHeaders = Record<string, string[] | string>;

export function withCorsAllowOrigin(headers: ResponseHeaders | undefined): ResponseHeaders {
  const result: ResponseHeaders = { ...(headers ?? {}) };
  const hasAllowOrigin = Object.keys(result).some((key) => key.toLowerCase() === 'access-control-allow-origin');
  if (!hasAllowOrigin) {
    result['Access-Control-Allow-Origin'] = ['*'];
  }
  return result;
}
