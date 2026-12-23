import type { Post } from '@bot-2ch/domain/model';
import { textCharsOf, toPlainText } from '@bot-2ch/domain/ui-spec/plain-text';
import { lineKind } from '@bot-2ch/domain/ui-spec/kinds/line';
import { visiblePost } from './domain.fixture';

/** A post body with one Line chart in a ui fence between two lines of text. */
export const CHART_BODY = ['室温です', '', '```ui', JSON.stringify(lineKind.example), '```', '', '以上'].join('\n');

export const CHART_PLAIN = toPlainText(CHART_BODY);

export const chartPost: Post = {
  ...visiblePost,
  state: {
    kind: 'visible',
    author: { name: '名無し', trip: null },
    body: { kind: 'full', markdown: CHART_BODY, chars: Array.from(CHART_BODY).length, textChars: textCharsOf(CHART_BODY) },
    attachments: [],
    replyTo: [],
    correctedBy: [],
  },
};
