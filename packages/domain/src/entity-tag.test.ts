import { describe, expect, it } from 'vitest';
import { entityTagOf, publicEntityTagOf } from './entity-tag';
import type { AttachmentID } from './model';

const ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4U1' as AttachmentID;

describe('entityTagOf (/files/:id ETag and If-Range)', () => {
  it('is the quoted SHA-256 of a file that has one', () => {
    expect(entityTagOf({ id: ID, sha256: 'abc123' })).toBe('"abc123"');
  });

  it('is the quoted attachment id of a file over 1 GiB, stored without a digest (attachments never change)', () => {
    expect(entityTagOf({ id: ID, sha256: null })).toBe(`"${ID}"`);
  });
});

describe('publicEntityTagOf (the share host)', () => {
  it('names the attachment and the version of what is served, never the digest', () => {
    expect(publicEntityTagOf({ id: ID })).toBe(`"${ID}-public-2"`);
  });
});
