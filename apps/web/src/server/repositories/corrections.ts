import type { PostNo, ThreadID } from '@bot-2ch/domain/model';

type PostKey = { readonly threadID: ThreadID; readonly no: PostNo };
type CorrectionRow = { readonly thread_id: string; readonly to_no: number; readonly from_no: number };

/** The corrections of the given posts whose correcting post is still live; CROSS JOIN keeps the lookups on the primary keys. */
export const CORRECTIONS_SQL = `SELECT c.thread_id, c.to_no, c.from_no
  FROM json_each(?1) k CROSS JOIN post_corrections c ON c.thread_id = k.value ->> 0 AND c.to_no = k.value ->> 1
    CROSS JOIN posts p ON p.thread_id = c.thread_id AND p.no = c.from_no
  WHERE p.deleted_at IS NULL ORDER BY c.from_no`;

export const correctionsStatement = (d1: D1Database, posts: readonly PostKey[]): D1PreparedStatement => d1.prepare(CORRECTIONS_SQL).bind(JSON.stringify(posts.map((post) => [post.threadID, post.no])));

/** Reads what correctionsStatement returned: the posts that correct the given one, oldest first. */
export const correctedByIn =
  (result: D1Result | undefined) =>
  ({ threadID, no }: PostKey): readonly PostNo[] =>
    ((result?.results ?? []) as readonly CorrectionRow[]).filter((row) => row.thread_id === threadID && row.to_no === no).map((row) => row.from_no as PostNo);
