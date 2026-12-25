-- Fleet watch's tasks are findings too (schema `routineFindings`): rows of no
-- routine and no machine, so the table is made again with both free to be null.
-- Each task it filed before this has its row from its cause, in the project
-- whose task of that number holds the cause's fingerprint: the cause's own, or
-- the Fleet project for a bug of CawCo's.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_routine_findings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trigger_id` text,
	`key` text NOT NULL,
	`run_id` text,
	`project_id` text NOT NULL,
	`task_id` text NOT NULL,
	`machine` text,
	`blob` text NOT NULL,
	`filed_at` integer,
	FOREIGN KEY (`trigger_id`) REFERENCES `task_triggers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `task_runs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_routine_findings`("id", "trigger_id", "key", "run_id", "project_id", "task_id", "machine", "blob", "filed_at") SELECT "id", "trigger_id", "key", "run_id", "project_id", "task_id", "machine", "blob", "filed_at" FROM `routine_findings`;--> statement-breakpoint
INSERT INTO `__new_routine_findings`(`key`, `project_id`, `task_id`, `blob`, `filed_at`)
SELECT c.`fingerprint`, t.`project_id`, t.`id`, '', coalesce(c.`decided_at`, c.`last_at`)
FROM `fleet_watch_causes` c
JOIN `project_tasks` t ON t.`id` = c.`task_id` AND t.`project_id` IN (c.`project_id`, '00000000-0000-4000-8000-00000000f1ee')
JOIN `project_task_fields` f ON f.`project_id` = t.`project_id` AND f.`path` = t.`path` AND f.`key` = 'fingerprint' AND f.`value` = c.`fingerprint`;--> statement-breakpoint
DROP TABLE `routine_findings`;--> statement-breakpoint
ALTER TABLE `__new_routine_findings` RENAME TO `routine_findings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `routine_findings_trigger` ON `routine_findings` (`trigger_id`);--> statement-breakpoint
CREATE INDEX `routine_findings_run` ON `routine_findings` (`run_id`);--> statement-breakpoint
CREATE INDEX `routine_findings_task` ON `routine_findings` (`project_id`,`task_id`);