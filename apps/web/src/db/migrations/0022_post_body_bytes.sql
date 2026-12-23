ALTER TABLE `posts` ADD `body_r2_bytes` integer;--> statement-breakpoint
CREATE INDEX `posts_body_bytes_idx` ON `posts` (`principal`,`body_r2_bytes`) WHERE "posts"."body_r2_bytes" IS NOT NULL;