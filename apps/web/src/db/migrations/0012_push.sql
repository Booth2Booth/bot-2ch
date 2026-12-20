CREATE TABLE `push_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`principal` text NOT NULL,
	`idempotency_key` text,
	`thread_id` text NOT NULL,
	`no` integer,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`recipients` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_notifications_idempotency_idx` ON `push_notifications` (`principal`,`idempotency_key`);--> statement-breakpoint
CREATE INDEX `push_notifications_principal_created_idx` ON `push_notifications` (`principal`,`created_at`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`principal` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_success_at` integer,
	`failure_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_subscriptions_principal_idx` ON `push_subscriptions` (`principal`);