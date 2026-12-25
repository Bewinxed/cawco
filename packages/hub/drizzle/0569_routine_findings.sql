CREATE TABLE `routine_findings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trigger_id` text NOT NULL,
	`key` text NOT NULL,
	`run_id` text,
	`task_id` text NOT NULL,
	`machine` text NOT NULL,
	`blob` text NOT NULL,
	`filed_at` integer,
	FOREIGN KEY (`trigger_id`) REFERENCES `task_triggers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `task_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `routine_findings_trigger` ON `routine_findings` (`trigger_id`);--> statement-breakpoint
CREATE INDEX `routine_findings_run` ON `routine_findings` (`run_id`);