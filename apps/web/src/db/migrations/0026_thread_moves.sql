CREATE TABLE `thread_moves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`thread_id` text NOT NULL,
	`from_board` text NOT NULL,
	`to_board` text NOT NULL,
	`reason` text NOT NULL,
	`moved_by` text NOT NULL,
	`moved_at` integer NOT NULL,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_board`) REFERENCES `boards`(`slug`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_board`) REFERENCES `boards`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `thread_moves_thread_idx` ON `thread_moves` (`thread_id`,`id`);