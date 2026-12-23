import { describe, expect, it } from 'vitest';
import { compactMemoryBody } from './compact-memory-body';

const FOOTER = '<sub>session 34567890 · claude-code · opus · main@197a41e</sub>';
const NOTICE = '<task-notification>\n<task-id>b1</task-id>\n\n<summary>Background command "x" completed</summary>\n</task-notification>';
const LISTED_NOTICE = NOTICE.replaceAll(/\s*\n\s*/g, ' ');

const text = (markdown: string) => ({ type: 'Text', props: { markdown } });
const fence = (spec: unknown): string => `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;
const workFence = ({ edits, commands }: { readonly edits?: string; readonly commands?: string }): string =>
  fence({
    root: 'work',
    elements: {
      work: { type: 'Disclosure', props: { summary: '変更 1 件' }, children: [...(edits === undefined ? [] : ['edits']), ...(commands === undefined ? [] : ['commands'])] },
      ...(edits === undefined ? {} : { edits: text(edits) }),
      ...(commands === undefined ? {} : { commands: text(commands) }),
    },
  });
const post = (...sections: readonly string[]): string => [...sections, FOOTER].join('\n\n');

describe('compactMemoryBody: the command list', () => {
  it('removes the work fence and keeps the request, the result, the file names and the footer', () => {
    const body = post('**依頼**: 直して 😀', '**結果**: 直した', '**変更**: `a.ts`', workFence({ edits: '**変更**: `src/a.ts`', commands: '**実行**: `pnpm test`' }));
    expect(compactMemoryBody(body)).toBe(post('**依頼**: 直して 😀', '**結果**: 直した', '**変更**: `a.ts`'));
  });

  it('writes the file names when only the fence held them, without folders and once each', () => {
    const edits = '**変更**: `src/a/index.ts` `src/b/index.ts` `` od`d/x`y.ts `` `dir/` …（+2）';
    expect(compactMemoryBody(post('**結果**: ok', workFence({ edits })))).toBe(post('**結果**: ok', '**変更**: `index.ts` `` x`y.ts `` `dir/` …（+2）'));
  });

  it('takes a 変更 the answer itself wrote for no file line only when it starts no paragraph', () => {
    const edits = '**変更**: `src/a.ts`';
    expect(compactMemoryBody(post('**結果**: see **変更**: x', workFence({ edits })))).toBe(post('**結果**: see **変更**: x', '**変更**: `a.ts`'));
    expect(compactMemoryBody(post('**変更**: `a.ts`', workFence({ edits })))).toBe(post('**変更**: `a.ts`'));
  });

  it('counts the omitted files only from the end of the line', () => {
    expect(compactMemoryBody(post('**結果**: ok', workFence({ edits: '**変更**: `s/a.ts` …（+12）' })))).toBe(post('**結果**: ok', '**変更**: `a.ts` …（+12）'));
    expect(compactMemoryBody(post('**結果**: ok', workFence({ edits: '**変更**: `s/a …（+2）.ts`' })))).toBe(post('**結果**: ok', '**変更**: `a …（+2）.ts`'));
  });

  it('leaves the footer alone when the post held nothing but commands', () => {
    expect(compactMemoryBody(post(workFence({ commands: '**実行**: `ls`' })))).toBe(FOOTER);
  });

  it('removes the unfolded list of the first version, which stood before the result', () => {
    expect(compactMemoryBody(post('**依頼**: x', '**変更**: `src/a.ts`', '**実行**: `a\n\nb` `c`', '**結果**: done'))).toBe(post('**依頼**: x', '**変更**: `src/a.ts`', '**結果**: done'));
    expect(compactMemoryBody(post('**実行**: `ls`', '**結果**: done'))).toBe(post('**結果**: done'));
    expect(compactMemoryBody(post('**依頼**: x', '**実行**: `ls`'))).toBe(post('**依頼**: x'));
  });

  it('keeps the words a request has after a quoted command line', () => {
    const quoted = '**依頼**: これを見て\n\n**実行**: `pnpm test`\n\nこの後に `x` を直して';
    expect(compactMemoryBody(post(quoted, '**結果**: done'))).toBe(post(quoted, '**結果**: done'));
    const quotedLast = '**依頼**: これを見て\n\n**実行**: `pnpm test`';
    expect(compactMemoryBody(post(quotedLast, '**結果**: done', workFence({ commands: '**実行**: `ls`' })))).toBe(post(quotedLast, '**結果**: done'));
  });

  it('removes a command line with longer ticks and a count of the omitted ones', () => {
    expect(compactMemoryBody(post('**依頼**: x', '**実行**: `` echo `date` `` `ls` …（+12）', '**結果**: done'))).toBe(post('**依頼**: x', '**結果**: done'));
  });

  it('removes only the fence in front of the footer, not one the answer shows', () => {
    const shown = workFence({ commands: '**実行**: `shown`' });
    const body = post('**結果**: 例', shown, 'です');
    expect(compactMemoryBody(body)).toBe(body);
    expect(compactMemoryBody(post('**結果**: 例', shown, 'です', workFence({ commands: '**実行**: `ls`' })))).toBe(body);
  });

  it('keeps a 実行 paragraph of the answer', () => {
    const body = post('**依頼**: x', '**結果**: done', '**実行**: `pnpm test`');
    expect(compactMemoryBody(body)).toBe(body);
    const answerOnly = post('**結果**: done', '**実行**: `pnpm test`');
    expect(compactMemoryBody(answerOnly)).toBe(answerOnly);
  });

  it('keeps commands named inside a paragraph of the request', () => {
    const body = post('**依頼**: 次は **実行**: `ls`', '**結果**: done');
    expect(compactMemoryBody(body)).toBe(body);
  });

  it.each([
    ['another ui fence', fence({ root: 't', elements: { t: text('x') } })],
    ['a fence rooted at work that is no Disclosure', fence({ root: 'work', elements: { work: text('x') } })],
    ['a fence whose JSON is broken', '```ui\n{"root":"work"\n```'],
    ['a fence whose JSON is null', '```ui\nnull\n```'],
    ['a work fence shown as code', `\`\`\`\`md\n${workFence({ commands: '**実行**: `ls`' })}\n\`\`\`\``],
  ])('keeps %s', (_name, kept) => {
    const body = post('**結果**: ok', kept);
    expect(compactMemoryBody(body)).toBe(body);
  });
});

describe('compactMemoryBody: task notifications', () => {
  it('removes a request that was a notification, whatever blank lines it holds', () => {
    expect(compactMemoryBody(post(`**依頼**: ${NOTICE}`, '**結果**: done'))).toBe(post('**結果**: done'));
    expect(compactMemoryBody(post(`**依頼**: ${NOTICE}`, '**変更**: `a.ts`'))).toBe(post('**変更**: `a.ts`'));
    expect(compactMemoryBody(post(`**依頼**: ${NOTICE}`))).toBe(FOOTER);
  });

  it('keeps what follows the closing tag', () => {
    expect(compactMemoryBody(post(`**依頼**: ${NOTICE}\n\n直して`, '**結果**: done'))).toBe(post('**依頼**: 直して', '**結果**: done'));
    expect(compactMemoryBody(post(`**依頼**:\n- ${LISTED_NOTICE} 直して\n- b`, '**結果**: done'))).toBe(post('**依頼**:\n- 直して\n- b', '**結果**: done'));
  });

  it('removes several notifications in a row and keeps all that follows, closing tags included', () => {
    expect(compactMemoryBody(post(`**依頼**: ${NOTICE}\n${NOTICE}\n直して`, '**結果**: done'))).toBe(post('**依頼**: 直して', '**結果**: done'));
    expect(compactMemoryBody(post(`**依頼**: ${NOTICE}\nなぜ </task-notification> が残る?`, '**結果**: done'))).toBe(post('**依頼**: なぜ </task-notification> が残る?', '**結果**: done'));
  });

  it('removes a notification cut before its closing tag', () => {
    expect(compactMemoryBody(post('**依頼**: <task-notification>\n<task-id>b', workFence({ commands: '**実行**: `ls`' })))).toBe(FOOTER);
  });

  it('removes the notifications of a list and keeps the other requests', () => {
    expect(compactMemoryBody(post(`**依頼**:\n- a\n- ${LISTED_NOTICE}\n- b`, '**結果**: done'))).toBe(post('**依頼**:\n- a\n- b', '**結果**: done'));
    expect(compactMemoryBody(post(`**依頼**:\n- ${LISTED_NOTICE}\n- ${LISTED_NOTICE}`, '**結果**: done'))).toBe(post('**結果**: done'));
  });

  it('keeps a request or an answer that only quotes the tag', () => {
    const quoted = post('**依頼**: why <task-notification>?', '**結果**: because\n- <task-notification> is a tag');
    expect(compactMemoryBody(quoted)).toBe(quoted);
    const wrapped = post('**依頼**:\n- a\n  b\n- c', '**結果**: done');
    expect(compactMemoryBody(wrapped)).toBe(wrapped);
    const listed = post('**依頼**:\n- why <task-notification>?\n- b');
    expect(compactMemoryBody(listed)).toBe(listed);
  });
});

describe('compactMemoryBody: what it leaves alone', () => {
  it.each([
    ['a post without the footer', `**依頼**: ${NOTICE}\n\n${workFence({ commands: '**実行**: `ls`' })}`],
    ['a post with text after the footer', `${post(`**依頼**: ${NOTICE}`)}\nPS`],
    ['a post that names a footer inside its last paragraph', `**依頼**: ${NOTICE}\n\n**結果**: see ${FOOTER}`],
    ['a work fence in front of a quoted footer', post('**結果**: x', workFence({ commands: '**実行**: `ls`' }), FOOTER, 'です')],
    ['a post with nothing to remove', post('**依頼**: x', '**結果**: done')],
  ])('%s', (_name, body) => {
    expect(compactMemoryBody(body)).toBe(body);
  });

  it('changes nothing the second time', () => {
    const once = compactMemoryBody(post(`**依頼**:\n- a\n- ${LISTED_NOTICE}`, '**結果**: ok', workFence({ edits: '**変更**: `s/a.ts`', commands: '**実行**: `ls`' })));
    expect(compactMemoryBody(once)).toBe(once);
  });
});
