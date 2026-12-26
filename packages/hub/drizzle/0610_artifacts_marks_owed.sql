DROP INDEX `artifacts_updated`;--> statement-breakpoint
ALTER TABLE `artifacts` ADD `owed_seq` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `artifacts` ADD `marks_owed` text;--> statement-breakpoint
ALTER TABLE `artifacts` ADD `marks_tried` text;--> statement-breakpoint
CREATE INDEX `artifacts_marks_to_deliver` ON `artifacts` (`created_at`) WHERE "artifacts"."held_for" is null and ("artifacts"."owed_seq" <> "artifacts"."seq" or ("artifacts"."marks_owed" is not null and "artifacts"."marks_owed" is not "artifacts"."marks_tried"));--> statement-breakpoint
-- Nothing a row says of the person moves here, so it is no write of the row
-- to Needs you (0451's trigger): else its next read loads every doc named.
DROP TRIGGER `artifacts_may_wait_moved`;
--> statement-breakpoint
-- What a start loaded until now, the artifacts changed within a day of the
-- last one changed, is left unjudged (owed_seq behind seq), so the first
-- start after this reads them once; every other is judged as owing nothing.
UPDATE `artifacts` SET `owed_seq` = `seq`
WHERE `updated_at` < (SELECT max(`updated_at`) FROM `artifacts`) - 86400000;
--> statement-breakpoint
CREATE TRIGGER artifacts_may_wait_moved AFTER UPDATE ON artifacts
WHEN OLD.may_wait = 0 AND NEW.may_wait = 0
BEGIN
  UPDATE artifacts SET may_wait = 1 WHERE id = NEW.id;
END;
