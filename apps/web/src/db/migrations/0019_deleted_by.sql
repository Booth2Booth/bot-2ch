ALTER TABLE `boards` ADD `deleted_by` text;--> statement-breakpoint
ALTER TABLE `posts` ADD `deleted_by` text;--> statement-breakpoint
ALTER TABLE `threads` ADD `deleted_by` text;