import { describe, it, expect, mock, afterEach } from 'bun:test';
import { apiKeyForModel, transcribe } from './transcription';

describe('apiKeyForModel', () => {
  it('uses the Gemini key for Gemini models', () => {
    expect(apiKeyForModel({ apiKey: 'g', openRouterApiKey: 'o', model: 'gemini-3.1-flash-lite' })).toBe('g');
  });

  it('uses the OpenRouter key for OpenRouter models', () => {
    expect(apiKeyForModel({ apiKey: 'g', openRouterApiKey: 'o', model: 'openai/gpt-6.3-astra' })).toBe('o');
    expect(apiKeyForModel({ apiKey: 'g', model: 'openai/gpt-6.3-astra' })).toBe('');
  });
});

describe('transcribe', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('routes Gemini models to the Gemini endpoint', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hi' }] } }] })))
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await transcribe('QUJD', { apiKey: 'g', openRouterApiKey: 'o', model: 'gemini-3.1-flash-lite' });

    expect(result).toEqual({ text: 'hi', usage: { model: 'gemini-3.1-flash-lite' } });

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain('generativelanguage.googleapis.com');
    expect(url).toContain('key=g');
  });

  it('routes OpenRouter models to OpenRouter', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(new Response(JSON.stringify({
        choices: [{ message: { content: 'hi' } }],
        usage: { cost: 0.005 },
      })))
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await transcribe('QUJD', { apiKey: 'g', openRouterApiKey: 'o', model: 'openai/gpt-6.3-astra' });

    expect(result.text).toBe('hi');
    expect(result.usage?.costUsd).toBe(0.005);

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
  });
});
