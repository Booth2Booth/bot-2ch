CREATE TABLE `thread_digests` (
	`thread_id` text NOT NULL,
	`version` integer NOT NULL,
	`replaces` integer NOT NULL,
	`body` text NOT NULL,
	`covers_to_no` integer NOT NULL,
	`source_nos` text NOT NULL,
	`author_name` text NOT NULL,
	`author_trip` text NOT NULL,
	`principal` text NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	`deleted_reason` text,
	`deleted_by` text,
	PRIMARY KEY(`thread_id`, `version`),
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `posts_deleted_idx` ON `posts` (`thread_id`,`no`,`deleted_at`) WHERE "posts"."deleted_at" IS NOT NULL;