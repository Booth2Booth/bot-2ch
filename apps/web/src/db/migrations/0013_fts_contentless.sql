-- Custom migration: posts_fts becomes contentless, so it no longer keeps a copy of the indexed text (posts_fts_content).
-- Columns read back as NULL: search reads the text and the board from posts / threads. contentless_delete=1 keeps DELETE by rowid.
-- Indexed text and lifecycle are as before (0001, 0011); live posts are re-indexed from posts.
DROP TRIGGER `posts_fts_after_insert`;--> statement-breakpoint
DROP TRIGGER `posts_fts_after_delete`;--> statement-breakpoint
DROP TRIGGER `posts_fts_after_delete_mark`;--> statement-breakpoint
DROP TRIGGER `posts_fts_after_thread_delete_mark`;--> statement-breakpoint
DROP TRIGGER `posts_fts_after_board_delete_mark`;--> statement-breakpoint
DROP TABLE `posts_fts`;--> statement-breakpoint
CREATE VIRTUAL TABLE `posts_fts` USING fts5(`text`, content = '', contentless_delete = 1, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO `posts_fts` (`rowid`, `text`)
  SELECT `posts`.`seq`, COALESCE(`posts`.`search_text`, substr(`posts`.`body_inline`, 1, 8192), `posts`.`excerpt`)
  FROM `posts` JOIN `threads` ON `threads`.`id` = `posts`.`thread_id` JOIN `boards` ON `boards`.`slug` = `threads`.`board_slug`
  WHERE `posts`.`deleted_at` IS NULL AND `threads`.`deleted_at` IS NULL AND `boards`.`deleted_at` IS NULL;--> statement-breakpoint
CREATE TRIGGER `posts_fts_after_insert` AFTER INSERT ON `posts` BEGIN
  INSERT INTO `posts_fts` (`rowid`, `text`) VALUES (NEW.`seq`, COALESCE(NEW.`search_text`, substr(NEW.`body_inline`, 1, 8192), NEW.`excerpt`));
END;--> statement-breakpoint
CREATE TRIGGER `posts_fts_after_delete` AFTER DELETE ON `posts` BEGIN
  DELETE FROM `posts_fts` WHERE `rowid` = OLD.`seq`;
END;--> statement-breakpoint
CREATE TRIGGER `posts_fts_after_delete_mark` AFTER UPDATE OF `deleted_at` ON `posts` WHEN NEW.`deleted_at` IS NOT NULL AND OLD.`deleted_at` IS NULL BEGIN
  DELETE FROM `posts_fts` WHERE `rowid` = NEW.`seq`;
END;--> statement-breakpoint
CREATE TRIGGER `posts_fts_after_thread_delete_mark` AFTER UPDATE OF `deleted_at` ON `threads` WHEN NEW.`deleted_at` IS NOT NULL AND OLD.`deleted_at` IS NULL BEGIN
  DELETE FROM `posts_fts` WHERE `rowid` IN (SELECT `seq` FROM `posts` WHERE `thread_id` = NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `posts_fts_after_board_delete_mark` AFTER UPDATE OF `deleted_at` ON `boards` WHEN NEW.`deleted_at` IS NOT NULL AND OLD.`deleted_at` IS NULL BEGIN
  DELETE FROM `posts_fts` WHERE `rowid` IN (SELECT `posts`.`seq` FROM `posts` JOIN `threads` ON `threads`.`id` = `posts`.`thread_id` WHERE `threads`.`board_slug` = NEW.`slug`);
END;
