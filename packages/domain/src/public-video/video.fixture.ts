import { ascii, be16, be32, join, MARK } from '../public-image/image.fixture';

// MP4 and WebM files built byte by byte. Every place that can carry text about the recording gets MARK.

type Bytes = Uint8Array | readonly number[];

const be64 = (value: number): readonly number[] => [...be32(Math.floor(value / 2 ** 32)), ...be32(value % 2 ** 32)];

const zeros = (length: number): readonly number[] => Array.from({ length }, () => 0);

const SECRET = ascii(MARK);

// --- MP4 ---

export const box = (type: string, ...parts: readonly Bytes[]): Uint8Array => {
  const body = join(...parts);
  return join(be32(body.length + 8), ascii(type), body);
};

/** The same box with a 64-bit size. */
export const largeBox = (type: string, ...parts: readonly Bytes[]): Uint8Array => {
  const body = join(...parts);
  return join(be32(1), ascii(type), be64(body.length + 16), body);
};

/** What a freed box of the same size looks like. */
export const freed = (original: Uint8Array): Uint8Array => join(original.subarray(0, 4), ascii('free'), zeros(original.length - 8));

const full = (type: string, version: number, ...parts: readonly Bytes[]): Uint8Array => box(type, [version, 0, 0, 0], ...parts);

/** Creation and modification time as a recorder writes them: not zero, so a test sees them go. */
const TIME32 = ascii('SENTINEL');
const TIME64 = ascii('SENTINELSENTINEL');

type Clean = { readonly clean: boolean };

const times = (version: number, { clean }: Clean): Bytes => {
  const time = version === 1 ? TIME64 : TIME32;
  return clean ? zeros(time.length) : time;
};

/** `clean`: the file as the share host must send it, built the same way. */
export const mvhd = (version: number, clean: Clean): Uint8Array => full('mvhd', version, times(version, clean), be32(1000), version === 1 ? be64(9) : be32(9), zeros(76), be32(4));

const tkhd = (version: number, clean: Clean): Uint8Array =>
  full('tkhd', version, times(version, clean), be32(1), zeros(4), version === 1 ? be64(9) : be32(9), zeros(52), be32(320 * 65_536), be32(240 * 65_536));

const mdhd = (version: number, clean: Clean): Uint8Array => full('mdhd', version, times(version, clean), be32(1000), version === 1 ? be64(9) : be32(9), [0x55, 0xc4, 0, 0]);

const hdlr = (handler: string, { clean }: Clean): Uint8Array =>
  full('hdlr', 0, clean ? zeros(4) : ascii('mhlr'), ascii(handler), clean ? zeros(12 + MARK.length + 1) : join(ascii('appl'), zeros(8), SECRET, [0]));

export type Chunks = { readonly offsets: readonly number[]; readonly wide?: boolean };

const table = (type: string, entries: readonly Bytes[]): Uint8Array => full(type, 0, be32(entries.length), ...entries);

const stco = ({ offsets, wide = false }: Chunks): Uint8Array =>
  table(
    wide ? 'co64' : 'stco',
    offsets.map((offset) => (wide ? be64(offset) : be32(offset))),
  );

/** One sample of `size` bytes in every chunk. */
const oneSampleEach = (size: number, chunks: Chunks): readonly Uint8Array[] => [
  table('stts', [join(be32(chunks.offsets.length), be32(100))]),
  table('stsc', [join(be32(1), be32(1), be32(1))]),
  full('stsz', 0, be32(size), be32(chunks.offsets.length)),
  stco(chunks),
];

const drop = (original: Uint8Array, { clean }: Clean): Uint8Array => (clean ? freed(original) : original);

/** udta as phones write it, a `meta` with keys, and an XMP uuid box. */
export const secrets = (clean: Clean): Uint8Array =>
  join(
    drop(box('udta', box('\xa9xyz', be16(MARK.length), be16(0x15c7), SECRET), box('loci', zeros(6), SECRET), zeros(4)), clean),
    drop(full('meta', 0, box('keys', SECRET), box('ilst', SECRET)), clean),
    drop(box('uuid', ascii('0123456789abcdef'), SECRET), clean),
    drop(box('free', SECRET), clean),
    drop(box('skip', SECRET), clean),
  );

const videoEntry = (clean: Clean): Uint8Array =>
  box(
    'avc1',
    zeros(6),
    be16(1),
    clean.clean ? zeros(16) : join(zeros(4), ascii('appl'), zeros(8)),
    be16(320),
    be16(240),
    be32(0x48_0000),
    be32(0x48_0000),
    zeros(4),
    be16(1),
    clean.clean ? zeros(32) : join([MARK.length], SECRET, zeros(31 - MARK.length)),
    be16(24),
    [0xff, 0xff],
    box('avcC', [1, 66, 0, 30]),
    box('pasp', be32(1), be32(1)),
    drop(box('priv', SECRET), clean),
  );

const soundEntry = (clean: Clean): Uint8Array =>
  box(
    'mp4a',
    zeros(6),
    be16(1),
    zeros(2),
    clean.clean ? zeros(6) : join(zeros(2), ascii('appl')),
    be16(2),
    be16(16),
    zeros(4),
    be32(48_000 * 65_536),
    box('esds', [0, 0, 0, 0, 3, 1, 2]),
    drop(box('priv', SECRET), clean),
  );

const dinf = (clean: Clean): Uint8Array => box('dinf', full('dref', 0, be32(1), box('url ', [0, 0, 0, 1], clean.clean ? zeros(MARK.length) : SECRET)));

const minf = (header: Uint8Array, entry: Uint8Array, tables: readonly Uint8Array[], clean: Clean): Uint8Array =>
  box('minf', header, dinf(clean), drop(full('hdlr', 0, SECRET), clean), box('stbl', full('stsd', 0, be32(1), entry), ...tables, secrets(clean)));

const trackOf = (version: number, handler: string, body: Uint8Array, clean: Clean): Uint8Array =>
  box(
    'trak',
    tkhd(version, clean),
    box('edts', table('elst', [join(be32(9), be32(0), be32(0x1_0000))])),
    drop(box('tref', box('cdsc', SECRET)), clean),
    box('mdia', mdhd(version, clean), hdlr(handler, clean), body),
    secrets(clean),
  );

export const videoTrack = (chunks: Chunks, size: number, clean: Clean, version = 0): Uint8Array =>
  trackOf(version, 'vide', minf(full('vmhd', 0, zeros(8)), videoEntry(clean), oneSampleEach(size, chunks), clean), clean);

/** A picture track whose samples lie as `tables` says. */
export const pictureTrack = (tables: readonly Uint8Array[], clean: Clean): Uint8Array => trackOf(0, 'vide', minf(full('vmhd', 0, zeros(8)), videoEntry(clean), tables, clean), clean);

export const soundTrack = (chunks: Chunks, size: number, clean: Clean): Uint8Array => trackOf(0, 'soun', minf(full('smhd', 0, zeros(4)), soundEntry(clean), oneSampleEach(size, chunks), clean), clean);

/** A track of `handler` whose samples lie as `tables` says. */
export const dataTrack = (handler: string, tables: readonly Uint8Array[]): Uint8Array =>
  trackOf(0, handler, minf(full('nmhd', 0), box('gpmd', zeros(6), be16(1), SECRET), tables, { clean: false }), { clean: false });

export const sampleTables = {
  stsc: (...runs: readonly (readonly [firstChunk: number, samples: number])[]): Uint8Array =>
    table(
      'stsc',
      runs.map(([first, samples]) => join(be32(first), be32(samples), be32(1))),
    ),
  sizes: (...sizes: readonly number[]): Uint8Array => full('stsz', 0, be32(0), be32(sizes.length), ...sizes.map(be32)),
  fixedSize: (size: number, count: number): Uint8Array => full('stsz', 0, be32(size), be32(count)),
  stco,
};

export const FTYP = box('ftyp', ascii('isom'), be32(512), ascii('isommp41'));

/** Samples: `V` for picture, `A` for sound, MARK for the data track. */
export const VIDEO_SAMPLE = ascii('VVVVVVVVVVVV');
export const SOUND_SAMPLE = ascii('AAAA');
export const DATA_SAMPLE = SECRET;

export type MovieShape = {
  /** moov before mdat (a file made for streaming) or after it (as a recorder writes it). */
  readonly moov: 'front' | 'end';
  readonly large?: boolean;
  readonly version?: number;
};

const ROUNDS = 3;
const ROUND = join(VIDEO_SAMPLE, SOUND_SAMPLE, DATA_SAMPLE);
const CLEAN_ROUND = join(VIDEO_SAMPLE, SOUND_SAMPLE, zeros(DATA_SAMPLE.length));

/** A movie with a picture, a sound and a GPS track interleaved, and MARK in every place that can hold it. */
export const movie = ({ moov: place, large = false, version = 0 }: MovieShape, clean: Clean): Uint8Array => {
  const wrap = large ? largeBox : box;
  const mdat = wrap('mdat', ...Array.from({ length: ROUNDS }, () => (clean.clean ? CLEAN_ROUND : ROUND)));
  const between = secrets(clean);
  const moovAt = (dataAt: number): Uint8Array => {
    const chunks = (skip: number): Chunks => ({ offsets: Array.from({ length: ROUNDS }, (_, round) => dataAt + round * ROUND.length + skip), wide: large });
    const gps = dataTrack('meta', oneSampleEach(DATA_SAMPLE.length, chunks(VIDEO_SAMPLE.length + SOUND_SAMPLE.length)));
    return box(
      'moov',
      mvhd(version, clean),
      videoTrack(chunks(0), VIDEO_SAMPLE.length, clean, version),
      soundTrack(chunks(VIDEO_SAMPLE.length), SOUND_SAMPLE.length, clean),
      drop(gps, clean),
      secrets(clean),
    );
  };
  const header = large ? 16 : 8;
  const before = FTYP.length + between.length + (place === 'front' ? moovAt(0).length : 0);
  const moov = moovAt(before + header);
  return place === 'front' ? join(FTYP, between, moov, mdat, between) : join(FTYP, between, mdat, moov, between);
};

type TrackFragment = {
  /** Fields of tfhd behind the track ID, with the flags that announce them. */
  readonly head: { readonly flags: number; readonly fields?: readonly number[]; readonly track?: number };
  readonly runs: readonly { readonly flags: number; readonly count: number; readonly fields?: readonly number[] }[];
};

/** One track fragment; every field is 32 bits. */
export const trackFragment = ({ head, runs }: TrackFragment, ...extra: readonly Uint8Array[]): Uint8Array =>
  box(
    'traf',
    box('tfhd', be32(head.flags), be32(head.track ?? 1), ...(head.fields ?? []).map(be32)),
    ...runs.map(({ flags, count, fields = [] }) => box('trun', be32(flags), be32(count), ...fields.map(be32))),
    ...extra,
  );

export const trex = (defaultSize: number, track = 1): Uint8Array => full('trex', 0, be32(track), be32(1), be32(0), be32(defaultSize), be32(0));

/** A movie in fragments, as a live recorder writes it, with MARK behind the samples of each. */
export const fragmented = (clean: Clean, ...extraTracks: readonly Uint8Array[]): Uint8Array => {
  const none: Chunks = { offsets: [] };
  const moof = (no: number, dataAt: number) =>
    box(
      'moof',
      full('mfhd', 0, be32(no)),
      trackFragment(
        { head: { flags: 0x2_0000 }, runs: [{ flags: 0x201, count: 1, fields: [dataAt, VIDEO_SAMPLE.length] }] },
        full('tfdt', 0, be32(no)),
        full('sbgp', 0, be32(1)),
        full('sgpd', 0, be32(1)),
        drop(box('uuid', SECRET, SECRET), clean),
      ),
      secrets(clean),
    );
  const fragment = (no: number) => join(drop(full('prft', 0, SECRET), clean), moof(no, moof(no, 0).length + 8), box('mdat', VIDEO_SAMPLE, clean.clean ? zeros(MARK.length) : SECRET));
  return join(
    FTYP,
    box('moov', mvhd(0, clean), videoTrack(none, 0, clean), ...extraTracks, box('mvex', full('mehd', 0, be32(9)), trex(0), secrets(clean))),
    box('sidx', zeros(24)),
    box('styp', ascii('msdh'), be32(0)),
    fragment(1),
    fragment(2),
    drop(full('emsg', 0, SECRET), clean),
    box('mfra', full('tfra', 0, be32(1)), full('mfro', 0, be32(1)), secrets(clean)),
  );
};

// --- WebM ---

/** An element: its ID as hex, a size of `sizeBytes` bytes, the body. */
export const element = (id: string, body: Bytes, sizeBytes = 8): Uint8Array => {
  const size = [...be64(body.length)].slice(8 - sizeBytes);
  return join(
    Uint8Array.from(id.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16)),
    [(size[0] ?? 0) | (0x80 >> (sizeBytes - 1)), ...size.slice(1)],
    body,
  );
};

/** An element that runs until something of a higher level starts, as a live recorder writes it. */
export const endless = (id: string, ...parts: readonly Uint8Array[]): Uint8Array =>
  join(
    Uint8Array.from(id.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16)),
    [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
    ...parts,
  );

/** What a dropped element of `length` bytes looks like: a Void element. */
export const voided = (length: number): Uint8Array => (length <= 128 ? join([0xec, 0x80 | (length - 2)], zeros(length - 2)) : join([0xec, 0x01], be64(length - 9).slice(1), zeros(length - 9)));

const dropElement = (original: Uint8Array, { clean }: Clean): Uint8Array => (clean ? voided(original.length) : original);

const text = ({ clean }: Clean): Bytes => (clean ? zeros(MARK.length) : SECRET);

export const EBML = element('1a45dfa3', element('4282', ascii('webm'), 1), 1);

/** A long text, so that the Void in its place needs a long size. */
const LONG = join(...Array.from({ length: 40 }, () => SECRET));

export const webmTags = (clean: Clean): Uint8Array => dropElement(element('1254c367', element('7373', element('67c8', join(element('45a3', ascii('LOCATION')), element('4487', LONG))))), clean);

export const webmInfo = (clean: Clean): Uint8Array =>
  element(
    '1549a966',
    join(
      dropElement(element('bf', ascii('MARK'), 1), clean),
      element('2ad7b1', [0x0f, 0x42, 0x40], 1),
      element('4489', [0x40, 0, 0, 0], 1),
      dropElement(element('7ba9', SECRET, 1), clean),
      element('4d80', text(clean), 1),
      element('5741', text(clean), 1),
      dropElement(element('4461', SECRET, 1), clean),
      dropElement(element('ec', SECRET, 1), clean),
    ),
  );

export const webmTrack = (type: number, clean: Clean): Uint8Array =>
  element(
    'ae',
    join(
      element('d7', [1], 1),
      element('83', [type], 1),
      dropElement(element('536e', SECRET, 1), clean),
      element('86', ascii('V_VP8'), 1),
      dropElement(element('258688', SECRET, 1), clean),
      element('e0', element('b0', [1, 64], 1), 1),
    ),
  );

const cluster = (...blocks: readonly string[]): Uint8Array => join(element('e7', [0], 1), ...blocks.map((block) => element('a3', ascii(block), 2)));

export type RecordingShape = { readonly live: boolean; readonly tags: 'front' | 'end' };

/** A recording with MARK in every place that can hold it. */
export const recording = ({ live, tags }: RecordingShape, clean: Clean, ...extra: readonly Uint8Array[]): Uint8Array => {
  const wrap = live ? endless : (id: string, ...parts: readonly Uint8Array[]) => element(id, join(...parts));
  const between = join(dropElement(element('1941a469', SECRET), clean), dropElement(element('1043a770', LONG), clean), dropElement(element('ec', SECRET, 1), clean));
  const parts = [
    element('114d9b74', [1, 2, 3], 1),
    webmInfo(clean),
    element('1654ae6b', join(webmTrack(1, clean), webmTrack(2, clean), ...extra)),
    ...(tags === 'front' ? [webmTags(clean)] : []),
    wrap('1f43b675', cluster('VVVV', 'AAAA')),
    wrap('1f43b675', cluster('VVVV')),
    element('1c53bb6b', [1, 2, 3], 1),
    between,
    ...(tags === 'end' ? [webmTags(clean)] : []),
  ];
  return join(EBML, wrap('18538067', ...parts));
};
