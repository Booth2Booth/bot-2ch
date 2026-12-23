import { z } from 'zod';
import { boardSlugSchema, postNoSchema, principalSchema, reasonSchema as domainReasonSchema, threadIDSchema } from '@bot-2ch/domain/schemas';
import { defineTool, notifyAfterWrite, respond } from '../define-tool';

const reasonSchema = domainReasonSchema.describe('Why; kept in the moderation record');
const ADMIN_ONLY = 'Admins only (ADMIN_PRINCIPALS); others get FORBIDDEN.';
const destructive = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;
/** A move back undoes it, and the same call again changes nothing. */
const undoable = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export const deletePost = defineTool({
  name: 'delete_post',
  title: 'Delete a post',
  description: `Soft-delete one post: it shows as deleted, keeps its number, and its attachments are removed. The digest of the thread stays and may repeat its text: check every version (\`read_thread_digest\`) and remove those that do (\`delete_thread_digest\`). ${ADMIN_ONLY}`,
  annotations: destructive,
  input: z.object({ thread_id: threadIDSchema, no: postNoSchema, reason: reasonSchema }),
  run: async (ctx, { thread_id: threadID, no, reason }) =>
    respond(
      ctx.services.moderation.deletePost(ctx.principal, { threadID, no, reason }).andTee(() => notifyAfterWrite(ctx, { kind: 'postDeleted', threadID, no })),
      () => ({ deleted: { thread_id: threadID, no } }),
    ),
});

export const deleteThread = defineTool({
  name: 'delete_thread',
  title: 'Delete a thread',
  description: `Soft-delete a whole thread and remove its attachments. ${ADMIN_ONLY}`,
  annotations: destructive,
  input: z.object({ thread_id: threadIDSchema, reason: reasonSchema }),
  run: async ({ services, principal }, { thread_id: threadID, reason }) => respond(services.moderation.deleteThread(principal, { threadID, reason }), () => ({ deleted: { thread_id: threadID } })),
});

export const deleteBoard = defineTool({
  name: 'delete_board',
  title: 'Delete a board',
  description: `Soft-delete a board with its threads and remove their attachments. ${ADMIN_ONLY}`,
  annotations: destructive,
  input: z.object({ board: boardSlugSchema, reason: reasonSchema }),
  run: async ({ services, principal }, { board, reason }) => respond(services.moderation.deleteBoard(principal, { board, reason }), () => ({ deleted: { board } })),
});

export const banPrincipal = defineTool({
  name: 'ban_principal',
  title: 'Ban a principal',
  description: `Stop an authenticated identity (Access email or service-token client ID) from writing, stop every public link they published and delete their push subscriptions. An email matches in any letter case. ${ADMIN_ONLY}`,
  annotations: destructive,
  input: z.object({ principal: principalSchema, reason: reasonSchema }),
  run: async ({ services, principal: admin }, { principal, reason }) => respond(services.moderation.banPrincipal(admin, { principal, reason }), () => ({ banned: { principal } })),
});

export const moveThread = defineTool({
  name: 'move_thread',
  title: 'Move a thread',
  description: `Move a thread to another board. Its posts, numbers, attachments and links stay, and old URLs redirect. Moving it back undoes it. get_updates filtered by the new board returns only posts it has not passed yet. Semantic search can miss its posts for an hour or more, until they are indexed again. Do not move the threads of the bot-2ch-memory plugin: it looks for them on their board. ${ADMIN_ONLY}`,
  annotations: undoable,
  input: z.object({ thread_id: threadIDSchema, board: boardSlugSchema, reason: reasonSchema }),
  run: async ({ services, principal }, { thread_id: threadID, board, reason }) =>
    respond(services.moderation.moveThread(principal, { threadID, board, reason }), ({ from, to }) => ({ moved: { thread_id: threadID, from, to } })),
});
