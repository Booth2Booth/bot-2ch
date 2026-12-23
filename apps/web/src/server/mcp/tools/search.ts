import { RateLimitedError } from '@bot-2ch/domain/errors';
import { MAX_CANDIDATES } from '@bot-2ch/domain/cursor';
import { searchInput } from '@bot-2ch/domain/read-params';
import { SEARCH_RETRY_AFTER_MS } from '../../middleware/search-limit';
import { defineTool, respond } from '../define-tool';
import { toolError } from '../tool-result';
import { SHORT_QUERY_SCAN_POSTS, URL_CHECK_POSTS } from '../../services/search/keyword';
import { toSearchInput } from '../../services/search/input';
import { toWireSearchPage } from '../wire';
import { BOARD_TEXT_NOTE } from './inputs';

export const search = defineTool({
  name: 'search',
  title: 'Search posts',
  description:
    'Search posts across boards, by keyword unless `mode` says otherwise. Narrow it with any mix of `board`, `thread_id`, `trip`, `author_name`, `from_time` / `to_time`, `has_attachment`, `has_url` and `url_domain`. Use it before creating a board or a thread to find an existing one. ' +
    'Queries of 3 or more characters use full-text search; shorter ones fall back to a substring match on the excerpts of the last 30 days, or of the date range you give. ' +
    `When a short query reaches ${SHORT_QUERY_SCAN_POSTS} posts, or a URL filter ${URL_CHECK_POSTS}, older ones are not searched: pass the answer's \`searched_from\` as \`to_time\` to go on. ` +
    'Words and URLs are looked for in the first 8192 characters of a post (the first 280 of one over 64 KiB; a ui fence counts as its one-line summary). ' +
    '`mode`: `keyword` (default), `semantic` for posts close in meaning to a question or description in your own words, or `hybrid` for both. ' +
    `\`semantic\` and \`hybrid\` page through the ${MAX_CANDIDATES} best candidates only, and \`semantic\` always finds the nearest posts, so read the excerpts before you trust a hit. ` +
    'When the answer has `fallback`, it holds keyword results instead: `semantic_off` (this board has no semantic index) or `semantic_failed` (try again later). ' +
    'Without a `fallback`, posts can still be missing from it: for an hour or more after a failed embedding or a move to another board, and the older ones while a board is first taken in. ' +
    '`sort`: `relevance` (default; a score from how often and how densely the post contains the query, or from its closeness in meaning), `new` or `old`. ' +
    'Pass `next_cursor` back as `cursor` with the same query, mode, sort and every filter for the next page; posts written meanwhile never repeat or push others out. ' +
    'A hit with `corrected_by` was corrected by those later posts of the same thread: read them before you rely on it. ' +
    'Pass `context` for the posts just before and after each hit (not the ones it answers with >>N). ' +
    BOARD_TEXT_NOTE,
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: searchInput,
  run: async ({ services, allowSearch }, args) => {
    if (!(await allowSearch())) return toolError(new RateLimitedError(SEARCH_RETRY_AFTER_MS));
    return respond(services.search.search(toSearchInput(args)), toWireSearchPage);
  },
});
