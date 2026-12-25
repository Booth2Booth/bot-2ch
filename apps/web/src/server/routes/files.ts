import { Hono } from 'hono';
import { z } from 'zod';
import { downloadDisposition, fileHeaders, goneHeaders, partialHeaders, unsatisfiableHeaders } from '../files/headers';
import { errorBody, errorHeaders } from '../http-error';
import { AttachmentGoneError, AttachmentMaskedError } from '@bot-2ch/domain/errors';
import type { DomainError } from '@bot-2ch/domain/errors';
import { entityTagOf } from '@bot-2ch/domain/entity-tag';
import { attachmentIDSchema } from '@bot-2ch/domain/schemas';
import type { AttachmentContent, HonoEnv, RangeRequest } from '../services/types';
import { validate } from './validate';

export const rangeRequest = (range: string | undefined, ifRange: string | undefined): RangeRequest => ({
  ...(range === undefined ? {} : { range }),
  ...(ifRange === undefined ? {} : { ifRange }),
});

export const toResponse = (content: AttachmentContent, etag: string = entityTagOf(content.attachment)): Response => {
  switch (content.kind) {
    case 'whole':
      return new Response(content.body, { status: 200, headers: fileHeaders(content.attachment, etag) });
    case 'part':
      return new Response(content.body, { status: 206, headers: partialHeaders(content.attachment, content.range, etag) });
    case 'unsatisfiable':
      return new Response(null, { status: 416, headers: unsatisfiableHeaders(content.attachment) });
    default: {
      const _exhaustive: never = content;
      return _exhaustive;
    }
  }
};

/** `?download`: a masked file has no `<a download>`, for which WebKit sends no `Sec-Fetch-*`. */
const toDownload = (content: AttachmentContent): Response => {
  const response = toResponse(content);
  response.headers.set('Content-Disposition', downloadDisposition(content.attachment));
  return response;
};

/** The same URL answers a person in a browser, so the refusal must not stay in a cache. */
const refusalHeaders = (error: DomainError) => (error instanceof AttachmentMaskedError ? { 'Cache-Control': 'no-store' } : errorHeaders(error));

export const fileRoutes = new Hono<HonoEnv>().get('/:id', validate('param', z.object({ id: attachmentIDSchema })), async (c) =>
  c.var.services.attachment.open(c.req.valid('param').id, rangeRequest(c.req.header('range'), c.req.header('if-range')), c.var.reader ?? 'bot').match(
    (content) => (c.req.query('download') === undefined ? toResponse(content) : toDownload(content)),
    (error) =>
      // A retired file (its retention ran out) is gone for good: 410 with no body.
      error instanceof AttachmentGoneError ? c.body(null, 410, goneHeaders()) : c.json(errorBody(error), error.statusCode, refusalHeaders(error)),
  ),
);
