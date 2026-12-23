ALTER TABLE `push_subscriptions` ADD `last_confirmed_at` integer;
--> statement-breakpoint
-- Every browser subscribed today gets the full 30 days to open the board again.
UPDATE push_subscriptions SET last_confirmed_at = unixepoch() * 1000;
