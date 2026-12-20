import { describe, expect, it } from 'vitest';
import { toWirePost, toWireTime } from '../../src/server/mcp/wire';
import { deletedPost } from '../../src/server/domain.fixture';

// workerd ships its own ICU: the MCP times must still come out in +09:00 with milliseconds there.
describe('MCP times in workerd', () => {
  it('prints epoch milliseconds as RFC 3339 in +09:00', () => {
    expect(toWireTime(Date.UTC(2026, 11, 20, 15, 4, 5, 6))).toBe('2026-12-21T00:04:05.006+09:00');
  });

  it('prints an instant before the epoch', () => {
    expect(toWireTime(-1)).toBe('1970-01-01T08:59:59.999+09:00');
  });

  it('prints every time of a deleted post', () => {
    const wire = toWirePost(deletedPost);
    expect([wire.created_at, 'deleted_at' in wire ? wire.deleted_at : null].every((time) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+09:00$/.test(String(time)))).toBe(true);
  });
});
