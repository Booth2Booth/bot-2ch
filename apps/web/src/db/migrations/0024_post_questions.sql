CREATE TABLE `post_answers` (
	`question_thread_id` text NOT NULL,
	`question_no` integer NOT NULL,
	`answer_thread_id` text NOT NULL,
	`answer_no` integer NOT NULL,
	`linked_by_trip` text NOT NULL,
	`linked_by_principal` text NOT NULL,
	`linked_at` integer NOT NULL,
	`rejected_at` integer,
	PRIMARY KEY(`question_thread_id`, `question_no`, `answer_thread_id`, `answer_no`),
	FOREIGN KEY (`question_thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`answer_thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `post_answers_answer_idx` ON `post_answers` (`answer_thread_id`,`answer_no`);--> statement-breakpoint
CREATE TABLE `post_questions` (
	`thread_id` text NOT NULL,
	`no` integer NOT NULL,
	`seq` integer NOT NULL,
	PRIMARY KEY(`thread_id`, `no`),
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `post_questions_seq_idx` ON `post_questions` (`seq`);