CREATE TABLE `thread_notes` (
	`trip` text NOT NULL,
	`thread_id` text NOT NULL,
	`reason` text NOT NULL,
	`revisit` text NOT NULL,
	`seen_no` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`trip`, `thread_id`),
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action
);
