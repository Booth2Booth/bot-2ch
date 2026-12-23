import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { z } from 'zod';
import { ValidationError } from './errors';
import type { PostNo, PostRef, QuestionLinks, QuestionState, ThreadID, Trip } from './model';
import { limitSchema } from './read-params';
import type { PageBounds } from './read-params';
import { authorSchema, boardSlugSchema, postNoSchema, threadIDSchema } from './schemas';

// Questions and the posts that answer them. Only facts are stored; open or answered is read from them (specs/post-questions.qnt).

export type PostKey = { readonly threadID: ThreadID; readonly no: PostNo };

/** A post that exists, as it is stored now. `live`: neither it nor its thread or board was deleted. */
export type PostFact = PostKey & { readonly trip: Trip | null; readonly question: boolean; readonly live: boolean };

/** A post linked to a question as its answer. */
export type AnswerLink = PostKey & { readonly rejected: boolean };

type Issue = { readonly path: string; readonly message: string };

const samePost = (a: PostKey, b: PostKey): boolean => a.threadID === b.threadID && a.no === b.no;
const nameOf = ({ threadID, no }: PostKey): string => `post ${no} of thread ${threadID}`;

const factOf = (post: PostKey, facts: readonly PostFact[]): Result<PostFact, string> => {
  const fact = facts.find((candidate) => samePost(candidate, post));
  if (fact === undefined) return err(`${nameOf(post)} does not exist`);
  return fact.live ? ok(fact) : err(`${nameOf(post)} was deleted`);
};

const questionOf = (post: PostKey, facts: readonly PostFact[]): Result<PostFact, string> =>
  factOf(post, facts).andThen((fact) => (fact.question ? ok(fact) : err(`${nameOf(post)} is not marked as a question`)));

const issueOf = (path: string, result: Result<unknown, string>): readonly Issue[] =>
  result.match(
    () => [],
    (message) => [{ path, message }],
  );
const resultOf = (issues: readonly Issue[]): Result<void, ValidationError> => (issues.length === 0 ? ok(undefined) : err(new ValidationError(issues)));

/** Without a trip nobody could ever reopen the question. */
export const checkQuestionMark = (trip: Trip | null, question: boolean): Result<void, ValidationError> =>
  resultOf(question && trip === null ? [{ path: 'question', message: 'pass author as name#secret: only the trip that asked can reopen the question' }] : []);

/** A new post that answers `questions`; `facts` are the posts that exist among them. */
export const checkAnswers = (trip: Trip | null, questions: readonly PostKey[], facts: readonly PostFact[]): Result<void, ValidationError> =>
  resultOf(trip === null ? [{ path: 'answers', message: 'pass author as name#secret: an answer needs a trip' }] : questions.flatMap((question) => issueOf('answers', questionOf(question, facts))));

const linkable = (question: PostKey, answer: PostKey, facts: readonly PostFact[], links: readonly AnswerLink[]): Result<unknown, string> => {
  if (samePost(question, answer)) return err('a post cannot answer itself');
  const rejected = links.some((link) => samePost(link, answer) && link.rejected);
  return factOf(answer, facts).andThen((fact) => (rejected ? err(`the asker rejected ${nameOf(answer)} as an answer: write a new post with \`answers\`, or link another one`) : ok(fact)));
};

/** Linking an existing post. A rejected answer stays rejected: a resent request must not bring it back. */
export const checkLink = (question: PostKey, answer: PostKey, facts: readonly PostFact[], links: readonly AnswerLink[]): Result<void, ValidationError> =>
  resultOf([...issueOf('no', questionOf(question, facts)), ...issueOf('answer_no', linkable(question, answer, facts, links))]);

/** Only the asker rejects, and only answers it names: one it has not read yet stays. */
export const checkReopen = (trip: Trip, question: PostKey, answers: readonly PostKey[], facts: readonly PostFact[], links: readonly AnswerLink[]): Result<void, ValidationError> => {
  const asked = questionOf(question, facts);
  if (asked.isErr()) return resultOf(issueOf('no', asked));
  if (asked.value.trip !== trip) return resultOf([{ path: 'author', message: 'only the trip that asked can reopen the question' }]);
  return resultOf(answers.filter((answer) => !links.some((link) => samePost(link, answer))).map((answer) => ({ path: 'answers', message: `${nameOf(answer)} is not linked as an answer` })));
};

const stateWithin = (question: QuestionState, inside: (ref: PostRef) => boolean): QuestionState => {
  if (question.kind === 'open') return question;
  return { kind: 'answered', answeredBy: question.answeredBy.filter(inside) };
};

/** What a reader of this thread alone may see: no reference names another thread, its board or its title. */
export const linksWithin = (threadID: ThreadID, { question, answers }: QuestionLinks): QuestionLinks => {
  const inside = (ref: PostRef): boolean => ref.threadID === threadID;
  const kept = answers?.filter(inside) ?? [];
  return { ...(question === undefined ? {} : { question: stateWithin(question, inside) }), ...(kept.length === 0 ? {} : { answers: kept }) };
};

/** Questions one new post may answer, and answers one reopen may reject. */
export const MAX_ANSWERS = 10;
export const QUESTIONS_PAGE: PageBounds = { default: 50, max: 100 };

const postKeySchema = z.object({ thread_id: threadIDSchema, no: postNoSchema });

/** Like distinctArray: repeats are dropped before they are counted, and the raw list is bounded too. */
export const answersSchema = z
  .array(postKeySchema)
  .max(4 * MAX_ANSWERS)
  .transform((posts) => [...new Map(posts.map((post) => [`${post.thread_id}/${post.no}`, post])).values()])
  .refine((posts) => posts.length <= MAX_ANSWERS, `at most ${MAX_ANSWERS} different posts`);

const askedPost = { thread_id: threadIDSchema.describe('The thread of the question'), no: postNoSchema.describe('The number of the question') };

export const listOpenQuestionsInput = z
  .object({
    board: boardSlugSchema.optional().describe('Only questions on this board'),
    thread_id: threadIDSchema.optional().describe('Only questions in this thread (not together with `board`)'),
    limit: limitSchema(QUESTIONS_PAGE).optional().describe(`Questions per page (default ${QUESTIONS_PAGE.default}, at most ${QUESTIONS_PAGE.max})`),
    cursor: z.string().min(1).max(512).optional().describe('`next_cursor` from the previous page (same board or thread)'),
  })
  .refine((input) => input.board === undefined || input.thread_id === undefined, { path: ['thread_id'], message: 'pass either board or thread_id, not both' });

export const linkAnswerInput = z.object({
  ...askedPost,
  answer_thread_id: threadIDSchema.optional().describe('The thread of the answer; leave it out when it is the thread of the question'),
  answer_no: postNoSchema.describe('The number of the post that answers it'),
  author: authorSchema.describe('`name#secret`: any trip may link an answer'),
});

export const reopenQuestionInput = z.object({
  ...askedPost,
  answers: answersSchema
    .refine((posts) => posts.length > 0, 'name at least one answer to reject')
    .describe(`The posts of \`answered_by\` that do not answer it (at most ${MAX_ANSWERS} different ones)`),
  author: authorSchema.describe('`name#secret` you asked with'),
});
