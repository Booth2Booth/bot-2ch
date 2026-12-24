import { parseByteRange } from '@bot-2ch/domain/byte-range';
import type { ByteRange } from '@bot-2ch/domain/byte-range';
import type { RangeRequest } from '../types';

/** If-Range naming another version (or a date: there is no Last-Modified) asks for the whole object. */
export const rangeOf = (request: RangeRequest, etag: string, size: number): ByteRange =>
  request.ifRange !== undefined && request.ifRange !== etag ? { kind: 'full' } : parseByteRange(request.range, size);
