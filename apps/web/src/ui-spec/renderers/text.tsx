import type { textKind } from '@bot-2ch/domain/ui-spec/kinds/text';
import type { ReactElement } from 'react';
import type { z } from 'zod';
import { PostMarkdown } from '../../features/markdown/post-markdown';
import { useUIPost } from '../post-context';

export type TextRendererProps = z.output<(typeof textKind)['props']>;

const NO_ATTACHMENTS = [] as const;
/** A post has one highlight budget; 20 Texts × 4 fences must not each get another, so code in a Text stays plain. */
const NO_HIGHLIGHT = 0;

export const TextRenderer = ({ props }: { readonly props: TextRendererProps }): ReactElement => {
  const { anchor } = useUIPost();
  return <PostMarkdown markdown={props.markdown} attachments={NO_ATTACHMENTS} anchor={anchor} allowUIFences={false} highlightChars={NO_HIGHLIGHT} />;
};
