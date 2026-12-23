import { describe, expect, it } from 'vitest';
import { type OpeningEvent, type OpeningState, WAIT_MS, fx, initialOpening, transition } from './opening';

const closed: OpeningState = { kind: 'closed' };
const waiting: OpeningState = { kind: 'waiting' };
const open: OpeningState = { kind: 'open' };
const pressed: OpeningEvent = { kind: 'pressed', isReady: false };
const pressedReady: OpeningEvent = { kind: 'pressed', isReady: true };
const readEnded: OpeningEvent = { kind: 'readEnded' };
const waitedLongEnough: OpeningEvent = { kind: 'waitedLongEnough' };

describe('the opening of the digest', () => {
  it('starts closed', () => {
    expect(initialOpening).toEqual(closed);
  });

  it.each([
    [closed, pressed, waiting],
    [closed, pressedReady, open],
    [closed, readEnded, closed],
    [closed, waitedLongEnough, closed],
    [waiting, pressed, closed],
    [waiting, pressedReady, closed],
    [waiting, readEnded, open],
    [waiting, waitedLongEnough, open],
    [open, pressed, closed],
    [open, pressedReady, closed],
    [open, readEnded, open],
    [open, waitedLongEnough, open],
  ])('%o, %o → %o', (state, event, next) => {
    expect(transition(state, event)).toEqual(next);
  });

  it.each([
    [closed, []],
    [waiting, [{ kind: 'read' }, { kind: 'wait', ms: WAIT_MS }]],
    [open, []],
  ])('%o runs %o', (state, effects) => {
    expect(fx(state)).toEqual(effects);
  });
});
