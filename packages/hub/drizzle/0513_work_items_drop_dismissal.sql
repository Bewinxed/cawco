-- Every ended work item leaves its parent's delegate tray after the tray's
-- hold, a failure as a finish does: no chip is dismissed, so the dismissal's
-- time, reason and replacement go.
ALTER TABLE `work_items` DROP COLUMN `dismissed_at`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `dismiss_reason`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `replaced_by`;