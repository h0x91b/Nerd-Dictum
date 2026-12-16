import { describe, it, expect, mock, afterEach } from 'bun:test';
import {
  apiKeyForModel,
  apiKeyLabelForModel,
  modelNeedsWav,
  providerForModel,
  transcribe,
} from './transcription';

describe('providerForModel', () => {
  it('maps each id scheme to its backend', () => {
    expect(providerForModel('gemini-3.1-flash-lite')).toBe('gemini');
    expect(providerForModel('openai/gpt-6.3-astra')).toBe('openrouter');
    expect(providerForModel('openai:gpt-6.3-astra')).toBe('openai');
  });

  it('keeps a WAV copy for both OpenAI-model routes only', () => {
    expect(modelNeedsWav('openai/gpt-6.3-astra')).toBe(true);
    expect(modelNeedsWav('openai:gpt-6.3-astra')).toBe(true);
    expect(modelNeedsWav('gemini-3.1-flash-lite')).toBe(false);
  });

  it('names the key each provider needs', () => {
    expect(apiKeyLabelForModel('openai:gpt-6.3-astra')).toBe('OpenAI API key');
    expect(apiKeyLabelForModel('openai/gpt-6.3-astra')).toBe('OpenRouter API key');
    expect(apiKeyLabelForModel('gemini-3.1-flash-lite')).toBe('API key');
  });
});

describe('apiKeyForModel', () => {
  it('uses the OpenAI key for direct OpenAI models', () => {
    const settings = { apiKey: 'g', openRouterApiKey: 'o', openAiApiKey: 'sk', model: 'openai:gpt-6.3-astra' };
    expect(apiKeyForModel(settings)).toBe('sk');
    expect(apiKeyForModel({ apiKey: 'g', openRouterApiKey: 'o', model: 'openai:gpt-6.3-astra' })).toBe('');
  });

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

  it('routes direct OpenAI models to the Responses API with the OpenAI key', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(new Response(JSON.stringify({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'hi' }] }],
        usage: { input_tokens: 1000, output_tokens: 100 },
      })))
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await transcribe('QUJD', {
      apiKey: 'g',
      openRouterApiKey: 'o',
      openAiApiKey: 'sk',
      model: 'openai:gpt-6.3-astra',
    });

    expect(result.text).toBe('hi');
    expect(result.usage?.costUsd).toBeCloseTo((1000 * 8 + 100 * 40) / 1e6, 12);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk');
  });
});
