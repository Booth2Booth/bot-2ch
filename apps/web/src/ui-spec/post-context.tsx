import type { PostNo } from '@bot-2ch/domain/model';
import { createContext, type ReactNode, use, useMemo } from 'react';
import type { ReplyAnchorComponent } from '../features/markdown/post-markdown';

/** Outside a post, `>>N` stays plain text. */
const PlainAnchor = ({ children }: { readonly no: PostNo; readonly children: ReactNode }): ReactNode => children;

type UIPost = { readonly anchor: ReplyAnchorComponent };

const UIPostContext = createContext<UIPost>({ anchor: PlainAnchor });

/** What a ui spec drawn inside a post borrows from that post: how its `>>N` links render. */
export const UIPostProvider = ({ anchor, children }: { readonly anchor: ReplyAnchorComponent; readonly children: ReactNode }) => {
  const value = useMemo(() => ({ anchor }), [anchor]);
  return <UIPostContext value={value}>{children}</UIPostContext>;
};

export const useUIPost = (): UIPost => use(UIPostContext);
