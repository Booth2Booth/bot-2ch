import { createSerializationAdapter } from '@tanstack/react-router';
import { ApiError } from './client';

type SentError = { readonly status: number; readonly code: string; readonly retryAfterSeconds: number | undefined };

/** Without it the router sends only an error's message to the browser, so a failure of SSR would lose its status and its wait. */
export const apiErrorAdapter = createSerializationAdapter({
  key: 'ApiError',
  test: (value): value is ApiError => value instanceof ApiError,
  toSerializable: ({ status, code, retryAfterSeconds }: ApiError): SentError => ({ status, code, retryAfterSeconds }),
  fromSerializable: ({ status, code, retryAfterSeconds }: SentError) => new ApiError(status, code, retryAfterSeconds),
});
