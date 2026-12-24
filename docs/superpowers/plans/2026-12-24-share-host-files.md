# Files on the share host: videos, sizes and memory

What the share host (design spec §8.4) answers for a video, what its JSON says about an attachment, and how much memory
a file takes on the way out. The main host behind Access keeps serving the stored bytes.

## Decisions

- **Nothing holds a file whole.** A file is read twice: once to find what to keep (a *scan*, a pure generator in
  `packages/domain` that asks for bytes by position), once to send it. The scan keeps one window of bytes, and the
  second read is a stream. So there is no limit on concurrent requests, no 503 and no state in the isolate, and no
  quint spec: nothing is held that would have to be released.
- **MP4 and every other file that starts with `ftyp`**: the same length out as in. Boxes are kept by name; every other
  box becomes a `free` box of zeros, and the kept ones lose their times, handler names and encoder names. A track that
  is neither picture nor sound is dropped.
- **The media data (`mdat`) keeps only what plays.** The sample tables of the picture and sound tracks, and the runs of
  the fragments, say which bytes are samples; every other byte of every `mdat` becomes zero. So nothing has to be known
  about what else a recorder leaves there: an index it wrote before the final one, the samples of dropped tracks,
  blocks of positions. The price is that the tables of the tracks that play must be readable: a movie whose tables do
  not agree with each other, or that uses compact sample sizes (`stz2`), is a 404.
- **WebM and Matroska**: the same, with `Void` elements. ffmpeg copies the location of a phone video into the tags of the WebM it
  makes (checked with ffmpeg 8 on a made-up clip), so serving WebM as it is would leave the common conversion open.
- A file that cannot be read within the bounds is a 404 on the share host, as for images.
- **A file whose type upload could not name** is a 404 when its first bytes look like a box, a Matroska element or a
  damaged form of either. A type of image or video that nothing here can clean is a 404 too.
- **Both reads see the same version** of the object: every read after the first asks for the first one's ETag, and a
  replaced or deleted object ends the answer.
- **A JPEG with several orientations** keeps the first, which is the one Chromium and WebKit turn the image by (checked
  in both; the image looks as it did when all of them were sent).
- **On the share page** a file that the host does not send is a chip with one line instead of a player and a link. The
  type tells for QuickTime; for an image or a video the page asks the host once it failed to load, because that also
  happens without a network, or for a codec the browser lacks. Only a 404 brings the line.
- The same length keeps `Range` working: a patch says which bytes of the original to overwrite, so a range is a slice of
  the same whole. Long stretches without a patch are piped by the runtime, not by JavaScript.
- **ETag**: `"<attachment id>-public-<version>"` for everything on the share host. `If-Range` with any other tag (the
  digest that was sent before) gets the whole file. The version goes up when the rules change.
- **JSON**: `bytes`, `sha256` and `createdAt` of an attachment are not sent. The page shows no size.

## Bounds

All are per file, and past one the answer is a 404 unless the table says otherwise. Whatever is collected on the way is
appended in place and counted while it is collected.

| What | Bound |
| --- | --- |
| Reads of R2 for one scan | 256 |
| Bytes read by one scan | 256 MiB |
| Questions about one MP4 (one or two a box) | 524,288 |
| Questions about one WebM (one an element) | 1,048,576 |
| Questions about one image (one a part) | 1,048,576 |
| Stretches to overwrite in one video | 65,536 |
| One sample table | 2 MiB |
| All sample tables and fragment runs together | 8 MiB |
| Stretches of samples in one MP4 | 524,288 |
| Parts of one image, kept or new | 4,096 each |
| Size of an image | 32 MiB |
| Spans of one answer | 64 (then longer spans) |

What this means for recordings: a file of the default 50 MiB upload cap from a browser recorder or ffmpeg plays, in
fragments or not (90 minutes of sound and 45 minutes of video in fragments of a second were tried). Refused are movies of
more than about 2.4 hours at 60 pictures a second or 3 hours of AAC sound (one sample table), of more than about 2.4
hours when every sample is a chunk of its own, and files in more than 256 fragments of over 1 MiB each, or whose
fragments are spread over more than 256 MiB.

## Steps (Red, Green, Refactor; one commit each)

1. `byte-scan.ts`, `byte-patch.ts`: the read protocol; overwriting a chunk; the spans of a range.
2. `public-video/mp4.ts`: a marker planted in every place is absent, whole and by range; what plays is untouched.
3. `public-video/webm.ts`: the same.
4. `public-image/*`: the parsers as scans, checked by the tests they already have, at several chunk sizes.
5. `services/attachment/scan-object.ts`, `FileStore.snapshot`, `openShared`, the headers and the ETag.
6. The JSON of the share API and the attachment list without a size.
7. Workers tests (Content-Length, ranges, cancelled requests), ffmpeg clips, memory, design spec.

## Measured (local workerd)

Requests for one 31 MiB JPEG at the same time. "Growth" is the resident memory of the whole workerd process over its
start; "isolate" is the largest heap and buffers the inspector saw, with whatever was not collected yet.

| Requests | Growth | Isolate |
| --- | --- | --- |
| 8 | 33 MB | 44 MB |
| 24 | 37 MB | 82 MB |
| 48 | 113 MB | 86 MB |

A long part of an image is piped by the runtime, like the long stretches of a video, and the scan of a JPEG does not
read a byte twice. A request whose client stops reading holds nothing in the isolate.

CPU time of workerd for one request, for made-up files that go up to each bound or past it. The rows of videos are the
scan alone (one byte asked for) unless they say otherwise; the images are whole answers:

| File | CPU |
| --- | --- |
| MP4: 500,000 boxes; 500,000 `mdat`; 20,000 tracks | 0.17 s; 0.23 s; 0.31 s |
| MP4: 380 data tracks of 32,768 chunks (48 MiB) | 0.13 s |
| MP4: 524,000 chunks out of order; 200,000 runs in a fragment | 0.09 s; 0.17 s |
| WebM: a million elements in a track; in a cluster without a size | 0.38 s; 0.31 s |
| JPEG: 30 MiB of one scan | 0.39 s |
| PNG, GIF, WebP: 30 MiB of the smallest parts | 0.30 s; 0.14 s; 0.61 s |
| MP4 and WebM: a whole answer of 45 MiB with 65,000 stretches to overwrite | 0.41 s; 0.44 s |
| A real recording of 48 MiB in fragments of a second | 0.14 s |

## Known remainders

- The scan runs again for every request, each range included; its answer is not kept.
- `If-None-Match` is not answered with a 304.
- Audio files in Ogg are sent as they are, like documents and archives.
- An attachment ID is a ULID, which holds the time of the upload.
- A Matroska file that is refused, and a refused file of a type nobody could name (HEIC among them), still show as a link
  on the share page: a link does not load anything that could fail.
- Without JavaScript a refused image or video keeps its place and its link.
- Metadata inside the coded stream is not removed.
- An encrypted MP4 is sent but does not play, because the boxes that say how to decrypt it are dropped.
- A track inside a track: an MP4 is sent without the inner one, a WebM is a 404.
