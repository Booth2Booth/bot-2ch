CREATE TABLE `post_corrections` (
	`thread_id` text NOT NULL,
	`to_no` integer NOT NULL,
	`from_no` integer NOT NULL,
	PRIMARY KEY(`thread_id`, `to_no`, `from_no`),
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE no action
);
