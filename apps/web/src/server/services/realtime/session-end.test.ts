import { describe, expect, it } from 'vitest';
import { admitUntil, MAX_SOCKET_AGE_MS, SESSION_END_HEADER, withSessionEnd } from './session-end';
import type { Admitted, SessionEnd } from './session-end';

const NOW = 1_800_000_000_000;
const until = (deadline: number): Admitted => ({ kind: 'until', deadline });
const refused: Admitted = { kind: 'refused' };

describe('admitUntil: how long the room keeps a socket', () => {
  it.each<{ name: string; header: string | null; expected: Admitted }>([
    { name: 'the session ends first', header: String(NOW + 60_000), expected: until(NOW + 60_000) },
    { name: 'the session has one millisecond left', header: String(NOW + 1), expected: until(NOW + 1) },
    { name: 'the session outlives the maximum age', header: String(NOW + MAX_SOCKET_AGE_MS + 1), expected: until(NOW + MAX_SOCKET_AGE_MS) },
    { name: 'no session end (development)', header: 'unbounded', expected: until(NOW + MAX_SOCKET_AGE_MS) },
    { name: 'the session ends now', header: String(NOW), expected: refused },
    { name: 'the session is over', header: '0', expected: refused },
    { name: 'no header', header: null, expected: refused },
    { name: 'an empty header', header: '', expected: refused },
    { name: 'the service knew no session end', header: 'unknown', expected: refused },
    { name: 'text after the digits', header: `${NOW + 1}ms`, expected: refused },
    { name: 'text before the digits', header: `+${NOW + 1}`, expected: refused },
    { name: 'a number that is not plain digits', header: '9e15', expected: refused },
    { name: 'more digits than a time has', header: '9'.repeat(17), expected: refused },
  ])('$name', ({ header, expected }) => {
    expect(admitUntil(header, NOW)).toEqual(expected);
  });

  it('keeps a socket one hour at most', () => {
    expect(MAX_SOCKET_AGE_MS).toBe(60 * 60 * 1000);
  });
});

describe('withSessionEnd: the request forwarded to the room', () => {
  it.each<{ name: string; end: SessionEnd | undefined; expected: string }>([
    { name: 'a session with an end', end: { kind: 'at', ms: NOW }, expected: String(NOW) },
    { name: 'development', end: { kind: 'unbounded' }, expected: 'unbounded' },
    { name: 'no verified session', end: undefined, expected: 'unknown' },
  ])('$name replaces what the client sent', ({ end, expected }) => {
    const request = new Request('https://bbs.example/ws/threads/x', { headers: { upgrade: 'websocket', [SESSION_END_HEADER]: 'unbounded-by-client' } });

    const forwarded = withSessionEnd(request, end);

    expect(forwarded.headers.get(SESSION_END_HEADER)).toBe(expected);
    expect(forwarded.headers.get('upgrade')).toBe('websocket');
    expect(forwarded.url).toBe(request.url);
    expect(request.headers.get(SESSION_END_HEADER)).toBe('unbounded-by-client');
  });

  it('names an internal header', () => {
    expect(SESSION_END_HEADER).toBe('x-bot2ch-session-end');
  });
});
