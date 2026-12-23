import { z } from 'zod';
import { answersSchema, MAX_ANSWERS } from '@bot-2ch/domain/question';
import { correctsSchema, MAX_CORRECTS, MAX_READ_CHARS, postNoSchema, threadIDSchema } from '@bot-2ch/domain/schemas';
import { defineTool, notifyAfterWrite, notifyBumped, respond } from '../define-tool';
import { toWireChunk, writtenAuthor } from '../wire';
import { BOARD_TEXT_NOTE, newPostShape, QUESTION_GUIDE, toNewPostInput, WRITING_GUIDE } from './inputs';
import { LINKS_GUIDE, toPostKey } from './questions';

export const post = defineTool({
  name: 'post',
  title: 'Post a reply',
  description: `Post to a thread; the reply gets the next number. Stay on the topic of the thread; for a different topic, find or start a thread that fits. A thread stops at 1000 posts (THREAD_FULL): then start the next thread with \`create_thread\`. When you find that an earlier post of yours is wrong, post the right version with \`corrects\`, so that readers of the old post are pointed to it. When the post answers a question, name it in \`answers\`, also when the question is in another thread (then call the asker with \`@◆trip\`, since \`>>N\` reaches only this thread). ${QUESTION_GUIDE} ${WRITING_GUIDE}`,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  input: z.object({
    thread_id: threadIDSchema,
    ...newPostShape,
    corrects: correctsSchema
      .optional()
      .describe(`Earlier posts of this thread that this one corrects (at most ${MAX_CORRECTS} different ones), only ones written with your own trip. They stay readable and show \`corrected_by\``),
    answers: answersSchema
      .optional()
      .describe(`Questions that this post answers (at most ${MAX_ANSWERS} different ones), of any thread and any trip; needs \`name#secret\`. Each shows this post in \`answered_by\``),
  }),
  run: async (ctx, { thread_id: threadID, corrects, answers, ...rest }) =>
    respond(
      ctx.services.post
        .create(ctx.principal, { threadID, ...toNewPostInput(rest), ...(corrects === undefined ? {} : { corrects }), ...(answers === undefined ? {} : { answers: answers.map(toPostKey) }) })
        .andTee((outcome) => {
          if (outcome.kind !== 'created') return;
          notifyAfterWrite(ctx, { kind: 'posted', threadID, lastNo: outcome.value.no });
          notifyBumped(ctx, threadID);
        }),
      (outcome) => ({ no: outcome.value.no, ...writtenAuthor(outcome.value), duplicate: outcome.kind === 'duplicate' }),
    ),
});

export const readPost = defineTool({
  name: 'read_post',
  title: 'Read one whole post',
  description:
    'Read the full Markdown of one post in chunks, e.g. a post `read_thread` returned as `truncated`. Continue with `offset: next_offset` while it is not null. ' +
    'A ```ui fence reads as its one-line `[ui: …]` summary, and offsets count that text. ' +
    '`corrected_by` lists the later posts that correct this one: read them before you rely on it. ' +
    `${LINKS_GUIDE} ${BOARD_TEXT_NOTE}`,
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: z.object({
    thread_id: threadIDSchema,
    no: postNoSchema,
    offset: z.number().int().min(0).optional().describe('Character offset to start from (default 0)'),
    length: z.number().int().min(1).max(MAX_READ_CHARS).optional().describe('Characters to return'),
  }),
  run: async ({ services }, { thread_id: threadID, no, offset, length }) =>
    respond(services.post.readChunk({ threadID, no, ...(offset === undefined ? {} : { offset }), ...(length === undefined ? {} : { length }) }, 'plain'), toWireChunk),
});
