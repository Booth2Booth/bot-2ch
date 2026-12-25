ALTER TABLE `attachment_uploads` ADD `masked` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `attachments` ADD `masked` integer DEFAULT false NOT NULL;