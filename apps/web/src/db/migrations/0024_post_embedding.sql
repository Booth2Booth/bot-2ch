ALTER TABLE `posts` ADD `embed_state` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `embed_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `posts` ADD `embed_after` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `posts_embed_pending_idx` ON `posts` (`embed_attempts`,"seq" DESC) WHERE "posts"."embed_state" = 'pending';--> statement-breakpoint
CREATE INDEX `posts_embed_removing_idx` ON `posts` (`seq`) WHERE "posts"."embed_state" = 'removing';