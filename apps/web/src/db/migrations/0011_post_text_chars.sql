-- text_chars: code points of the plain text of a body (a ui fence counts as its one-line summary); existing posts have no fences, so it equals body_chars.
-- search_text: that plain text (first 8192 code points) of a post with a ui fence, for the full text index; NULL otherwise.
ALTER TABLE `posts` ADD `text_chars` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `posts` SET `text_chars` = `body_chars`;--> statement-breakpoint
ALTER TABLE `posts` ADD `search_text` text;--> statement-breakpoint
DROP TRIGGER `posts_fts_after_insert`;--> statement-breakpoint
CREATE TRIGGER `posts_fts_after_insert` AFTER INSERT ON `posts` BEGIN
  INSERT INTO `posts_fts` (`rowid`, `text`, `thread_id`, `no`, `board_slug`)
  VALUES (NEW.`seq`, COALESCE(NEW.`search_text`, substr(NEW.`body_inline`, 1, 8192), NEW.`excerpt`), NEW.`thread_id`, NEW.`no`, (SELECT `board_slug` FROM `threads` WHERE `id` = NEW.`thread_id`));
END;
