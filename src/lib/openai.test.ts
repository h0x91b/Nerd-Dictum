import { describe, it, expect, mock, afterEach } from 'bun:test';
import { ApiResponseError, buildPrompt, TranscriptionCancelledError } from './gemini';
import { buildOpenAiModelPrompt } from './openai-audio-request';
import { buildOpenRouterPrompt } from './openrouter-prompt';
import {
  buildOpenAiRequestBody,
  computeOpenAiCostUsd,
  extractOpenAiTranscript,
  extractOpenAiUsage,
  isOpenAiModel,
  OPENAI_MODELS,
  OPENAI_RESPONSES_URL,
  toOpenAiApiModel,
  transcribeAudioOpenAi,
} from './openai';
import { buildOpenRouterRequestBody, isOpenRouterModel } from './openrouter';

const ASTRA = 'openai:gpt-6.3-astra';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** A Responses API reply shaped like a real gpt-6.3-astra one. */
function astraReply(text: string, usage: Record<string, unknown> = {}) {
  return {
    id: 'resp_123',
    model: 'gpt-6.3-astra',
    status: 'completed',
    service_tier: 'default',
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    usage: {
      input_tokens: 438,
      input_tokens_details: {
        cached_tokens: 0,
        cache_write_tokens: 0,
        cache_write_tokens_details: { ttl_30m_tokens: 0, ttl_12h_tokens: 0 },
      },
      output_tokens: 41,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 479,
      ...usage,
    },
  };
}

describe('direct OpenAI model ids', () => {
  it('offers GPT-6.3 Astra as a direct OpenAI model', () => {
    expect(OPENAI_MODELS.map((m) => m.id)).toContain(ASTRA);
  });

  it('routes only openai: ids to OpenAI, never to OpenRouter', () => {
    expect(isOpenAiModel(ASTRA)).toBe(true);
    expect(isOpenRouterModel(ASTRA)).toBe(false);
    expect(isOpenAiModel('openai/gpt-6.3-astra')).toBe(false);
    expect(isOpenAiModel('gemini-3.1-flash-lite')).toBe(false);
    expect(isOpenAiModel(undefined)).toBe(false);
  });

  it('strips the prefix for the API model id', () => {
    expect(toOpenAiApiModel(ASTRA)).toBe('gpt-6.3-astra');
  });
});

describe('buildOpenAiRequestBody', () => {
  it('sends prompt + inline WAV in one user turn with low effort, an output cap and store off', () => {
    const body = buildOpenAiRequestBody('gpt-6.3-astra', 'PROMPT', 'QUJD', 'audio/wav');
    expect(body).toEqual({
      model: 'gpt-6.3-astra',
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'PROMPT' },
            { type: 'input_audio', audio_url: 'data:audio/wav;base64,QUJD' },
          ],
        },
      ],
      reasoning: { effort: 'low' },
      max_output_tokens: 16384,
      store: false,
      prompt_cache_options: { mode: 'explicit' },
    });
  });

  it('normalises mime aliases to the media types OpenAI documents', () => {
    const url = (mime?: string) =>
      (buildOpenAiRequestBody('m', 'p', 'X', mime).input[0].content[1] as { audio_url: string }).audio_url;
    expect(url('audio/x-wav')).toBe('data:audio/wav;base64,X');
    expect(url('audio/mp3')).toBe('data:audio/mpeg;base64,X');
    expect(url('audio/webm;codecs=opus')).toBe('data:audio/webm;base64,X');
    expect(url(undefined)).toBe('data:audio/wav;base64,X');
  });

  it('shares effort and output cap with the OpenRouter route', () => {
    const direct = buildOpenAiRequestBody('gpt-6.3-astra', 'P', 'A', 'audio/wav');
    const viaOpenRouter = buildOpenRouterRequestBody('openai/gpt-6.3-astra', 'P', 'A', 'audio/wav');
    expect(direct.reasoning).toEqual(viaOpenRouter.reasoning);
    expect(direct.max_output_tokens).toBe(viaOpenRouter.max_tokens);
  });

  it('opts both routes out of implicit prompt-cache writes (billed 1.25x, never read back)', () => {
    const direct = buildOpenAiRequestBody('gpt-6.3-astra', 'P', 'A', 'audio/wav');
    const viaOpenRouter = buildOpenRouterRequestBody('openai/gpt-6.3-astra', 'P', 'A', 'audio/wav');
    expect(direct.prompt_cache_options).toEqual({ mode: 'explicit' });
    expect(viaOpenRouter.prompt_cache_options).toEqual(direct.prompt_cache_options);
  });

  it('uses the compact OpenRouter prompt on the direct route too, not the Gemini prompt', () => {
    const options = { speechDomain: 'programming', previousTranscripts: ['earlier'] };
    expect(buildOpenAiModelPrompt(options)).toBe(buildOpenRouterPrompt(options));
    expect(buildOpenAiModelPrompt(options)).not.toBe(buildPrompt(options));
  });
});

describe('extractOpenAiTranscript', () => {
  it('returns the trimmed output_text of the message item, skipping reasoning items', () => {
    expect(
      extractOpenAiTranscript({
        status: 'completed',
        output: [
          { type: 'reasoning', content: [] },
          { type: 'message', content: [{ type: 'output_text', text: '  hello ' }, { type: 'output_text', text: 'world' }] },
        ],
      })
    ).toBe('hello world');
  });

  it('throws on an error object', () => {
    expect(() => extractOpenAiTranscript({ error: { message: 'boom' } })).toThrow('boom');
  });

  it('reports a refusal', () => {
    expect(() =>
      extractOpenAiTranscript({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'nope' }] }],
      })
    ).toThrow('model refused (nope)');
  });

  it('reports an incomplete response with no text', () => {
    expect(() =>
      extractOpenAiTranscript({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] })
    ).toThrow('status=incomplete (max_output_tokens)');
  });

  it('throws on empty output', () => {
    expect(() => extractOpenAiTranscript({ status: 'completed', output: [] })).toThrow('Empty response from API');
  });
});

describe('computeOpenAiCostUsd', () => {
  it('prices input (audio included) at $8/M and output at $40/M', () => {
    // 438 in, 41 out — the measured usage of a 7.6 s clip
    expect(computeOpenAiCostUsd('gpt-6.3-astra', { input_tokens: 438, output_tokens: 41 })).toBeCloseTo(
      (438 * 8 + 41 * 40) / 1e6,
      12
    );
  });

  it('bills cached reads at $0.40/M and cache writes at $10/M (30m) and $20/M (12h), never twice', () => {
    const cost = computeOpenAiCostUsd('gpt-6.3-astra', {
      input_tokens: 12000,
      input_tokens_details: {
        cached_tokens: 4000,
        cache_write_tokens: 7000,
        cache_write_tokens_details: { ttl_30m_tokens: 3000, ttl_12h_tokens: 4000 },
      },
      output_tokens: 100,
    });
    expect(cost).toBeCloseTo((1000 * 8 + 4000 * 0.4 + 3000 * 10 + 4000 * 20 + 100 * 40) / 1e6, 12);
  });

  it('treats writes without a lifetime split as 30-minute writes', () => {
    const cost = computeOpenAiCostUsd('gpt-6.3-astra', {
      input_tokens: 2000,
      input_tokens_details: { cache_write_tokens: 1500 },
      output_tokens: 0,
    });
    expect(cost).toBeCloseTo((500 * 8 + 1500 * 10) / 1e6, 12);
  });

  it('includes reasoning tokens through output_tokens', () => {
    const cost = computeOpenAiCostUsd('gpt-6.3-astra', {
      input_tokens: 0,
      output_tokens: 300,
      output_tokens_details: { reasoning_tokens: 200 },
    });
    expect(cost).toBeCloseTo((300 * 40) / 1e6, 12);
  });

  it('switches the whole request to long-context rates above 272k input tokens', () => {
    const cost = computeOpenAiCostUsd('gpt-6.3-astra', { input_tokens: 300000, output_tokens: 1000 });
    expect(cost).toBeCloseTo((300000 * 16 + 1000 * 60) / 1e6, 12);
  });

  it('doubles the price when the response says it ran on Fast (priority) mode', () => {
    const standard = computeOpenAiCostUsd('gpt-6.3-astra', { input_tokens: 599, output_tokens: 32 }, 'default')!;
    expect(computeOpenAiCostUsd('gpt-6.3-astra', { input_tokens: 599, output_tokens: 32 }, 'fast')).toBeCloseTo(
      standard * 2,
      12
    );
    expect(computeOpenAiCostUsd('gpt-6.3-astra', { input_tokens: 599, output_tokens: 32 }, 'priority')).toBeCloseTo(
      standard * 2,
      12
    );
  });

  it('returns undefined for an unpriced model or missing usage', () => {
    expect(computeOpenAiCostUsd('gpt-unknown', { input_tokens: 1 })).toBeUndefined();
    expect(computeOpenAiCostUsd('gpt-6.3-astra', undefined)).toBeUndefined();
  });
});

describe('extractOpenAiUsage', () => {
  it('reports the computed cost, token counts and response id', () => {
    const usage = extractOpenAiUsage(
      astraReply('hi', {
        input_tokens: 1500,
        input_tokens_details: { cached_tokens: 1024, cache_write_tokens: 0 },
        output_tokens: 60,
        output_tokens_details: { reasoning_tokens: 20 },
      }),
      ASTRA
    );
    expect(usage).toEqual({
      model: ASTRA,
      costUsd: (476 * 8 + 1024 * 0.4 + 60 * 40) / 1e6,
      costEstimated: true,
      promptTokens: 1500,
      completionTokens: 60,
      cachedTokens: 1024,
      reasoningTokens: 20,
      generationId: 'resp_123',
    });
  });

  it('omits cost when the response has no usage', () => {
    const usage = extractOpenAiUsage({ id: 'r', output: [] }, ASTRA);
    expect(usage.costUsd).toBeUndefined();
    expect(usage.costEstimated).toBeUndefined();
  });
});

describe('transcribeAudioOpenAi', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts to the Responses API with bearer auth and the shared OpenAI-model prompt', async () => {
    const fetchMock = mock(() => Promise.resolve(jsonResponse(astraReply('kubectl get pods'))));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const options = { languages: ['en', 'ru'], previousTranscripts: ['earlier'], mimeType: 'audio/wav' };
    const result = await transcribeAudioOpenAi('QUJD', 'sk-test', ASTRA, options);

    expect(result.text).toBe('kubectl get pods');
    expect(result.usage?.costUsd).toBeCloseTo((438 * 8 + 41 * 40) / 1e6, 12);
    expect(result.usage?.model).toBe(ASTRA);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_RESPONSES_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe('gpt-6.3-astra');
    expect(body.input[0].content[0].text).toBe(buildOpenAiModelPrompt(options));
  });

  it('does not retry an auth error', async () => {
    const fetchMock = mock(() => Promise.resolve(new Response('{"error":{"message":"bad key"}}', { status: 401 })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(transcribeAudioOpenAi('QUJD', 'bad', ASTRA)).rejects.toThrow('Invalid or missing API key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tags HTTP errors with the OpenAI provider', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response('{"error":{"code":"invalid_api_key"}}', { status: 401 }))
    ) as unknown as typeof fetch;

    const error = await transcribeAudioOpenAi('QUJD', 'bad', ASTRA).catch((e) => e);
    expect(error).toBeInstanceOf(ApiResponseError);
    expect((error as ApiResponseError).provider).toBe('OpenAI');
    expect((error as ApiResponseError).statusCode).toBe(401);
  });

  it('does not retry a 400 and keeps the provider message', async () => {
    const fetchMock = mock(() =>
      Promise.resolve(jsonResponse({ error: { message: 'audio_too_large' } }, 400))
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(transcribeAudioOpenAi('QUJD', 'k', ASTRA)).rejects.toThrow('Bad request: audio_too_large');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries once on a 5xx', async () => {
    let calls = 0;
    const fetchMock = mock(() => {
      calls++;
      return Promise.resolve(calls === 1 ? new Response('oops', { status: 503 }) : jsonResponse(astraReply('ok')));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await transcribeAudioOpenAi('QUJD', 'k', ASTRA);
    expect(result.text).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws TranscriptionCancelledError when aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(transcribeAudioOpenAi('QUJD', 'k', ASTRA, { signal: controller.signal })).rejects.toBeInstanceOf(
      TranscriptionCancelledError
    );
  });
});
