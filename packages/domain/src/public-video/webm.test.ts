import { describe, expect, it } from 'vitest';
import { scanBytes } from '../byte-scan.fixture';
import { ascii, join, latin1, MARK } from '../public-image/image.fixture';
import { patchedWith } from './apply-patches.fixture';
import { EBML, element, endless, recording, voided, webmInfo, webmTrack } from './video.fixture';
import type { RecordingShape } from './video.fixture';
import { webmPatches } from './webm';

const DIRTY = { clean: false };
const CLEAN = { clean: true };
const patched = patchedWith(webmPatches);

const TRACKS = element('1654ae6b', webmTrack(1, DIRTY));
const CLEAN_TRACKS = element('1654ae6b', webmTrack(1, CLEAN));
const file = (...parts: readonly Uint8Array[]) => join(EBML, element('18538067', join(...parts)));

describe('webmPatches', () => {
  it.each<[string, RecordingShape]>([
    ['with its tags first', { live: false, tags: 'front' }],
    ['with its tags last', { live: false, tags: 'end' }],
    ['of unknown length, as a browser records it', { live: true, tags: 'end' }],
  ])('blanks everything but what plays in a recording %s', (_name, shape) => {
    const original = recording(shape, DIRTY);

    expect(latin1(original).split(MARK).length).toBeGreaterThan(80);
    expect(patched(original)).toEqual(recording(shape, CLEAN));
    expect(latin1(patched(original) ?? original)).not.toContain(MARK.slice(0, 4));
  });

  it.each([1, 7, 100_000])('does not depend on how much it is given at a time (%i bytes more)', (slack) => {
    expect(patched(recording({ live: true, tags: 'end' }, DIRTY), slack)).toEqual(recording({ live: true, tags: 'end' }, CLEAN));
  });

  it.each([0, 1, 100, 123, 124, 125, 126, 127, 128, 129, 20_000])('puts one Void in the place of a tag of %i bytes', (length) => {
    const tags = element('1254c367', new Uint8Array(length).fill(1), length < 127 ? 1 : 4);

    expect(patched(file(TRACKS, tags))).toEqual(file(CLEAN_TRACKS, voided(tags.length)));
  });

  it('does not ask for what is in a cluster of known size', () => {
    const [head, block] = [file(TRACKS, element('1f43b675', ascii('VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV'))), 24];
    const scan = webmPatches(head.length);
    let step = scan.next(new Uint8Array(0));
    while (step.done !== true) {
      expect(step.value.at).toBeLessThan(head.length - block);
      step = scan.next(head.subarray(step.value.at, step.value.at + step.value.length));
    }
    expect(step.value).toBeDefined();
  });

  it('has nothing to change in a file that only plays', () => {
    const plain = file(element('1654ae6b', element('ae', element('83', [1], 1))), element('1f43b675', ascii('VVVV')));

    expect(scanBytes(webmPatches(plain.length), plain)).toEqual([]);
  });

  it('writes the size of a Void of more than 4 GiB', () => {
    const start = join(EBML, Uint8Array.from([0x18, 0x53, 0x80, 0x67, 0xff]), TRACKS);
    const length = 5 * 2 ** 32 + 77;
    const head = join(start, Uint8Array.from([0x19, 0x41, 0xa4, 0x69, 0x01, 0, 0, 5, 0, 0, 0, 77]));
    const scan = webmPatches(head.length + length);
    let step = scan.next(new Uint8Array(0));
    while (step.done !== true) step = scan.next(head.subarray(step.value.at, step.value.at + step.value.length));

    // 12 bytes of header became 9, so the Void is three bytes longer.
    expect(step.value?.at(-1)).toEqual({ start: start.length, end: head.length + length, lead: Uint8Array.from([0xec, 0x01, 0, 0, 5, 0, 0, 0, 80]) });
  });

  it('blanks what is not a track among the tracks, whatever it holds', () => {
    const secret = element('ec', join(element('83', [1], 1), ascii(MARK)), 1);

    expect(patched(file(element('1654ae6b', join(secret, webmTrack(1, DIRTY)))))).toEqual(file(element('1654ae6b', join(voided(secret.length), webmTrack(1, CLEAN)))));
  });

  it('blanks what stands outside the segment', () => {
    const secret = element('ec', ascii(MARK), 1);

    expect(patched(join(file(TRACKS), secret))).toEqual(join(file(CLEAN_TRACKS), voided(secret.length)));
  });

  it.each([
    ['nothing', new Uint8Array()],
    ['a header alone', EBML],
    ['a segment without tracks', file(webmInfo(DIRTY))],
    ['a subtitle track: its text lies in the clusters', recording({ live: false, tags: 'end' }, DIRTY, webmTrack(17, DIRTY))],
    ['a metadata track', recording({ live: false, tags: 'end' }, DIRTY, webmTrack(33, DIRTY))],
    ['a track type of no bytes', file(element('1654ae6b', element('ae', element('83', [], 1))))],
    ['a file cut in an element', file(TRACKS, element('1f43b675', ascii('VVVV'))).subarray(0, -1)],
    ['an element past the end of the one it is in', file(element('1654ae6b', join(webmTrack(1, DIRTY), [0xbf, 0x90])))],
    ['tags of unknown length', join(EBML, endless('18538067', TRACKS, endless('1254c367')))],
    ['a block of unknown length', join(EBML, endless('18538067', TRACKS, endless('1f43b675', endless('a0'))))],
    ['a file without a header', element('18538067', TRACKS)],
    ['two headers', join(EBML, file(TRACKS))],
    ['two segments', join(file(TRACKS), element('18538067', TRACKS))],
    ['a size that stands past the end of its parent', join(file(TRACKS, Uint8Array.from([0x1f, 0x43, 0xb6, 0x75])), [0xff, 0x80])],
    ['an ID of more than four bytes', file(TRACKS, Uint8Array.from([0x08, 0, 0, 0, 1, 0x80]))],
    ['a size of more than eight bytes', file(TRACKS, Uint8Array.from([0xec, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]))],
    ['a second file behind the first', join(file(TRACKS), file(TRACKS))],
    ['a second file behind a live one', join(EBML, endless('18538067', TRACKS, endless('1f43b675'), file(TRACKS)))],
    ['a segment in a segment', file(TRACKS, element('18538067', TRACKS))],
  ])('withholds %s', (_name, bytes) => {
    expect(patched(bytes)).toBeUndefined();
  });
});
