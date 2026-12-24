ALTER TABLE `posts` ADD `text_erased_at` integer;--> statement-breakpoint
CREATE INDEX `posts_text_erasure_idx` ON `posts` (`deleted_at`) WHERE "posts"."deleted_at" IS NOT NULL AND "posts"."text_erased_at" IS NULL;--> statement-breakpoint
ALTER TABLE `threads` ADD `text_erased_at` integer;--> statement-breakpoint
CREATE INDEX `threads_text_erasure_idx` ON `threads` (`deleted_at`) WHERE "threads"."deleted_at" IS NOT NULL AND "threads"."text_erased_at" IS NULL;--> statement-breakpoint
CREATE INDEX `thread_digests_text_erasure_idx` ON `thread_digests` (`deleted_at`) WHERE "thread_digests"."deleted_at" IS NOT NULL AND "thread_digests"."body" <> '';