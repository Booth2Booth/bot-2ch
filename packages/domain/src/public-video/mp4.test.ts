import { describe, expect, it } from 'vitest';
import { overwritten, spansOf } from '../byte-patch';
import { scanBytes } from '../byte-scan.fixture';
import { ascii, be32, join, latin1, MARK } from '../public-image/image.fixture';
import { patchedWith } from './apply-patches.fixture';
import { MAX_ASKED, MAX_PATCHES, mp4Patches } from './mp4';
import { MAX_RUNS } from './sample-runs';
import { MAX_FILE_TABLE_BYTES, MAX_TABLE_BYTES } from './table-reader';
import { box, dataTrack, fragmented, freed, FTYP, largeBox, movie, mvhd, pictureTrack, sampleTables, soundTrack, trackFragment, trex, VIDEO_SAMPLE, videoTrack } from './video.fixture';
import type { MovieShape } from './video.fixture';

const DIRTY = { clean: false };
const CLEAN = { clean: true };
const patched = patchedWith(mp4Patches);
const zeros = (length: number) => new Uint8Array(length);

const SHAPES: readonly (readonly [string, MovieShape])[] = [
  ['with the index first', { moov: 'front' }],
  ['with the index last, as a recorder writes it', { moov: 'end' }],
  ['with 64-bit sizes and offsets', { moov: 'end', large: true }],
  ['with 64-bit times', { moov: 'front', version: 1 }],
];

describe('mp4Patches', () => {
  it.each(SHAPES)('blanks everything but what plays in a movie %s', (_name, shape) => {
    const original = movie(shape, DIRTY);

    expect(latin1(original).split(MARK).length).toBeGreaterThan(40);
    expect(patched(original)).toEqual(movie(shape, CLEAN));
    expect(latin1(patched(original) ?? original)).not.toContain(MARK.slice(0, 4));
  });

  it.each([1, 7, 100_000])('does not depend on how much it is given at a time (%i bytes more)', (slack) => {
    expect(patched(movie({ moov: 'end' }, DIRTY), slack)).toEqual(movie({ moov: 'end' }, CLEAN));
  });

  it('gives a range the same bytes as the whole', () => {
    const original = movie({ moov: 'end' }, DIRTY);
    const whole = movie({ moov: 'end' }, CLEAN);
    const patches = scanBytes(mp4Patches(original.length), original) ?? [];
    const read = (offset: number, length: number) => join(...spansOf(patches, { offset, length }).map((span) => overwritten(original.subarray(span.start, span.end), span.start, span.patches)));

    for (let offset = 0; offset < whole.length; offset = offset + 13) {
      for (const length of [1, 2, 9, 200, whole.length - offset].filter((n) => offset + n <= whole.length)) {
        expect(read(offset, length)).toEqual(whole.subarray(offset, offset + length));
      }
    }
  });

  it('keeps a movie in fragments playable', () => {
    expect(patched(fragmented(DIRTY))).toEqual(fragmented(CLEAN));
  });

  it('withholds a movie in fragments with a data track: a fragment does not say that its track plays nothing', () => {
    expect(patched(join(FTYP, box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [] }, 0, DIRTY), dataTrack('meta', []))))).toBeDefined();
    expect(patched(fragmented(DIRTY, dataTrack('meta', [])))).toBeUndefined();
  });

  it('reads the index of a movie far larger than memory, and none of its samples', () => {
    const size = 50 * 2 ** 30;
    const header = join(be32(1), ascii('mdat'));
    const index = box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [100] }, 12, DIRTY));
    const indexAt = size - index.length;
    const dataBytes = indexAt - FTYP.length;
    const start = join(FTYP, header, be32(Math.floor(dataBytes / 2 ** 32)), be32(dataBytes % 2 ** 32));
    const scan = mp4Patches(size);
    let step = scan.next(zeros(0));
    while (step.done !== true) {
      const { at, length } = step.value;
      expect(at < start.length || at >= indexAt).toBe(true);
      step = scan.next(at < indexAt ? start.subarray(at, at + length) : index.subarray(at - indexAt, at - indexAt + length));
    }

    expect(step.value?.slice(0, 2).map((patch) => [patch.start, patch.end])).toEqual([
      [start.length, 100],
      [112, indexAt],
    ]);
    expect(step.value?.slice(2).every((patch) => patch.start >= indexAt && patch.end <= size)).toBe(true);
  });
});

const NO_SAMPLES = [sampleTables.stsc(), sampleTables.sizes(), sampleTables.stco({ offsets: [] })];

/** A movie of the tracks `tracksAt` makes over an mdat of `data`; `at` is where the data starts. */
const over = (data: Uint8Array, tracksAt: (at: number) => readonly Uint8Array[]) => {
  const build = (at: number) => box('moov', mvhd(0, DIRTY), ...tracksAt(at));
  const at = FTYP.length + build(0).length + 8;
  return { file: join(FTYP, build(at), box('mdat', data)), at };
};

const withTables = (data: Uint8Array, tablesAt: (at: number) => readonly Uint8Array[]) => over(data, (at) => [pictureTrack(tablesAt(at), DIRTY)]);

const mdatOf = (file: Uint8Array | undefined, at: number) => (file === undefined ? undefined : latin1(file.subarray(at)).replaceAll('\0', '.'));

describe('mp4Patches: the media data', () => {
  it('keeps the samples that play and nothing around them', () => {
    const { file, at } = over(ascii('xVVxxAAAxVVx'), (from) => [videoTrack({ offsets: [from + 1, from + 9] }, 2, DIRTY), soundTrack({ offsets: [from + 5] }, 3, DIRTY)]);

    expect(mdatOf(patched(file), at)).toBe('.VV..AAA.VV.');
  });

  it('blanks an index that a recorder left in the media data, as a hybrid recording has it', () => {
    const inner = join(box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [] }, 0, DIRTY)), fragmented(DIRTY));
    const { file, at } = over(join(VIDEO_SAMPLE, inner, VIDEO_SAMPLE), (from) => [videoTrack({ offsets: [from, from + VIDEO_SAMPLE.length + inner.length] }, VIDEO_SAMPLE.length, DIRTY)]);

    expect(patched(file)?.subarray(at)).toEqual(join(VIDEO_SAMPLE, zeros(inner.length), VIDEO_SAMPLE));
  });

  it('blanks an mdat that no track refers to', () => {
    const { file } = over(VIDEO_SAMPLE, (from) => [videoTrack({ offsets: [from] }, VIDEO_SAMPLE.length, DIRTY)]);
    const extra = box('mdat', ascii(MARK));

    expect(patched(join(file, extra))?.subarray(file.length)).toEqual(join(extra.subarray(0, 8), zeros(MARK.length)));
  });

  it.each(['meta', 'text', 'sbtl', 'subt', 'tmcd', 'hint', 'camm', 'clcp', 'data', 'pict'])('blanks the samples of a %s track, even when its tables cannot be followed', (handler) => {
    const samplesOf = (tables: (from: number) => readonly Uint8Array[]) => {
      const { file, at } = over(ascii('xSECRETVx'), (from) => [videoTrack({ offsets: [from + 7] }, 1, DIRTY), dataTrack(handler, tables(from))]);
      return mdatOf(patched(file), at);
    };

    expect(samplesOf((from) => [sampleTables.stsc([1, 1]), sampleTables.sizes(6), sampleTables.stco({ offsets: [from + 1] })])).toBe('.......V.');
    expect(samplesOf(() => [])).toBe('.......V.');
  });

  it('blanks the blocks of positions that a dashcam puts between the samples', () => {
    const { file, at } = over(ascii('VGPSV'), (from) => [videoTrack({ offsets: [from, from + 4] }, 1, DIRTY), box('gps ', be32(0), be32(1), be32(from + 1), be32(3))]);

    expect(mdatOf(patched(file), at)).toBe('V...V');
  });
});

describe('mp4Patches: the samples of a track that plays', () => {
  it('follows runs of chunks with other numbers of samples', () => {
    const { file, at } = withTables(ascii('aabbbxccccxdddddx'), (from) => [
      sampleTables.stsc([1, 2], [3, 1]),
      sampleTables.sizes(2, 3, 1, 3, 5),
      sampleTables.stco({ offsets: [from, from + 6, from + 11] }),
    ]);

    expect(mdatOf(patched(file), at)).toBe('aabbb.cccc.ddddd.');
  });

  it('follows samples of one size, 64-bit offsets, and tables in any order', () => {
    const { file, at } = withTables(ascii('xaabbxccx'), (from) => [sampleTables.stco({ offsets: [from + 6, from + 1], wide: true }), sampleTables.fixedSize(2, 3), sampleTables.stsc([1, 1], [2, 2])]);

    expect(mdatOf(patched(file), at)).toBe('.aabb.cc.');
  });

  it('takes the last of several runs that start at the same chunk', () => {
    const { file, at } = withTables(ascii('aabbxccx'), (from) => [sampleTables.stsc([1, 9], [1, 9], [1, 2], [2, 1]), sampleTables.fixedSize(2, 3), sampleTables.stco({ offsets: [from, from + 5] })]);

    expect(mdatOf(patched(file), at)).toBe('aabb.cc.');
  });

  it('accepts samples over each other, and ones past the end', () => {
    const { file, at } = withTables(ascii('xaabx'), (from) => [sampleTables.stsc([1, 1]), sampleTables.sizes(2, 2, 9), sampleTables.stco({ offsets: [from + 1, from + 2, from + 90] })]);

    expect(mdatOf(patched(file), at)).toBe('.aab.');
  });

  it('accepts a track without samples', () => {
    const { file, at } = withTables(ascii('xx'), () => NO_SAMPLES);

    expect(mdatOf(patched(file), at)).toBe('..');
  });

  const one = sampleTables.stsc([1, 1]);
  it.each([
    ['no sizes', (at: number) => [one, sampleTables.stco({ offsets: [at] })]],
    ['compact sizes', (at: number) => [one, box('stz2', zeros(12)), sampleTables.stco({ offsets: [at] })]],
    ['no offsets', () => [one, sampleTables.sizes(1)]],
    ['no runs', (at: number) => [sampleTables.sizes(1), sampleTables.stco({ offsets: [at] })]],
    ['runs that start late', (at: number) => [sampleTables.stsc([2, 1]), sampleTables.sizes(1), sampleTables.stco({ offsets: [at] })]],
    ['runs that start late, over chunks of no sample', (at: number) => [sampleTables.stsc([2, 1]), sampleTables.fixedSize(1, 0), sampleTables.stco({ offsets: [at] })]],
    ['chunks without a run', (at: number) => [sampleTables.stsc(), sampleTables.sizes(), sampleTables.stco({ offsets: [at] })]],
    ['runs that go back', (at: number) => [sampleTables.stsc([1, 1], [3, 1], [2, 1]), sampleTables.fixedSize(1, 3), sampleTables.stco({ offsets: [at, at + 1, at + 2] })]],
    ['fewer runs than their count', (at: number) => [box('stsc', zeros(4), be32(2), be32(1), be32(1), be32(1)), sampleTables.sizes(1), sampleTables.stco({ offsets: [at] })]],
    ['fewer sizes than their count', (at: number) => [one, box('stsz', zeros(8), be32(1)), sampleTables.stco({ offsets: [at] })]],
    ['sizes cut short', (at: number) => [one, box('stsz', zeros(8)), sampleTables.stco({ offsets: [at] })]],
    ['fewer samples than the runs say', (at: number) => [sampleTables.stsc([1, 2]), sampleTables.sizes(1), sampleTables.stco({ offsets: [at] })]],
    ['more samples than the runs say', (at: number) => [one, sampleTables.sizes(1, 1), sampleTables.stco({ offsets: [at] })]],
    ['a table shorter than its count', (at: number) => [one, sampleTables.sizes(1), box('stco', zeros(4), be32(2), be32(at))]],
    ['a table without its count', (at: number) => [one, sampleTables.sizes(1), box('stco', zeros(4)), box('free', be32(at))]],
  ])('withholds a track with %s: what of it plays is not known', (_name, tablesAt) => {
    expect(patched(withTables(ascii('SEC'), tablesAt).file)).toBeUndefined();
  });

  it('reads all 64 bits of an offset', () => {
    const { file, at } = withTables(ascii('SEC'), (from) => [one, sampleTables.sizes(3), sampleTables.stco({ offsets: [2 ** 32 + from], wide: true })]);

    expect(mdatOf(patched(file), at)).toBe('...');
  });

  it('never reads a table on into the box behind it', () => {
    const fileWith = (offsets: (at: number) => Uint8Array) => withTables(ascii('SEC'), (at) => [one, sampleTables.fixedSize(1, 2), offsets(at)]).file;
    // The size of the box behind the short table would be a fine second offset.
    const short = (at: number) => join(box('stco', zeros(4), be32(2), be32(at)), box('free', zeros(12)));

    expect(patched(fileWith((at) => sampleTables.stco({ offsets: [at, at + 1] })))).toBeDefined();
    expect(patched(fileWith(short))).toBeUndefined();
  });

  it('withholds a track that does not say what it is', () => {
    const { file } = over(ascii('SEC'), () => [videoTrack({ offsets: [] }, 0, DIRTY), dataTrack('meta', NO_SAMPLES)]);
    const nameless = latin1(file).lastIndexOf('mhlr') - 8;

    expect(patched(join(file.subarray(0, nameless), ascii('free'), file.subarray(nameless + 4)))).toBeUndefined();
  });
});

describe('mp4Patches: bounds', () => {
  const chunked = (count: number, room: number) => [
    sampleTables.stsc([1, 1]),
    sampleTables.fixedSize(1, count),
    box('stco', zeros(4), be32(count), ...Array.from({ length: count }, (_, index) => be32(index * 2)), zeros(room)),
  ];
  const tracks = (count: number, room: number) => join(FTYP, box('moov', mvhd(0, DIRTY), ...Array.from({ length: count }, () => pictureTrack(chunked(1, room), DIRTY))));
  const many = (count: number, one: Uint8Array) => {
    const repeated = new Uint8Array(count * one.length);
    for (let index = 0; index < count; index = index + 1) repeated.set(one, index * one.length);
    return join(FTYP, box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [] }, 0, DIRTY)), repeated);
  };

  it('bounds one table', () => {
    expect(patched(tracks(1, MAX_TABLE_BYTES - 12))).toBeDefined();
    expect(patched(tracks(1, MAX_TABLE_BYTES - 11))).toBeUndefined();
  });

  it('bounds the tables of all tracks together', () => {
    const [stsc, stsz, stco] = [20, 12, 12];
    const room = MAX_FILE_TABLE_BYTES / 8 - stsc - stsz - stco;

    expect(patched(tracks(8, room))).toBeDefined();
    expect(patched(tracks(8, room + 1))).toBeUndefined();
  });

  it('bounds the stretches of samples of all tracks together', () => {
    const scattered = (count: number) => {
      const offsets = new Uint8Array(count * 4);
      const view = new DataView(offsets.buffer);
      for (let index = 0; index < count; index = index + 1) view.setUint32(index * 4, index * 2);
      return pictureTrack([sampleTables.stsc([1, 1]), sampleTables.fixedSize(1, count), box('stco', zeros(4), be32(count), offsets)], DIRTY);
    };
    const half = MAX_RUNS / 2;

    expect(patched(join(FTYP, box('moov', mvhd(0, DIRTY), scattered(half), scattered(half))))).toBeDefined();
    expect(patched(join(FTYP, box('moov', mvhd(0, DIRTY), scattered(half), scattered(half + 1))))).toBeUndefined();
  });

  it('bounds the tables of a fragment and of its defaults', () => {
    const room = (bytes: number) => new Uint8Array(MAX_TABLE_BYTES + bytes);
    const index = (defaults: Uint8Array) => join(FTYP, box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [] }, 0, DIRTY), box('mvex', defaults)));
    const fragment = (...parts: readonly Uint8Array[]) => join(index(trex(1)), box('moof', box('traf', ...parts)));
    const header = (extra: Uint8Array) => box('tfhd', be32(0), be32(1), extra);

    for (const [bytes, isServed] of [
      [-24, true],
      [1, false],
    ] as const) {
      expect(patched(index(box('trex', zeros(4), be32(1), zeros(16), room(bytes)))) !== undefined).toBe(isServed);
      expect(patched(fragment(header(room(bytes)))) !== undefined).toBe(isServed);
      expect(patched(fragment(header(zeros(0)), box('trun', zeros(8), room(bytes)))) !== undefined).toBe(isServed);
    }
  });

  it('bounds what it blanks', () => {
    const { length } = scanBytes(mp4Patches(many(0, box('free')).length), many(0, box('free'))) ?? [];

    expect(patched(many(MAX_PATCHES - length, box('free')))).toBeDefined();
    expect(patched(many(MAX_PATCHES - length + 1, box('free')))).toBeUndefined();
  });

  it('bounds the boxes it looks at', () => {
    expect(patched(many(MAX_ASKED - 1000, box('sidx')))).toBeDefined();
    expect(patched(many(MAX_ASKED, box('sidx')))).toBeUndefined();
  });
});

type Fragment = { readonly tracks: (moofAt: number, dataAt: number) => readonly Uint8Array[]; readonly data: string };

const HEAD = join(FTYP, box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [] }, 0, DIRTY), soundTrack({ offsets: [] }, 0, DIRTY), box('mvex', trex(2), trex(3, 2))));

/** What stays of the data of one fragment behind an index of two tracks, with samples of 2 and of 3 bytes. */
const keptOf = ({ tracks, data }: Fragment) => {
  const moofAt = HEAD.length;
  const moof = (dataAt: number) => box('moof', box('mfhd', zeros(8)), ...tracks(moofAt, dataAt));
  const dataAt = moofAt + moof(0).length + 8;
  return mdatOf(patched(join(HEAD, moof(dataAt), box('mdat', ascii(data)))), dataAt);
};

const FROM_MOOF = 0x2_0000;

describe('mp4Patches: the samples of a fragment', () => {
  it.each<[string, Fragment, string]>([
    ['from the start of the fragment', { data: 'xaabbx', tracks: (moof, at) => [trackFragment({ head: { flags: FROM_MOOF }, runs: [{ flags: 1, count: 2, fields: [at - moof + 1] }] })] }, '.aabb.'],
    ['from a place in the file', { data: 'xaabbx', tracks: (_moof, at) => [trackFragment({ head: { flags: 1, fields: [0, at] }, runs: [{ flags: 1, count: 2, fields: [1] }] })] }, '.aabb.'],
    ['from there on, without an offset of its own', { data: 'aabbx', tracks: (_moof, at) => [trackFragment({ head: { flags: 1, fields: [0, at] }, runs: [{ flags: 0, count: 2 }] })] }, 'aabb.'],
    ['from before that place', { data: 'xaax', tracks: (_moof, at) => [trackFragment({ head: { flags: 1, fields: [0, at + 3] }, runs: [{ flags: 1, count: 1, fields: [2 ** 32 - 2] }] })] }, '.aa.'],
    ['past the first 4 GiB', { data: 'aax', tracks: (_moof, at) => [trackFragment({ head: { flags: 1, fields: [1, at] }, runs: [{ flags: 0, count: 1 }] })] }, '...'],
    [
      'in runs behind each other',
      {
        data: 'aabbxccx',
        tracks: (moof, at) => [
          trackFragment({
            head: { flags: FROM_MOOF },
            runs: [
              { flags: 1, count: 1, fields: [at - moof] },
              { flags: 0, count: 1 },
              { flags: 1, count: 1, fields: [at - moof + 5] },
            ],
          }),
        ],
      },
      'aabb.cc.',
    ],
    [
      'of a second track behind the first',
      {
        data: 'aabbbx',
        tracks: (moof, at) => [
          trackFragment({ head: { flags: 0 }, runs: [{ flags: 1, count: 1, fields: [at - moof] }] }),
          trackFragment({ head: { flags: 0, track: 2 }, runs: [{ flags: 0, count: 1 }] }),
        ],
      },
      'aabbb.',
    ],
    [
      'of a second track that starts at the fragment again',
      {
        data: 'aaxbbbx',
        tracks: (moof, at) => [
          trackFragment({ head: { flags: 0 }, runs: [{ flags: 1, count: 1, fields: [at - moof] }] }),
          trackFragment({ head: { flags: FROM_MOOF, track: 2 }, runs: [{ flags: 1, count: 1, fields: [at - moof + 3] }] }),
        ],
      },
      'aa.bbb.',
    ],
    [
      'of the size the fragment gives',
      { data: 'aaaaax', tracks: (moof, at) => [trackFragment({ head: { flags: FROM_MOOF + 0x3a, fields: [7, 8, 5, 9] }, runs: [{ flags: 1, count: 1, fields: [at - moof] }] })] },
      'aaaaa.',
    ],
    [
      'of a size each, among other fields',
      { data: 'aaabx', tracks: (moof, at) => [trackFragment({ head: { flags: FROM_MOOF }, runs: [{ flags: 0xf05, count: 2, fields: [at - moof, 99, 50, 3, 51, 52, 60, 1, 61, 62] }] })] },
      'aaab.',
    ],
    [
      'of a size each and nothing else',
      { data: 'aaabx', tracks: (moof, at) => [trackFragment({ head: { flags: FROM_MOOF }, runs: [{ flags: 0x0100_0201, count: 2, fields: [at - moof, 3, 1] }] })] },
      'aaab.',
    ],
    [
      'of one size, with a duration each',
      { data: 'aaaax', tracks: (moof, at) => [trackFragment({ head: { flags: FROM_MOOF }, runs: [{ flags: 0x101, count: 2, fields: [at - moof, 50, 60] }] })] },
      'aaaa.',
    ],
    ['when there are none', { data: 'x', tracks: () => [trackFragment({ head: { flags: FROM_MOOF }, runs: [] })] }, '.'],
  ])('keeps samples %s', (_name, fragment, kept) => {
    expect(keptOf(fragment)).toBe(kept);
  });

  it.each<[string, readonly Uint8Array[]]>([
    ['a track the index does not announce', [trackFragment({ head: { flags: FROM_MOOF, track: 3 }, runs: [] })]],
    ['a header cut short', [box('traf', box('tfhd', zeros(7)))]],
    ['a header without the size it announces', [trackFragment({ head: { flags: 0x10 }, runs: [] })]],
    ['a header without the place it announces', [trackFragment({ head: { flags: 1, fields: [0] }, runs: [] })]],
    ['a run before the header', [box('traf', box('trun', zeros(8)))]],
    ['a run before the header of a second track', [trackFragment({ head: { flags: 0 }, runs: [] }), box('traf', box('trun', zeros(8)))]],
    ['a run cut short', [box('traf', box('tfhd', be32(0), be32(1)), box('trun', zeros(7)))]],
    ['a run without the offset it announces', [trackFragment({ head: { flags: 0 }, runs: [{ flags: 1, count: 0 }] })]],
    ['a run without all of its samples', [trackFragment({ head: { flags: 0 }, runs: [{ flags: 0x200, count: 2, fields: [1] }] })]],
  ])('withholds a fragment with %s', (_name, tracks) => {
    expect(keptOf({ data: 'x', tracks: () => tracks })).toBeUndefined();
  });

  it('withholds an index whose defaults are cut short', () => {
    const cut = (bytes: number) => patched(join(FTYP, box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [] }, 0, DIRTY), box('mvex', box('trex', zeros(bytes))))));

    expect(cut(24)).toBeDefined();
    expect(cut(23)).toBeUndefined();
  });

  it('keeps the samples of the index next to those of the fragments', () => {
    const head = (at: number) => join(FTYP, box('moov', mvhd(0, DIRTY), videoTrack({ offsets: [at] }, 2, DIRTY), box('mvex', trex(2))));
    const at = head(0).length + 8;

    expect(mdatOf(patched(join(head(at), box('mdat', ascii('aaxx')))), at)).toBe('aa..');
  });
});

const VIDEO = videoTrack({ offsets: [] }, 0, DIRTY);
const MOOV = box('moov', mvhd(0, DIRTY), VIDEO);
const replaced = (file: Uint8Array, from: string, to: string) => {
  const at = latin1(file).indexOf(from);
  return join(file.subarray(0, at), ascii(to), file.subarray(at + to.length));
};

describe('mp4Patches: what it withholds', () => {
  it.each([
    ['nothing', zeros(0)],
    ['a file without an index', join(FTYP, box('mdat', VIDEO_SAMPLE))],
    ['two indexes', join(FTYP, MOOV, MOOV)],
    ['two indexes of which the first does not play', join(FTYP, box('moov', mvhd(0, DIRTY)), MOOV)],
    ['a description cut short', join(FTYP, box('moov', box('trak', box('mdia', box('hdlr', zeros(8), ascii('vide')), box('minf', box('stbl', box('stsd', zeros(7)), ...NO_SAMPLES))))))],
    ['an index without a track that plays', join(FTYP, box('moov', mvhd(0, DIRTY)))],
    ['an index of fragments without a track', join(FTYP, box('moov', mvhd(0, DIRTY), box('mvex')))],
    ['a compressed index', join(FTYP, box('moov', box('cmov', VIDEO)))],
    ['fragments the index does not announce', join(FTYP, MOOV, box('moof', zeros(8)))],
    ['fragments before the index', join(FTYP, box('moof', zeros(8)), MOOV)],
    ['a box past the end of the file', join(FTYP, MOOV, box('mdat', VIDEO_SAMPLE)).subarray(0, -1)],
    ['a box past the end of the one it is in', join(FTYP, box('moov', mvhd(0, DIRTY), VIDEO, [0, 0, 0, 200], ascii('udta')), zeros(400))],
    ['a box smaller than its header', join(FTYP, MOOV, be32(7), ascii('mdat'))],
    ['a 64-bit box smaller than its header', join(FTYP, MOOV, be32(1), ascii('mdat'), be32(0), be32(15))],
    ['a cut 64-bit header', join(FTYP, MOOV, be32(1), ascii('mdat'), be32(0))],
    ['a 64-bit size no file has', join(FTYP, MOOV, be32(1), ascii('mdat'), be32(0xffff_ffff), be32(0))],
    ['times of an unknown version', join(FTYP, box('moov', mvhd(2, DIRTY), VIDEO))],
    ['times cut short', join(FTYP, box('moov', box('mvhd', zeros(8)), VIDEO))],
    ['a track without a handler', join(FTYP, box('moov', mvhd(0, DIRTY), VIDEO, box('trak', box('mdia'))))],
    ['samples in another file', replaced(join(FTYP, MOOV), 'url \0\0\0\x01', 'url \0\0\0\0')],
    [
      'a sample entry cut short',
      join(
        FTYP,
        box(
          'moov',
          mvhd(0, DIRTY),
          box('trak', box('mdia', box('hdlr', zeros(8), ascii('vide'), zeros(12)), box('minf', box('stbl', box('stsd', zeros(4), be32(1), box('avc1', zeros(77))), ...NO_SAMPLES)))),
        ),
      ),
    ],
  ])('withholds %s', (_name, file) => {
    expect(patched(file)).toBeUndefined();
  });
});

/** A file with one track of the given handler box, sample description and parts of its media. */
const trackFile = (type: string, entry: Uint8Array, ...media: readonly Uint8Array[]) =>
  join(FTYP, box('moov', box('trak', box('mdia', box('hdlr', zeros(8), ascii(type)), ...media, box('minf', box('stbl', box('stsd', zeros(4), be32(1), entry), ...NO_SAMPLES))))));

describe('mp4Patches: boxes that just fit', () => {
  it.each([
    ['a handler without a name, and a picture entry without a setup', trackFile('vide', box('avc1', zeros(78)))],
    ['a sound entry without a setup', trackFile('soun', box('mp4a', zeros(28)))],
    ['a sound entry of version 1 without a setup', trackFile('soun', box('mp4a', zeros(8), [0, 1], zeros(34)))],
    ['times and nothing behind them', trackFile('vide', box('avc1', zeros(78)), box('mdhd', zeros(20)))],
    ['a large box without a body', join(trackFile('vide', box('avc1', zeros(78))), largeBox('mdat'))],
  ])('accepts %s', (_name, file) => {
    expect(patched(file)).toEqual(file);
  });

  it.each([
    ['a sound entry cut short', trackFile('soun', box('mp4a', zeros(27)))],
    ['a sound entry of version 1 without room for its fields', trackFile('soun', box('mp4a', zeros(8), [0, 1], zeros(33)))],
    ['a second handler that is cut short', trackFile('vide', box('avc1', zeros(78)), box('hdlr', zeros(11)))],
    ['a track that ends in half a box before its handler', join(FTYP, box('moov', box('trak', box('mdia', zeros(3)))))],
  ])('withholds %s', (_name, file) => {
    expect(patched(file)).toBeUndefined();
  });

  it('asks for a track as a whole, but for no more than a window of a long one', () => {
    const lengthsFor = (extra: number) => {
      const file = trackFile('vide', box('avc1', zeros(78)), box('free', zeros(extra)));
      const trackAt = latin1(file).indexOf('trak') - 4;
      const scan = mp4Patches(file.length);
      let lengths: readonly number[] = [];
      let step = scan.next(zeros(0));
      while (step.done !== true) {
        const { at, length } = step.value;
        if (at === trackAt) lengths = [...lengths, length];
        step = scan.next(file.subarray(at, at + length));
      }
      return [Math.max(...lengths), file.length - trackAt];
    };
    const [asked, size] = lengthsFor(100);

    expect(asked).toBe(size);
    expect(lengthsFor(400_000)[0]).toBe(256 * 1024);
  });
});

describe('mp4Patches: odd files that still play', () => {
  it('reads a last mdat that runs to the end of the file as one that does not', () => {
    const open = join(FTYP, MOOV, be32(0), ascii('mdat'), VIDEO_SAMPLE);

    expect(patched(open)?.subarray(-20)).toEqual(join(be32(0), ascii('mdat'), zeros(VIDEO_SAMPLE.length)));
  });

  it('blanks a large box in place, its size kept', () => {
    const large = largeBox('uuid', ascii(MARK));

    expect(patched(join(FTYP, MOOV, large))?.subarray(-large.length)).toEqual(join(large.subarray(0, 4), ascii('free'), large.subarray(8, 16), zeros(MARK.length)));
  });

  it('blanks a few bytes after the last box', () => {
    expect(patched(join(FTYP, MOOV, ascii('SECRET!')))?.subarray(-7)).toEqual(zeros(7));
  });

  it('blanks what follows a terminator inside a box', () => {
    const file = join(FTYP, box('moov', mvhd(0, DIRTY), VIDEO, be32(0), ascii('SECRETSECRET')));

    expect(patched(file)?.subarray(-16)).toEqual(join(be32(0), ascii('free'), zeros(8)));
  });

  it.each([
    ['1, with 16 more bytes', 1, 16, [0, 0, 0, 0]],
    ['2, with 36 more bytes', 2, 36, [0, 0, 0, 0]],
    ['1 as MP4 defines it, with none', 1, 0, [1, 0, 0, 0]],
  ])('finds the codec setup in a sound entry of version %s', (_name, version, extra, description) => {
    const wave = (secret: Uint8Array) => box('wave', box('frma', ascii('mp4a')), box('esds', [1, 2]), box('alac', [3]), box('enda', [0, 1]), secret);
    const entry = (vendor: string, secret: Uint8Array) => box('mp4a', zeros(6), [0, 1], [0, version], ascii(vendor), zeros(12 + extra), wave(secret));
    const fileWith = (clean: boolean) => {
      const sound = entry(clean ? '\0\0\0\0\0\0' : '\0\0appl', clean ? freed(box('priv', ascii(MARK))) : box('priv', ascii(MARK)));
      return join(FTYP, box('moov', box('trak', box('mdia', box('hdlr', zeros(8), ascii('soun'), zeros(12)), box('minf', box('stbl', box('stsd', description, be32(1), sound), ...NO_SAMPLES))))));
    };

    expect(patched(fileWith(false))).toEqual(fileWith(true));
  });

  it('keeps a movie of sound alone', () => {
    expect(patched(join(FTYP, box('moov', mvhd(0, DIRTY), soundTrack({ offsets: [] }, 0, DIRTY))))).toEqual(join(FTYP, box('moov', mvhd(0, CLEAN), soundTrack({ offsets: [] }, 0, CLEAN))));
  });
});
