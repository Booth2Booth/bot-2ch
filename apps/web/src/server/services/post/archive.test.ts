import type { BodyArchive } from '@bot-2ch/domain/body-archive';
import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { fakeBodies, fakeBodyArchive, NOW } from '../write.fixture';
import { archivableSince, archiveBody } from './archive';

const WAIT = 90 * 24 * 60 * 60 * 1000;
const TEXT = 'あ'.repeat(281);
const due: BodyArchive = { kind: 'inline', createdAt: NOW - WAIT, chars: 281 };

const setup = () => {
  const deps = { bodies: fakeBodies(), archive: fakeBodyArchive(), newID: () => 'NEW' };
  return { deps, run: (state: BodyArchive) => archiveBody(deps, { seq: 7, text: TEXT, state }, NOW) };
};

it('reaches back 90 days', () => {
  expect(archivableSince(NOW)).toBe(NOW - WAIT);
});

describe('archiveBody', () => {
  it('puts the text under a new key, then points the row at it', async () => {
    const { deps, run } = setup();

    expect(await run(due)).toEqual(ok(undefined));
    expect(deps.bodies.put.mock.calls).toEqual([['bodies/NEW', TEXT]]);
    expect(deps.archive.switchBody.mock.calls).toEqual([[{ seq: 7, text: TEXT, key: 'bodies/NEW' }]]);
    expect(deps.bodies.put.mock.invocationCallOrder[0]).toBeLessThan(deps.archive.switchBody.mock.invocationCallOrder[0] ?? 0);
  });

  it.each<BodyArchive>([{ ...due, createdAt: NOW - WAIT + 1 }, { ...due, chars: 280 }, { kind: 'archived' }])('leaves %o alone', async (state) => {
    const { deps, run } = setup();

    expect(await run(state)).toEqual(ok(undefined));
    expect([deps.bodies.put.mock.calls, deps.archive.switchBody.mock.calls]).toEqual([[], []]);
  });

  it.each([
    [true, []],
    [false, [['[archive] the post changed since it was listed, and stays in D1', 7, 'bodies/NEW']]],
  ])('ends when the switch answers %s, and logs one that wrote nothing', async (written, lines) => {
    const { deps, run } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    deps.archive.switchBody.mockReturnValue(okAsync(written));

    expect(await run(due)).toEqual(ok(undefined));
    expect(logged.mock.calls).toEqual(lines);
    expect(deps.bodies.put).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it('leaves the row alone when R2 refused the text', async () => {
    const { deps, run } = setup();
    const outage = new StorageUnavailableError();
    deps.bodies.put.mockReturnValue(errAsync(outage));

    expect(await run(due)).toEqual(err(outage));
    expect(deps.archive.switchBody).not.toHaveBeenCalled();
  });

  it('reports a failed switch, and leaves its object to the sweep of bodies/', async () => {
    const { deps, run } = setup();
    const outage = new StorageUnavailableError();
    deps.archive.switchBody.mockReturnValue(errAsync(outage));

    expect(await run(due)).toEqual(err(outage));
    expect(deps.bodies.delete).not.toHaveBeenCalled();
  });
});
