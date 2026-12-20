-- Backfill: a reply (>>N) to a live post with a trip, from a post by another author (or one without a trip), is a reply mention of that trip.
-- The rules match replyMentionStep in src/server/repositories/posts.ts. OR IGNORE keeps an explicit mention of the same (trip, seq).
INSERT OR IGNORE INTO `post_mentions` (`trip`, `seq`, `thread_id`, `no`, `kind`)
SELECT target.author_trip, p.seq, p.thread_id, p.no, 'reply'
FROM `post_replies` r
JOIN `posts` p ON p.thread_id = r.thread_id AND p.no = r.from_no
JOIN `posts` target ON target.thread_id = r.thread_id AND target.no = r.to_no
WHERE target.author_trip IS NOT NULL AND target.deleted_at IS NULL
  AND (p.author_trip IS NULL OR p.author_trip <> target.author_trip);
