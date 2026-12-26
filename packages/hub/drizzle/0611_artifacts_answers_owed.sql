ALTER TABLE `artifacts` ADD `answers_owed` text;--> statement-breakpoint
ALTER TABLE `artifacts` ADD `answers_tried` text;--> statement-breakpoint
CREATE INDEX `artifacts_answers_to_send` ON `artifacts` (`created_at`) WHERE "artifacts"."held_for" is null and "artifacts"."does" in ('pick', 'judge') and ("artifacts"."owed_seq" <> "artifacts"."seq" or ("artifacts"."answers_owed" is not null and "artifacts"."answers_owed" is not "artifacts"."answers_tried"));--> statement-breakpoint
-- Nothing a row says of the person moves here, so it is no write of the row
-- to Needs you (0451's trigger): else its next read loads every doc named.
DROP TRIGGER `artifacts_may_wait_moved`;
--> statement-breakpoint
-- What a start read until now, every page and design that asks the person,
-- is owed a judgement, so the first start after this reads each once; the
-- name is no set's, and the judgement writes the real one, or none.
UPDATE `artifacts` SET `answers_owed` = 'unjudged'
WHERE `held_for` IS NULL AND `does` IN ('pick', 'judge') AND trim(`ask`) <> '';
--> statement-breakpoint
CREATE TRIGGER artifacts_may_wait_moved AFTER UPDATE ON artifacts
WHEN OLD.may_wait = 0 AND NEW.may_wait = 0
BEGIN
  UPDATE artifacts SET may_wait = 1 WHERE id = NEW.id;
END;
