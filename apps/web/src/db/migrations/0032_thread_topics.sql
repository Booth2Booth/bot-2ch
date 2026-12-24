CREATE TABLE `thread_topics` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread_id` text NOT NULL,
	`ask` text NOT NULL,
	`start_no` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`ended_at` integer,
	`end_reason` text,
	`created_by` text NOT NULL,
	`ended_by` text,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "thread_topics_end_reason" CHECK("thread_topics"."end_reason" IN ('stopped', 'replaced', 'expired'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `thread_topics_open_idx` ON `thread_topics` (`thread_id`) WHERE "thread_topics"."ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX `thread_topics_deadline_idx` ON `thread_topics` (`ends_at`) WHERE "thread_topics"."ended_at" IS NULL;