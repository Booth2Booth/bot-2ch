import type { HotWindow } from '@bot-2ch/domain/hot';

/**
 * Whether a hot threads request (MCP, REST and the page's own refetches) spends a search: a title query, or the week's
 * window, which counts seven days of posts. A shorter window is bounded by the read limit alone, like list_boards.
 */
export const hotSpendsSearch = (input: { readonly window: HotWindow; readonly query?: string }): boolean => input.query !== undefined || input.window === '7d';
