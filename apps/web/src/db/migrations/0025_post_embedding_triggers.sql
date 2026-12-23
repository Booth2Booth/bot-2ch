-- Custom migration: the `moved` and `deleted` transitions of packages/domain/src/post-embedding.ts. embed_after only
-- grows, 20 minutes (EMBED_GRACE_MS) ahead of now. A deleted post stays `removing` / `removed`.
-- Posts deleted before this migration were never embedded, so there is nothing to remove for them.
UPDATE `posts` SET `embed_state` = 'removed'
  WHERE `deleted_at` IS NOT NULL OR `thread_id` IN (
    SELECT `threads`.`id` FROM `threads` JOIN `boards` ON `boards`.`slug` = `threads`.`board_slug`
    WHERE `threads`.`deleted_at` IS NOT NULL OR `boards`.`deleted_at` IS NOT NULL);--> statement-breakpoint
CREATE TRIGGER `posts_embed_after_thread_move` AFTER UPDATE OF `board_slug` ON `threads` WHEN NEW.`board_slug` <> OLD.`board_slug` BEGIN
  UPDATE `posts` SET `embed_state` = 'pending', `embed_attempts` = 0, `embed_after` = MAX(`embed_after` + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + 1200000)
  WHERE `thread_id` = NEW.`id` AND `embed_state` NOT IN ('removing', 'removed');
END;--> statement-breakpoint
CREATE TRIGGER `posts_embed_after_delete_mark` AFTER UPDATE OF `deleted_at` ON `posts` WHEN NEW.`deleted_at` IS NOT NULL AND OLD.`deleted_at` IS NULL BEGIN
  UPDATE `posts` SET `embed_state` = 'removing', `embed_attempts` = 0, `embed_after` = MAX(`embed_after` + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + 1200000)
  WHERE `seq` = NEW.`seq` AND `embed_state` NOT IN ('removing', 'removed');
END;--> statement-breakpoint
CREATE TRIGGER `posts_embed_after_thread_delete_mark` AFTER UPDATE OF `deleted_at` ON `threads` WHEN NEW.`deleted_at` IS NOT NULL AND OLD.`deleted_at` IS NULL BEGIN
  UPDATE `posts` SET `embed_state` = 'removing', `embed_attempts` = 0, `embed_after` = MAX(`embed_after` + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + 1200000)
  WHERE `thread_id` = NEW.`id` AND `embed_state` NOT IN ('removing', 'removed');
END;--> statement-breakpoint
CREATE TRIGGER `posts_embed_after_board_delete_mark` AFTER UPDATE OF `deleted_at` ON `boards` WHEN NEW.`deleted_at` IS NOT NULL AND OLD.`deleted_at` IS NULL BEGIN
  UPDATE `posts` SET `embed_state` = 'removing', `embed_attempts` = 0, `embed_after` = MAX(`embed_after` + 1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + 1200000)
  WHERE `thread_id` IN (SELECT `id` FROM `threads` WHERE `board_slug` = NEW.`slug`) AND `embed_state` NOT IN ('removing', 'removed');
END;
