ALTER TABLE `held_triggers` ADD `own` text;--> statement-breakpoint
-- What was held before a held send went to the session that asked says how
-- that session hears it (db/stored-types.ts `OwnSaid`): the person's marks as
-- marks, their answers read from the page's first.
UPDATE `held_triggers` SET `own` = '{"kind":"marks"}'
WHERE `thing_kind` = 'artifact' AND `kind` = 'person-request' AND `what` LIKE 'The person marked the %';--> statement-breakpoint
UPDATE `held_triggers` SET `own` = json_object(
  'kind', 'answers',
  'since', 0,
  'to', (SELECT `instance_id` FROM `artifacts` WHERE `artifacts`.`id` = `held_triggers`.`thing_id`)
)
WHERE `thing_kind` = 'artifact' AND `kind` = 'person-request'
  AND (`what` = 'Every question on a decision page is answered, and the session that wrote it takes no input.' OR `what` LIKE 'The person sent the decision page %')
  AND EXISTS (SELECT 1 FROM `artifacts` WHERE `artifacts`.`id` = `held_triggers`.`thing_id` AND `artifacts`.`instance_id` IS NOT NULL);
