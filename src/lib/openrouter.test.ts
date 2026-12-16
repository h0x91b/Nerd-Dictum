import { describe, it, expect, mock, afterEach } from 'bun:test';
import { ApiResponseError, buildPrompt, TranscriptionCancelledError } from './gemini';
import { buildOpenRouterPrompt } from './openrouter-prompt';
import {
  audioFormatForMimeType,
  buildOpenRouterRequestBody,
  extractOpenRouterTranscript,
  extractOpenRouterUsage,
  isOpenRouterModel,
  OPENROUTER_CHAT_COMPLETIONS_URL,
  OPENROUTER_MODELS,
  transcribeAudioOpenRouter,
} from './openrouter';

const ASTRA = 'openai/gpt-6.3-astra';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('isOpenRouterModel', () => {
  it('treats vendor/model ids as OpenRouter', () => {
    expect(isOpenRouterModel(ASTRA)).toBe(true);
  });

  it('keeps Gemini ids on the Gemini path', () => {
    expect(isOpenRouterModel('gemini-3.1-flash-lite')).toBe(false);
    expect(isOpenRouterModel('')).toBe(false);
    expect(isOpenRouterModel(undefined)).toBe(false);
  });

  it('offers GPT-6.3 Astra in the model list', () => {
    expect(OPENROUTER_MODELS.map((m) => m.id)).toContain(ASTRA);
  });
});

describe('audioFormatForMimeType', () => {
  it('maps recording mime types to input_audio formats', () => {
    expect(audioFormatForMimeType('audio/wav')).toBe('wav');
    expect(audioFormatForMimeType('audio/mpeg')).toBe('mp3');
    expect(audioFormatForMimeType('audio/mp3')).toBe('mp3');
    expect(audioFormatForMimeType('audio/webm;codecs=opus')).toBe('webm');
    expect(audioFormatForMimeType('audio/mp4')).toBe('m4a');
  });

  it('defaults to wav without a mime type', () => {
    expect(audioFormatForMimeType(undefined)).toBe('wav');
  });
});

describe('buildOpenRouterRequestBody', () => {
  it('sends prompt + input_audio in one user turn with low reasoning effort', () => {
    const body = buildOpenRouterRequestBody(ASTRA, 'PROMPT', 'QUJD', 'audio/wav');

    expect(body).toEqual({
      model: ASTRA,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'PROMPT' },
            { type: 'input_audio', input_audio: { data: 'QUJD', format: 'wav' } },
          ],
        },
      ],
      reasoning: { effort: 'low' },
      max_tokens: 16384,
      stream: false,
      prompt_cache_options: { mode: 'explicit' },
    });
  });

  it('caps max_tokens so OpenRouter does not reserve the model maximum (65536) against key limits', () => {
    const body = buildOpenRouterRequestBody(ASTRA, 'PROMPT', 'QUJD', 'audio/wav');
    expect(body.max_tokens).toBe(16384);
    expect(body.max_tokens).toBeLessThan(30000);
  });
});

describe('extractOpenRouterTranscript', () => {
  it('returns trimmed string content', () => {
    expect(
      extractOpenRouterTranscript({ choices: [{ message: { content: '  hello world \n' } }] })
    ).toBe('hello world');
  });

  it('joins array content parts', () => {
    expect(
      extractOpenRouterTranscript({
        choices: [{ message: { content: [{ type: 'text', text: 'foo ' }, { type: 'text', text: 'bar' }] } }],
      })
    ).toBe('foo bar');
  });

  it('throws on a top-level error object', () => {
    expect(() => extractOpenRouterTranscript({ error: { message: 'No endpoints found', code: 404 } }))
      .toThrow('No endpoints found');
  });

  it('throws on a provider error inside the choice', () => {
    expect(() => extractOpenRouterTranscript({ choices: [{ error: { message: 'upstream died' } }] }))
      .toThrow('upstream died');
  });

  it('reports a non-stop finish reason with empty content', () => {
    expect(() =>
      extractOpenRouterTranscript({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] })
    ).toThrow('finish_reason=content_filter');
  });

  it('throws on empty content', () => {
    expect(() => extractOpenRouterTranscript({ choices: [{ message: { content: null } }] }))
      .toThrow('Empty response from API');
  });
});

describe('extractOpenRouterUsage', () => {
  it('reads the exact USD cost and token counts', () => {
    expect(
      extractOpenRouterUsage(
        { id: 'gen-1', model: 'openai/gpt-6.3-astra-20261211', usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.0012 } },
        ASTRA
      )
    ).toEqual({
      model: 'openai/gpt-6.3-astra-20261211',
      costUsd: 0.0012,
      promptTokens: 10,
      completionTokens: 2,
      generationId: 'gen-1',
    });
  });

  it('omits cost when the response has no usage', () => {
    expect(extractOpenRouterUsage({}, ASTRA)).toEqual({ model: ASTRA });
  });
});

describe('transcribeAudioOpenRouter', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts to chat completions with bearer auth and the compact OpenRouter prompt', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(jsonResponse({
        id: 'gen-123',
        model: ASTRA,
        choices: [{ message: { content: 'npm run dev' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 527, completion_tokens: 26, total_tokens: 553, cost: 0.005256 },
      }))
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const options = { languages: ['en', 'ru'], speechDomain: 'programming', mimeType: 'audio/wav' };
    const result = await transcribeAudioOpenRouter('QUJD', 'or-key', ASTRA, options);

    expect(result.text).toBe('npm run dev');
    expect(result.usage).toEqual({
      model: ASTRA,
      costUsd: 0.005256,
      promptTokens: 527,
      completionTokens: 26,
      generationId: 'gen-123',
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENROUTER_CHAT_COMPLETIONS_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer or-key');
    const body = JSON.parse(init.body as string);
    expect(body.messages[0].content[0].text).toBe(buildOpenRouterPrompt(options));
    expect(body.messages[0].content[0].text).not.toBe(buildPrompt(options));
    expect(body.reasoning).toEqual({ effort: 'low' });
  });

  it('does not retry an auth error', async () => {
    const fetchMock = mock(() => Promise.resolve(jsonResponse({ error: { message: 'No auth' } }, 401)));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(transcribeAudioOpenRouter('QUJD', 'bad', ASTRA)).rejects.toThrow('Invalid or missing API key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tags HTTP errors with the OpenRouter provider', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(jsonResponse({ error: { message: 'Insufficient credits', code: 402 } }, 402))
    ) as unknown as typeof fetch;

    const error = await transcribeAudioOpenRouter('QUJD', 'k', ASTRA).catch((e) => e);
    expect(error).toBeInstanceOf(ApiResponseError);
    expect((error as ApiResponseError).provider).toBe('OpenRouter');
    expect((error as ApiResponseError).statusCode).toBe(402);
  });

  it('does not retry a 400 and keeps the provider message', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(jsonResponse({ error: { message: 'Unsupported audio format' } }, 400))
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(transcribeAudioOpenRouter('QUJD', 'k', ASTRA)).rejects.toThrow(
      'Bad request: Unsupported audio format'
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries once on a 5xx', async () => {
    let calls = 0;
    const fetchMock = mock(() => {
      calls += 1;
      return Promise.resolve(
        calls === 1
          ? new Response('busy', { status: 503 })
          : jsonResponse({ choices: [{ message: { content: 'ok' } }] })
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(transcribeAudioOpenRouter('QUJD', 'k', ASTRA)).resolves.toMatchObject({ text: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws TranscriptionCancelledError when aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    globalThis.fetch = mock(() => Promise.resolve(jsonResponse({}))) as unknown as typeof fetch;

    await expect(
      transcribeAudioOpenRouter('QUJD', 'k', ASTRA, { signal: controller.signal })
    ).rejects.toBeInstanceOf(TranscriptionCancelledError);
  });
});
