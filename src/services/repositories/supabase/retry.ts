import { logger } from '../../observability/logger';
import { errResult, type ServiceError, type ServiceResult } from '../interfaces/types';

export function mapSupabaseError(raw: unknown, fallbackMsg: string): ServiceError {
  if (raw && typeof raw === 'object') {
    const errObj = raw as {
      code?: unknown;
      message?: unknown;
      status?: unknown;
    };
    const pgCode = typeof errObj.code === 'string' ? errObj.code : '';
    const message =
      typeof errObj.message === 'string' && errObj.message.trim()
        ? errObj.message
        : fallbackMsg;
    const status = typeof errObj.status === 'number' ? errObj.status : 0;

    if (status === 401 || pgCode === 'PGRST301') {
      return { code: 'UNAUTHORIZED', message, retryable: false };
    }
    if (status === 403 || pgCode === '42501') {
      return { code: 'FORBIDDEN', message, retryable: false };
    }
    if (pgCode === '23505') {
      return { code: 'CONFLICT', message, retryable: false };
    }
    if (pgCode === 'PGRST116' || status === 404) {
      return { code: 'NOT_FOUND', message, retryable: false };
    }
    if (
      status >= 500 ||
      message.toLowerCase().includes('fetch') ||
      message.toLowerCase().includes('network') ||
      message.toLowerCase().includes('timeout')
    ) {
      return { code: 'NETWORK_ERROR', message, retryable: true };
    }
    return { code: 'SERVER_ERROR', message, retryable: false };
  }

  return { code: 'SERVER_ERROR', message: fallbackMsg, retryable: true };
}

export async function withRetry<T>(
  operation: () => Promise<ServiceResult<T>>,
  maxAttempts = 3,
): Promise<ServiceResult<T>> {
  let lastResult: ServiceResult<T> = errResult(
    'SERVER_ERROR',
    'Operation did not complete.',
    false,
  );

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      lastResult = await operation();
    if (!lastResult.error || !lastResult.error.retryable) {
      if (lastResult.error) {
        logger.error('database', lastResult.error.message, lastResult.error);
      }
      return lastResult;
    }
    } catch (err) {
      lastResult = {
        data: null,
        error: mapSupabaseError(err, 'Network request failed.'),
      };
      if (!lastResult.error?.retryable) {
        if (lastResult.error) {
          logger.error('database', lastResult.error.message, lastResult.error);
        }
        return lastResult;
      }
    }

    if (attempt < maxAttempts) {
      logger.warn('network', `Retrying transient backend request (attempt ${attempt + 1}/${maxAttempts})`, {
        code: lastResult.error?.code,
      });
      const delayMs = 150 * attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  if (lastResult.error) {
    logger.error('network', lastResult.error.message, lastResult.error, {
      metadata: { exhaustedAttempts: maxAttempts },
    });
  }
  return lastResult;
}
