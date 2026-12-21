ALTER TABLE `attachments` ADD `retain_until` integer;--> statement-breakpoint
ALTER TABLE `attachments` ADD `retired_at` integer;--> statement-breakpoint
CREATE INDEX `attachments_principal_idx` ON `attachments` (`uploaded_by_principal`,`object_deleted_at`,`bytes`);--> statement-breakpoint
CREATE INDEX `attachments_retain_idx` ON `attachments` (`retain_until`) WHERE "attachments"."retain_until" IS NOT NULL AND "attachments"."retired_at" IS NULL;--> statement-breakpoint
CREATE INDEX `attachment_uploads_principal_idx` ON `attachment_uploads` (`uploaded_by_principal`,`verified_at`,`cleaned_at`,`bytes`);