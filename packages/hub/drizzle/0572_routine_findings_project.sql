-- Each finding's task named by its project too (schema `routineFindings`):
-- what keeps it off a bound tracker, asked by project and task. A task filed
-- before this one is in its routine's project. The table is made again: a
-- column that must hold a project and goes with it is not one ALTER adds.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_routine_findings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trigger_id` text NOT NULL,
	`key` text NOT NULL,
	`run_id` text,
	`project_id` text NOT NULL,
	`task_id` text NOT NULL,
	`machine` text NOT NULL,
	`blob` text NOT NULL,
	`filed_at` integer,
	FOREIGN KEY (`trigger_id`) REFERENCES `task_triggers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `task_runs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_routine_findings`(`id`, `trigger_id`, `key`, `run_id`, `project_id`, `task_id`, `machine`, `blob`, `filed_at`)
SELECT f.`id`, f.`trigger_id`, f.`key`, f.`run_id`, t.`project_id`, f.`task_id`, f.`machine`, f.`blob`, f.`filed_at`
FROM `routine_findings` f JOIN `task_triggers` t ON t.`id` = f.`trigger_id`
ORDER BY f.`id`;--> statement-breakpoint
DROP TABLE `routine_findings`;--> statement-breakpoint
ALTER TABLE `__new_routine_findings` RENAME TO `routine_findings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `routine_findings_trigger` ON `routine_findings` (`trigger_id`);--> statement-breakpoint
CREATE INDEX `routine_findings_run` ON `routine_findings` (`run_id`);--> statement-breakpoint
CREATE INDEX `routine_findings_task` ON `routine_findings` (`project_id`,`task_id`);
