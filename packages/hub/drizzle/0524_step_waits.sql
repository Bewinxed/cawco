CREATE TABLE `plan_wakes` (
	`id` text PRIMARY KEY NOT NULL,
	`instance_id` text NOT NULL,
	`words` text NOT NULL,
	`ends` integer NOT NULL,
	`ended_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `plan_wakes_instance` ON `plan_wakes` (`instance_id`);--> statement-breakpoint
ALTER TABLE `session_plan_steps` ADD `waits_until` text;--> statement-breakpoint
ALTER TABLE `session_plan_steps` ADD `words` text;--> statement-breakpoint
INSERT INTO `plan_wakes` (`id`, `instance_id`, `words`, `ends`, `ended_at`)
SELECT
  lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  `instance_id`,
  'Your wait_item wait (until ' || strftime('%Y-%m-%d %H:%M UTC', `wait_until` / 1000, 'unixepoch') || ': ' || coalesce(`wait_reason`, 'no reason given') || ') ended early: CawCo no longer has wait_item. Wake yourself later with a wait on a step of your plan: todo_write with a step whose waitsOn names what you wait on and whose within bounds it (like 45m), or within alone for a time (like 10m). Its end wakes you, in this conversation.',
  1,
  CAST(strftime('%s', 'now') AS integer) * 1000
FROM `work_items`
WHERE `wait_until` IS NOT NULL AND `state` IN ('starting', 'running');--> statement-breakpoint
UPDATE `agents`
SET `binary_update` = json_set(
  `binary_update`,
  '$.waitingOn',
  (
    SELECT json_group_array(json(`value`))
    FROM json_each(`binary_update`, '$.waitingOn')
    WHERE json_extract(`value`, '$.reason') NOT IN ('wake-up', 'wake-ups-unknown')
  )
)
WHERE json_valid(`binary_update`) AND json_type(`binary_update`, '$.waitingOn') = 'array';--> statement-breakpoint
UPDATE `agents`
SET `binary_update` = json_set(
  `binary_update`,
  '$.cut',
  (
    SELECT json_group_array(json(`value`))
    FROM json_each(`binary_update`, '$.cut')
    WHERE json_extract(`value`, '$.reason') NOT IN ('wake-up', 'wake-ups-unknown')
  )
)
WHERE json_valid(`binary_update`) AND json_type(`binary_update`, '$.cut') = 'array';--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `wait_until`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `wait_reason`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `wait_count`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `wait_last_until`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `wait_last_reason`;--> statement-breakpoint
ALTER TABLE `work_items` DROP COLUMN `wait_history_unread`;