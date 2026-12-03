-- A run the hub started about a session nests under it by its parent id
-- alone (core triggers.ts `standsUnderOf`): a fresh session a trigger on a
-- session woke names it as its thing (`thing:session:<id>`), as it always
-- has, and a design check's verifier names its builder's session after its
-- builder's item (`verifier:<item>:<session>`). Fleet watch's triage runs,
-- which had no parent and kept the session in `about_instance_id` (0507,
-- and 0508's backfill by title), take that session as their thing parent;
-- each verifier, and its work item, names the builder's session it kept
-- there. The column goes.
UPDATE `instances` SET `parent_instance_id` = 'thing:session:' || `about_instance_id`
WHERE `about_instance_id` IS NOT NULL AND `parent_instance_id` IS NULL;--> statement-breakpoint
UPDATE `work_items` SET `parent_instance_id` = `parent_instance_id` || ':' || (
  SELECT `i`.`about_instance_id` FROM `instances` `i` WHERE `i`.`id` = `work_items`.`instance_id`
)
WHERE `parent_instance_id` LIKE 'verifier:%'
  AND `parent_instance_id` NOT LIKE 'verifier:%:%'
  AND (SELECT `i`.`about_instance_id` FROM `instances` `i` WHERE `i`.`id` = `work_items`.`instance_id`) IS NOT NULL;--> statement-breakpoint
UPDATE `instances` SET `parent_instance_id` = `parent_instance_id` || ':' || `about_instance_id`
WHERE `parent_instance_id` LIKE 'verifier:%'
  AND `parent_instance_id` NOT LIKE 'verifier:%:%'
  AND `about_instance_id` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `instances` DROP COLUMN `about_instance_id`;
