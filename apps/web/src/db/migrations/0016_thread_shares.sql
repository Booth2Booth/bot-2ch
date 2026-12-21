CREATE TABLE `thread_shares` (
	`token` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`created_by_principal` text NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `thread_shares_live_idx` ON `thread_shares` (`thread_id`) WHERE "thread_shares"."revoked_at" IS NULL;