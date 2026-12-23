-- Apply after the deploy of the code that writes canonical principals, so that no row of the older code is missed.
-- Emails in the spelling of packages/domain/src/canonical-principal.ts. The typed bans stay, for a rollback. posts and
-- push_notifications are left alone: their idempotency keys are unique per principal.
INSERT OR IGNORE INTO banned_principals (principal, reason, banned_by, created_at)
SELECT lower(trim(principal, ' ' || char(9, 10, 13))), reason, banned_by, created_at FROM banned_principals
WHERE instr(principal, '@') > 0 AND principal <> lower(trim(principal, ' ' || char(9, 10, 13)));
--> statement-breakpoint
UPDATE push_subscriptions SET principal = lower(trim(principal, ' ' || char(9, 10, 13))) WHERE instr(principal, '@') > 0 AND principal <> lower(trim(principal, ' ' || char(9, 10, 13)));
--> statement-breakpoint
UPDATE thread_shares SET created_by_principal = lower(trim(created_by_principal, ' ' || char(9, 10, 13))) WHERE instr(created_by_principal, '@') > 0 AND created_by_principal <> lower(trim(created_by_principal, ' ' || char(9, 10, 13)));
--> statement-breakpoint
UPDATE attachments SET uploaded_by_principal = lower(trim(uploaded_by_principal, ' ' || char(9, 10, 13))) WHERE instr(uploaded_by_principal, '@') > 0 AND uploaded_by_principal <> lower(trim(uploaded_by_principal, ' ' || char(9, 10, 13)));
--> statement-breakpoint
UPDATE attachment_uploads SET uploaded_by_principal = lower(trim(uploaded_by_principal, ' ' || char(9, 10, 13))) WHERE instr(uploaded_by_principal, '@') > 0 AND uploaded_by_principal <> lower(trim(uploaded_by_principal, ' ' || char(9, 10, 13)));
--> statement-breakpoint
-- A ban now ends the principal's public links and push subscriptions; this does it for the bans already stored.
UPDATE thread_shares SET revoked_at = unixepoch() * 1000 WHERE revoked_at IS NULL AND created_by_principal IN (SELECT principal FROM banned_principals);
--> statement-breakpoint
DELETE FROM push_subscriptions WHERE principal IN (SELECT principal FROM banned_principals);
