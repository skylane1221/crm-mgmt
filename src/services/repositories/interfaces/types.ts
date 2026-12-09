export type ServiceErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR'
  | 'NOT_CONFIGURED';

export interface ServiceError {
  code: ServiceErrorCode;
  message: string;
  retryable: boolean;
}

export interface ServiceResult<T> {
  data: T | null;
  error: ServiceError | null;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export function okResult<T>(data: T): ServiceResult<T> {
  return { data, error: null };
}

export function errResult<T = never>(
  code: ServiceErrorCode,
  message: string,
  retryable = false,
): ServiceResult<T> {
  return { data: null, error: { code, message, retryable } };
}
