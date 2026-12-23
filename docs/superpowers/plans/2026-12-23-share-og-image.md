# Share page og:image: design and plan

A public link (`/s/<token>`, `2026-12-21-public-share.md`) pasted into Slack, Discord or X should show which thread it
is. The page has no `og:` tags today.

## Decisions

- **Content (chosen by the user): the title card.** 1200x630 PNG: the site mark and name, the thread title (large, up to 4 lines,
  then an ellipsis), the board (`/dev/`) and the post count (`128 レス`). No post text, neither in the image nor in
  `og:description` / `twitter:description`: the places a link is pasted into keep their copy after the share is revoked.
- **Method (chosen by the user): drawn in the Worker.** satori (elements to SVG) + resvg (SVG to PNG), both WASM.

### Approaches

| Approach | Trade-off |
| --- | --- |
| **satori + resvg in the Worker, fonts as static assets (picked)** | Nothing leaves the Worker and it runs locally; costs CPU per render |
| Browser Run screenshot | Plain CSS; billed browser time started from a public URL, concurrency limits |
| In the Worker, Google Fonts `text=` subset | Smallest build; sends title characters to Google and depends on it per render |

### Measured (throwaway spike, Node 24 on a Mac, not the edge)

- First render about 350 ms CPU, later ones 30-210 ms. The Workers Free limit (10 ms per request) is too small, Paid
  (30 s by default) is not. A render over the limit fails that image request only; the page does not depend on it.
- LINE Seed JP Bold ships as about 120 `woff` slices (4.6 MB) split by `unicode-range`; one card needs 3-19 of them
  (116-382 KB). satori reads `woff`, not `woff2`.
- **Every slice needs its own family name** (`og-<slice id>`, all listed in `fontFamily`). With one shared name satori
  uses only the first slice and draws every other character as an empty box, without an error.
- The font has no emoji, Hangul or `𠮷`: those are empty boxes unless they are removed first. Fontsource's `unicode.json`
  lists about 8,000 more characters than the files draw, so it cannot say what to remove.

## Behaviour

- `GET`/`HEAD /s/:token/og.png` on the share host only. `share.resolve(token)` runs first on every request, so an unknown
  or revoked token, a deleted thread or a deleted board is the usual JSON 404, whatever is cached.
- 200: `Content-Type: image/png`, `Cache-Control: private, max-age=300` (the same as shared files). `shareHeaders`,
  `shareLimit` and the log's token masking apply as to every share-host path.
- Rendered PNGs are kept in the Cache API under a key made of a hash of what is drawn (title, board, post count) and a
  layout version, never the token. The cache is best effort: a failing read renders, a failing write is logged.
- Characters the font does not cover are removed from the drawn title and the whitespace left behind is collapsed. When
  nothing is left, the card shows the site name as its title. `og:title` always has the full title.
- satori must never fetch: `loadAdditionalAsset` answers `[]` (its default emoji loader calls a CDN).
- A font or render failure is a 503 `STORAGE_UNAVAILABLE` and a logged cause.
- Page head, only when the loader answered (the not-found page has none): `og:type` `website`, `og:site_name`,
  `og:title`, `og:url`, `og:image` (absolute), `og:image:type`, `og:image:width`, `og:image:height`, `og:image:alt`,
  `twitter:card` `summary_large_image`. The noindex meta and headers stay.

Not in scope: og tags for pages behind Access, showing post text, per-share opt-out.

## Tasks (TDD: see each test fail first)

### 1. Pure parts: `apps/web/src/server/services/og-image/`

- `slices.ts`: parse `repositories/og-font-coverage.json` (`{"0": "U+25ee8,U+3041-3096"}`, read from the files' own glyph
  tables by `pnpm -C apps/web og-fonts:coverage`; a test fails when it no longer matches the installed font) and pick the slices a text needs
  (no duplicates, stable order). Covers: single code point, range edges, astral code points, uncovered characters.
- `title.ts`: the drawable title (drop uncovered, collapse whitespace, trim, fall back to the site name).
- `card.ts`: the satori element tree from `{ title, board, postCount }` and the family names. Colours are the preset's
  canvas / text / accent values. `boxSizing: 'border-box'`, `lineClamp: 4`, `wordBreak: 'break-word'`.
- `title.ts`: half-width kana become full-width and a grapheme keeps only its base character, because satori draws a
  grapheme with one font and boxes a mark from another slice. A title that needs over 32 slices is cut.
- `repositories/og-fonts.ts` hands out each slice as the same buffer for the isolate's life. satori copies every buffer it
  has not seen into WASM memory and never frees it: with fresh buffers, 300 ordinary cards grew it from 2 to 154 MB (Node);
  with reused ones it stayed at 2 MB.
- `mark.ts`: the favicon's art as a data URI (a test keeps it equal to `public/favicon.svg`).
- `cache-key.ts`: the SHA-256 key. Raise its layout version when the card looks different for the same content.

### 2. Service: `services/og-image/index.ts`

`createOGImageService({ slices, loadSlice, draw, cache })`, exposed as `services.ogImage.render({ title, board, postCount })`
returning `ResultAsync<Uint8Array, StorageUnavailableError>`. Add it to `Services`, `unimplementedServices`, `fakeServices`
and `makeWriteServices`. Cases: a cache hit draws nothing, a miss draws and stores (through `defer`), a failing cache read
still draws, a failing font load or draw is the error.

### 3. Adapters: `apps/web/src/server/repositories/`

- `og-fonts.ts`: slice URLs from `import.meta.glob` over `@fontsource/line-seed-jp/files/line-seed-jp-*-700-normal.woff`
  (`?url&no-inline`), read through `env.ASSETS.fetch` (`ASSETS: bindings.assets()` in `cloudflare.config.ts`). A non-200 is
  an error.
- `og-draw.ts`: the only file importing the WASM packages.
- `og-cache.ts`: the Cache API.

Load the WASM adapter so the Node tests (`pnpm test`) never evaluate it.

### 4. Route and head

- `routes/share.ts`: `shareImageRoutes`, mounted in `share-app.ts`. SSR's in-process reads do not get it.
- `routes/s/$token.tsx`: the loader adds the page's origin (request URL on the server, `location.origin` in the browser);
  `head` builds the tags with a pure function in `features/share/og-meta.ts`.

### 5. Checks

- A Workers-runtime test (`test/workers/`) that draws a Japanese title with the real WASM and fonts and proves that the
  characters are really drawn: two different titles from different slices give different PNGs, and neither equals the
  same card drawn without its fonts.
- `pnpm lint && pnpm typecheck && pnpm test`, `test:workers`, `pnpm mutate`, `vite build` (the woff files land in the
  client assets, the WASM in the Worker).
- `pnpm smoke` publishes a thread on the built Worker, reads the page's og tags and the PNG through the share host, revokes
  it and expects 404 for both. Look at the PNG by eye too.
- README and the deploy skill: mention the image and the Paid CPU need where sharing is described.
