import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { AttachmentTooLargeError, ValidationError } from './errors';
import { LARGE_ATTACHMENT_BYTES } from './limits';

// How a presigned upload is cut into S3 UploadPart requests. R2: every part but the last is the same size and at
// least 5 MiB, and an upload has at most 10,000 parts.

const MiB = 1024 * 1024;

export const MIN_PART_BYTES = 5 * MiB;
/** Parts are 8 MiB unless that would need more than MAX_UPLOAD_PARTS. */
export const PART_BYTES = 8 * MiB;
/** A file over LARGE_ATTACHMENT_BYTES goes in parts of at least this size: 20 GiB is 320 parts, not 2,560. */
export const LARGE_PART_BYTES = 64 * MiB;
export const MAX_UPLOAD_PARTS = 10_000;

export type PartPlan = { readonly partBytes: number; readonly partCount: number };

/** The plan of `bytes`; a recorded session keeps it even after the limit changed. */
export const planOf = (bytes: number): PartPlan => {
  const floor = bytes > LARGE_ATTACHMENT_BYTES ? LARGE_PART_BYTES : PART_BYTES;
  const partBytes = Math.max(floor, Math.ceil(bytes / MAX_UPLOAD_PARTS / MiB) * MiB);
  return { partBytes, partCount: Math.ceil(bytes / partBytes) };
};

export const planParts = (bytes: number, limitBytes: number): Result<PartPlan, AttachmentTooLargeError> =>
  bytes > limitBytes ? err(new AttachmentTooLargeError(bytes, limitBytes)) : ok(planOf(bytes));

/** A complete call must list every part of the plan once (R2 would otherwise complete a shorter object). */
export const checkPartNumbers = (partNumbers: readonly number[], bytes: number): Result<void, ValidationError> => {
  const { partCount } = planOf(bytes);
  const sorted = partNumbers.toSorted((a, b) => a - b);
  if (sorted.length === partCount && sorted.every((partNumber, index) => partNumber === index + 1)) return ok(undefined);
  return err(new ValidationError([{ path: 'parts', message: `give every part from 1 to ${partCount} exactly once` }]));
};

/** Bytes of part `partNumber` (1-based); the last part holds the rest. */
export const partLength = (plan: PartPlan, bytes: number, partNumber: number): number => (partNumber < plan.partCount ? plan.partBytes : bytes - plan.partBytes * (plan.partCount - 1));

/** Part URLs per answer of upload_attachment / get_upload_parts: about 60–70 KB, small enough for a model's context. */
export const PART_URLS_PAGE = 100;

/** Parts `from` to `from + count - 1`; `nextPart` starts the next page, null after the last. */
export type PartPage = { readonly from: number; readonly count: number; readonly nextPart: number | null };

/** The page that starts at `from` (a part number of the plan). */
export const pageAt = (plan: PartPlan, from: number): PartPage => {
  const count = Math.min(PART_URLS_PAGE, plan.partCount - from + 1);
  const next = from + count;
  return { from, count, nextPart: next > plan.partCount ? null : next };
};

/** get_upload_parts: `from_part` must name a part of the plan. */
export const partPage = (plan: PartPlan, from: number): Result<PartPage, ValidationError> =>
  Number.isInteger(from) && from >= 1 && from <= plan.partCount ? ok(pageAt(plan, from)) : err(new ValidationError([{ path: 'from_part', message: `give a part number from 1 to ${plan.partCount}` }]));
