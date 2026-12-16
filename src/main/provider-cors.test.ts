import { describe, it, expect } from 'bun:test';
import { PROVIDER_CORS_URL_PATTERNS, withCorsAllowOrigin } from './provider-cors';

describe('withCorsAllowOrigin', () => {
  // Measured 2026-12-16: OpenAI answers a bogus key with 401 and no
  // Access-Control-Allow-Origin, so the renderer's fetch cannot read it and
  // throws "Failed to fetch" — shown to the user as a network error.
  const openAi401Headers = {
    'content-type': ['application/json; charset=utf-8'],
    'access-control-expose-headers': ['X-Request-ID, Server-Timing-Total'],
  };

  it('adds a wildcard allow-origin when the response has none', () => {
    const result = withCorsAllowOrigin(openAi401Headers);

    expect(result['Access-Control-Allow-Origin']).toEqual(['*']);
    expect(result['content-type']).toEqual(['application/json; charset=utf-8']);
  });

  it('does not touch a response that already allows the origin, whatever the header case', () => {
    const headers = { 'access-control-allow-origin': ['http://localhost:5173'] };
    const result = withCorsAllowOrigin(headers);

    expect(result).toEqual(headers);
  });

  it('handles missing headers', () => {
    expect(withCorsAllowOrigin(undefined)).toEqual({ 'Access-Control-Allow-Origin': ['*'] });
  });

  it('covers every transcription provider host', () => {
    expect(PROVIDER_CORS_URL_PATTERNS).toEqual([
      'https://api.openai.com/*',
      'https://openrouter.ai/*',
      'https://generativelanguage.googleapis.com/*',
    ]);
  });
});
