import { describe, it, expect } from 'bun:test';
import { classifyError, ErrorType } from './errors';
import { ApiResponseError } from './gemini';

describe('classifyError', () => {
  describe('microphone errors', () => {
    it('should classify microphone permission denied', () => {
      const error = new Error('Microphone permission denied');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_permission');
      expect(result.message).toBe('Microphone access denied');
      expect(result.isRetryable).toBe(true);
    });

    it('should classify NotAllowedError', () => {
      const error = new Error('NotAllowedError: Permission denied');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_permission');
      expect(result.isRetryable).toBe(true);
    });

    it('should classify no microphone found', () => {
      const error = new Error('No microphone found');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_not_found');
      expect(result.message).toBe('No microphone found');
      expect(result.isRetryable).toBe(false);
    });

    it('should classify NotFoundError', () => {
      const error = new Error('NotFoundError: No device');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_not_found');
      expect(result.isRetryable).toBe(false);
    });
  });

  describe('recording duration errors', () => {
    it('should classify recording too short', () => {
      const error = new Error('Recording too short (minimum 250ms)');
      const result = classifyError(error);

      expect(result.type).toBe('recording_too_short');
      expect(result.message).toBe('Recording too short');
      expect(result.isRetryable).toBe(true);
    });

    it('should classify recording too long', () => {
      const error = new Error('Recording too long (maximum 15 minutes)');
      const result = classifyError(error);

      expect(result.type).toBe('recording_too_long');
      expect(result.message).toBe('Recording too long (max 15 min)');
      expect(result.isRetryable).toBe(true);
    });
  });

  describe('API key errors', () => {
    it('should classify missing API key', () => {
      const error = new Error('Missing API key');
      const result = classifyError(error);

      expect(result.type).toBe('api_key_missing');
      expect(result.message).toBe('API key not configured');
      expect(result.isRetryable).toBe(false);
    });

    it('should classify invalid API key', () => {
      const error = new Error('Invalid or missing API key');
      const result = classifyError(error);

      expect(result.type).toBe('api_key_invalid');
      expect(result.message).toBe('Invalid API key');
      expect(result.isRetryable).toBe(false);
    });
  });

  describe('network errors', () => {
    it('should classify failed to fetch', () => {
      const error = new Error('Failed to fetch');
      const result = classifyError(error);

      expect(result.type).toBe('network_error');
      expect(result.message).toBe('Network error - check connection');
      expect(result.isRetryable).toBe(true);
    });

    it('should classify TypeError (network)', () => {
      const error = new TypeError('Network request failed');
      const result = classifyError(error);

      expect(result.type).toBe('network_error');
      expect(result.isRetryable).toBe(true);
    });
  });

  describe('timeout errors', () => {
    it('should classify abort error', () => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      const result = classifyError(error);

      expect(result.type).toBe('timeout');
      expect(result.message).toBe('Request timed out');
      expect(result.isRetryable).toBe(true);
    });
  });

  describe('API errors', () => {
    it('should classify HTTP error', () => {
      const error = new Error('HTTP error: 500');
      const result = classifyError(error);

      expect(result.type).toBe('api_error');
      expect(result.message).toBe('API error - try again');
      expect(result.isRetryable).toBe(true);
    });

    it('should classify empty response', () => {
      const error = new Error('Empty response from API');
      const result = classifyError(error);

      expect(result.type).toBe('api_error');
      expect(result.message).toBe('No transcription received');
      expect(result.isRetryable).toBe(true);
    });

    it('should classify transcription failed', () => {
      const error = new Error('Transcription failed');
      const result = classifyError(error);

      expect(result.type).toBe('api_error');
      expect(result.message).toBe('Transcription failed');
      expect(result.isRetryable).toBe(true);
    });
  });

  describe('unknown errors', () => {
    it('should classify unknown error message', () => {
      const error = new Error('Something unexpected happened');
      const result = classifyError(error);

      expect(result.type).toBe('unknown');
      expect(result.message).toBe('Something went wrong');
      expect(result.isRetryable).toBe(true);
    });

    it('should handle non-Error objects', () => {
      const result = classifyError('string error');

      expect(result.type).toBe('unknown');
      expect(result.message).toBe('Something went wrong');
      expect(result.isRetryable).toBe(true);
    });

    it('should handle null', () => {
      const result = classifyError(null);

      expect(result.type).toBe('unknown');
      expect(result.isRetryable).toBe(true);
    });

    it('should handle undefined', () => {
      const result = classifyError(undefined);

      expect(result.type).toBe('unknown');
      expect(result.isRetryable).toBe(true);
    });
  });

  describe('edge cases and case insensitivity', () => {
    it('should handle uppercase error messages', () => {
      const error = new Error('MICROPHONE PERMISSION DENIED');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_permission');
    });

    it('should handle mixed case error messages', () => {
      const error = new Error('Failed To Fetch');
      const result = classifyError(error);

      expect(result.type).toBe('network_error');
    });

    it('should classify PermissionDeniedError variant', () => {
      const error = new Error('PermissionDeniedError occurred');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_permission');
    });

    it('should classify DevicesNotFoundError variant', () => {
      const error = new Error('DevicesNotFoundError: no devices');
      const result = classifyError(error);

      expect(result.type).toBe('microphone_not_found');
    });

    it('should classify network error keyword', () => {
      const error = new Error('NetworkError when attempting to fetch');
      const result = classifyError(error);

      expect(result.type).toBe('network_error');
    });

    it('should classify bad request error', () => {
      const error = new Error('Bad request: invalid audio format');
      const result = classifyError(error);

      expect(result.type).toBe('api_error');
    });

    it('should handle number as error', () => {
      const result = classifyError(42);

      expect(result.type).toBe('unknown');
      expect(result.isRetryable).toBe(true);
    });

    it('should handle object as error', () => {
      const result = classifyError({ code: 500 });

      expect(result.type).toBe('unknown');
      expect(result.isRetryable).toBe(true);
    });

    it('should handle empty string as error', () => {
      const result = classifyError('');

      expect(result.type).toBe('unknown');
      expect(result.isRetryable).toBe(true);
    });
  });

  describe('retryability rules', () => {
    it('should mark microphone_permission as retryable (user can grant permission)', () => {
      const error = new Error('Microphone permission denied');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(true);
    });

    it('should mark microphone_not_found as non-retryable (hardware issue)', () => {
      const error = new Error('No microphone found');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(false);
    });

    it('should mark api_key_missing as non-retryable (config issue)', () => {
      const error = new Error('Missing API key');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(false);
    });

    it('should mark api_key_invalid as non-retryable (config issue)', () => {
      const error = new Error('Invalid API key');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(false);
    });

    it('should mark network_error as retryable (transient)', () => {
      const error = new Error('Failed to fetch');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(true);
    });

    it('should mark timeout as retryable (transient)', () => {
      const error = new Error('abort');
      error.name = 'AbortError';
      const result = classifyError(error);

      expect(result.isRetryable).toBe(true);
    });

    it('should mark api_error as retryable (server might recover)', () => {
      const error = new Error('HTTP error: 503');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(true);
    });

    it('should mark recording_too_short as retryable (user can try again)', () => {
      const error = new Error('Recording too short');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(true);
    });

    it('should mark recording_too_long as retryable (user can try again)', () => {
      const error = new Error('Recording too long');
      const result = classifyError(error);

      expect(result.isRetryable).toBe(true);
    });
  });

  describe('provider HTTP errors', () => {
    const body = (error: Record<string, unknown>) => JSON.stringify({ error });

    it('names the provider when its API key is rejected with 401', () => {
      const error = new ApiResponseError(
        'Invalid or missing API key',
        401,
        body({ message: 'Incorrect API key provided: sk-bo****ting.', type: 'invalid_request_error', code: 'invalid_api_key' }),
        'OpenAI'
      );
      const result = classifyError(error);

      expect(result.type).toBe('api_key_invalid');
      expect(result.message).toBe('Invalid OpenAI API key');
      expect(result.isRetryable).toBe(false);
      expect(result.statusCode).toBe(401);
      expect(result.provider).toBe('OpenAI');
      expect(result.errorCode).toBe('invalid_api_key');
    });

    it('names the provider when its API key is rejected with 403', () => {
      const error = new ApiResponseError('Invalid or missing API key', 403, body({ message: 'Forbidden', code: 403 }), 'OpenRouter');
      const result = classifyError(error);

      expect(result.type).toBe('api_key_invalid');
      expect(result.message).toBe('Invalid OpenRouter API key');
      expect(result.errorCode).toBe('403');
    });

    it('treats a Gemini 400 API_KEY_INVALID as an invalid Gemini key', () => {
      const error = new ApiResponseError(
        'API key not valid. Please pass a valid API key.',
        400,
        body({
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          status: 'INVALID_ARGUMENT',
          details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
        }),
        'Gemini'
      );
      const result = classifyError(error);

      expect(result.type).toBe('api_key_invalid');
      expect(result.message).toBe('Invalid Gemini API key');
      expect(result.errorCode).toBe('API_KEY_INVALID');
    });

    it('keeps the generic message when the provider is unknown', () => {
      const result = classifyError(new ApiResponseError('Invalid or missing API key', 401, ''));

      expect(result.type).toBe('api_key_invalid');
      expect(result.message).toBe('Invalid API key');
    });

    it('reports 402 as out of credits', () => {
      const error = new ApiResponseError(
        'Bad request: Insufficient credits',
        402,
        body({ message: 'Insufficient credits. Add more using https://openrouter.ai/settings/credits', code: 402 }),
        'OpenRouter'
      );
      const result = classifyError(error);

      expect(result.type).toBe('insufficient_credits');
      expect(result.message).toBe('Out of OpenRouter credits - top up balance');
      expect(result.isRetryable).toBe(false);
    });

    it('reports OpenAI 429 insufficient_quota as out of credits, not a rate limit', () => {
      const error = new ApiResponseError(
        'Bad request: You exceeded your current quota',
        429,
        body({ message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', code: 'insufficient_quota' }),
        'OpenAI'
      );
      const result = classifyError(error);

      expect(result.type).toBe('insufficient_credits');
      expect(result.message).toBe('Out of OpenAI credits - top up balance');
      expect(result.errorCode).toBe('insufficient_quota');
    });

    it('reports other 429s as a rate limit', () => {
      const error = new ApiResponseError(
        'Resource has been exhausted (e.g. check quota).',
        429,
        body({ code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' }),
        'Gemini'
      );
      const result = classifyError(error);

      expect(result.type).toBe('rate_limited');
      expect(result.message).toBe('Gemini rate limit - wait and retry');
      expect(result.isRetryable).toBe(true);
      expect(result.errorCode).toBe('RESOURCE_EXHAUSTED');
    });

    it('still reports a real fetch failure as a network error', () => {
      const result = classifyError(new TypeError('Failed to fetch'));

      expect(result.type).toBe('network_error');
      expect(result.message).toBe('Network error - check connection');
      expect(result.provider).toBeUndefined();
    });
  });
});
