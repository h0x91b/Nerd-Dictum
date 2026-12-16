/**
 * Error classification and user-friendly message generation
 */

import { ApiResponseError, ProviderName } from './gemini';

export type ErrorType =
  | 'microphone_permission'
  | 'microphone_not_found'
  | 'recording_too_short'
  | 'recording_too_long'
  | 'api_key_missing'
  | 'api_key_invalid'
  | 'insufficient_credits'
  | 'rate_limited'
  | 'network_error'
  | 'api_error'
  | 'timeout'
  | 'unknown';

export interface ClassifiedError {
  type: ErrorType;
  message: string;
  isRetryable: boolean;
  /** Raw API response body (may be HTML) when available */
  responseBody?: string;
  /** HTTP status code when available */
  statusCode?: number;
  /** Backend that returned the HTTP error */
  provider?: ProviderName;
  /** Provider's machine-readable error code (e.g. invalid_api_key, API_KEY_INVALID) */
  errorCode?: string;
}

/**
 * Pull the provider's error code out of a JSON error body. Shapes seen live:
 * OpenAI  {"error":{"code":"invalid_api_key","type":"invalid_request_error"}}
 * OpenRouter {"error":{"code":401,"message":"..."}}
 * Gemini  {"error":{"code":400,"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}
 */
export function extractProviderErrorCode(responseBody: string | undefined): string | undefined {
  if (!responseBody) return undefined;
  try {
    const error = JSON.parse(responseBody)?.error;
    if (!error || typeof error !== 'object') return undefined;
    const reason = Array.isArray(error.details)
      ? error.details.find((d: { reason?: unknown }) => typeof d?.reason === 'string')?.reason
      : undefined;
    if (reason) return reason;
    if (typeof error.code === 'string' && error.code) return error.code;
    if (typeof error.status === 'string' && error.status) return error.status;
    if (typeof error.type === 'string' && error.type) return error.type;
    if (typeof error.code === 'number') return String(error.code);
  } catch {
    // Not JSON (HTML error page etc.)
  }
  return undefined;
}

const INSUFFICIENT_CREDIT_CODES = new Set(['insufficient_quota', 'insufficient_credits']);

/**
 * Status-driven classification for HTTP errors from a provider. Returns
 * undefined for statuses the message-based rules below handle (400, 5xx).
 */
function classifyApiResponseError(error: ApiResponseError): ClassifiedError | undefined {
  const { statusCode, provider } = error;
  const errorCode = extractProviderErrorCode(error.responseBody);
  const details = { responseBody: error.responseBody, statusCode, provider, errorCode };
  const providerPrefix = provider ? `${provider} ` : '';
  const message = error.message.toLowerCase();

  const isInvalidKey =
    statusCode === 401 ||
    statusCode === 403 ||
    errorCode === 'API_KEY_INVALID' ||
    errorCode === 'invalid_api_key' ||
    ((message.includes('invalid') || message.includes('not valid')) && message.includes('api key'));
  if (isInvalidKey) {
    return { type: 'api_key_invalid', message: `Invalid ${providerPrefix}API key`, isRetryable: false, ...details };
  }

  // OpenAI reports an empty balance as 429 insufficient_quota, OpenRouter as 402
  if (statusCode === 402 || (errorCode && INSUFFICIENT_CREDIT_CODES.has(errorCode))) {
    return {
      type: 'insufficient_credits',
      message: `Out of ${providerPrefix}credits - top up balance`,
      isRetryable: false,
      ...details,
    };
  }

  if (statusCode === 429) {
    return {
      type: 'rate_limited',
      message: provider ? `${provider} rate limit - wait and retry` : 'Rate limit - wait and retry',
      isRetryable: true,
      ...details,
    };
  }

  return undefined;
}

/**
 * Classify an error and return user-friendly information
 */
export function classifyError(error: unknown): ClassifiedError {
  // Extract API response details if available
  const apiDetails = error instanceof ApiResponseError
    ? {
        responseBody: error.responseBody,
        statusCode: error.statusCode,
        provider: error.provider,
        errorCode: extractProviderErrorCode(error.responseBody),
      }
    : undefined;

  if (error instanceof ApiResponseError) {
    const classified = classifyApiResponseError(error);
    if (classified) return classified;
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();

    // Microphone permission errors
    if (
      message.includes('microphone permission denied') ||
      message.includes('notallowederror') ||
      message.includes('permissiondeniederror')
    ) {
      return {
        type: 'microphone_permission',
        message: 'Microphone access denied',
        isRetryable: true,
      };
    }

    // Microphone not found
    if (
      message.includes('no microphone found') ||
      message.includes('notfounderror') ||
      message.includes('devicesnotfounderror')
    ) {
      return {
        type: 'microphone_not_found',
        message: 'No microphone found',
        isRetryable: false,
      };
    }

    // Recording duration errors
    if (message.includes('recording too short')) {
      return {
        type: 'recording_too_short',
        message: 'Recording too short',
        isRetryable: true,
      };
    }

    if (message.includes('recording too long')) {
      return {
        type: 'recording_too_long',
        message: 'Recording too long (max 15 min)',
        isRetryable: true,
      };
    }

    // API key errors - check invalid/not valid first since "Invalid or missing API key" contains both
    if (
      (message.includes('invalid') || message.includes('not valid')) &&
      message.includes('api key')
    ) {
      return {
        type: 'api_key_invalid',
        message: 'Invalid API key',
        isRetryable: false,
        ...apiDetails,
      };
    }

    if (message.includes('missing api key')) {
      return {
        type: 'api_key_missing',
        message: 'API key not configured',
        isRetryable: false,
        ...apiDetails,
      };
    }

    // Network errors
    if (
      message.includes('failed to fetch') ||
      message.includes('networkerror') ||
      message.includes('network error') ||
      error.name === 'TypeError'
    ) {
      return {
        type: 'network_error',
        message: 'Network error - check connection',
        isRetryable: true,
      };
    }

    // Timeout errors
    if (message.includes('abort') || error.name === 'AbortError') {
      return {
        type: 'timeout',
        message: 'Request timed out',
        isRetryable: true,
      };
    }

    // HTTP/API errors
    if (message.includes('http error') || message.includes('bad request')) {
      return {
        type: 'api_error',
        message: 'API error - try again',
        isRetryable: true,
        ...apiDetails,
      };
    }

    // Empty response
    if (message.includes('empty response')) {
      return {
        type: 'api_error',
        message: 'No transcription received',
        isRetryable: true,
      };
    }

    // Generic API-related errors
    if (message.includes('transcription failed')) {
      return {
        type: 'api_error',
        message: 'Transcription failed',
        isRetryable: true,
        ...apiDetails,
      };
    }
  }

  // Unknown error — still include API response details if available
  return {
    type: 'unknown',
    message: 'Something went wrong',
    isRetryable: true,
    ...apiDetails,
  };
}
