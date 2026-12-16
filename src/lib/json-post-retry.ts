/**
 * POST a JSON body with the retry/timeout/error policy shared by the
 * OpenAI-model transcription routes (OpenRouter and direct OpenAI).
 *
 * - 30 s timeout on the first attempt, 120 s on the single retry
 * - 401/403 → "Invalid or missing API key" (not retried)
 * - other 4xx → "Bad request: <provider message>" (not retried)
 * - 5xx / network / timeout → retried once after 1 s
 * - the caller's AbortSignal cancels at any point (TranscriptionCancelledError)
 */

import { ApiResponseError, ProviderName, TranscriptionCancelledError, waitForRetryDelayMs } from './gemini';

const INITIAL_TIMEOUT_MS = 30000;
const RETRY_TIMEOUT_MS = 120000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1000;
const AUTH_ERROR_STATUSES = new Set([401, 403]);

export interface JsonPostRequest<T> {
  url: string;
  headers: Record<string, string>;
  /** Serialized once by the caller; resent unchanged on retry */
  body: string;
  signal?: AbortSignal;
  /** Log prefix, e.g. '[OpenRouter]' */
  logTag: string;
  /** Attached to HTTP errors so the user sees which provider rejected the request */
  provider: ProviderName;
  /** Turns a 2xx JSON body into the result; a thrown error is retried like a 5xx */
  parse: (data: unknown) => T;
}

export async function postJsonWithRetry<T>(request: JsonPostRequest<T>): Promise<T> {
  const { url, headers, body, signal: requestSignal, logTag, provider, parse } = request;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const timeoutMs = attempt === 0 ? INITIAL_TIMEOUT_MS : RETRY_TIMEOUT_MS;

    try {
      if (requestSignal?.aborted) {
        throw new TranscriptionCancelledError();
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const abortHandler = requestSignal ? () => controller.abort() : null;
      if (requestSignal && abortHandler) {
        requestSignal.addEventListener('abort', abortHandler, { once: true });
      }

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body,
          signal: controller.signal,
        });

        if (AUTH_ERROR_STATUSES.has(response.status)) {
          const errorBody = await response.text();
          throw new ApiResponseError('Invalid or missing API key', response.status, errorBody, provider);
        }

        if (response.status >= 400 && response.status < 500) {
          const errorBody = await response.text();
          let message = 'Bad request';
          try {
            message = JSON.parse(errorBody).error?.message || message;
          } catch {
            // Not JSON — keep the generic message, raw body goes to the error window
          }
          // Prefix keeps it non-retryable and classifiable regardless of provider wording
          throw new ApiResponseError(
            message === 'Bad request' ? message : `Bad request: ${message}`,
            response.status,
            errorBody,
            provider
          );
        }

        if (!response.ok) {
          const errorBody = await response.text();
          throw new ApiResponseError(`HTTP error: ${response.status}`, response.status, errorBody, provider);
        }

        return parse(await response.json());
      } finally {
        clearTimeout(timeoutId);
        if (requestSignal && abortHandler) {
          requestSignal.removeEventListener('abort', abortHandler);
        }
      }
    } catch (error) {
      if (error instanceof TranscriptionCancelledError || requestSignal?.aborted) {
        throw new TranscriptionCancelledError();
      }

      lastError = error as Error;
      console.error(`${logTag} Attempt ${attempt + 1} failed:`, {
        name: lastError.name,
        message: lastError.message,
        ...(lastError instanceof ApiResponseError && {
          statusCode: lastError.statusCode,
          responseBody: lastError.responseBody?.slice(0, 2000),
        }),
      });

      if (lastError.message.includes('API key') || lastError.message.startsWith('Bad request')) {
        throw lastError;
      }

      if (attempt < MAX_ATTEMPTS - 1) {
        await waitForRetryDelayMs(RETRY_DELAY_MS, requestSignal);
      }
    }
  }

  throw lastError || new Error('Transcription failed');
}
