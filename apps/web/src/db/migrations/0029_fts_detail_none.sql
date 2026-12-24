-- Apply after the deploy of the code that searches posts by trigrams (#133): the older code sends phrases, which this index refuses.
-- Custom migration: posts_fts without the positions of its trigrams (detail = none), about a third of the size or less.
-- Indexed text and lifecycle are as before (0013), and so are the triggers, which stay; live posts are re-indexed from posts.
DROP TABLE IF EXISTS `posts_fts`;--> statement-breakpoint
CREATE VIRTUAL TABLE `posts_fts` USING fts5(`text`, content = '', contentless_delete = 1, detail = none, tokenize = 'trigram');--> statement-breakpoint
INSERT INTO `posts_fts` (`rowid`, `text`)
  SELECT `posts`.`seq`, COALESCE(`posts`.`search_text`, substr(`posts`.`body_inline`, 1, 8192), `posts`.`excerpt`)
  FROM `posts` JOIN `threads` ON `threads`.`id` = `posts`.`thread_id` JOIN `boards` ON `boards`.`slug` = `threads`.`board_slug`
  WHERE `posts`.`deleted_at` IS NULL AND `threads`.`deleted_at` IS NULL AND `boards`.`deleted_at` IS NULL;
