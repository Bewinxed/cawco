ALTER TABLE `projects` ADD `suggested_machine_id` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `suggested_path` text;--> statement-breakpoint
ALTER TABLE `queued_task_starts` ADD `place_need` text;--> statement-breakpoint
ALTER TABLE `queued_task_starts` ADD `place_runs_on` text;--> statement-breakpoint
ALTER TABLE `task_runs` ADD `place_held` text;--> statement-breakpoint
ALTER TABLE `task_runs` ADD `place_need` text;--> statement-breakpoint
ALTER TABLE `task_runs` ADD `place_runs_on` text;--> statement-breakpoint
ALTER TABLE `work_items` ADD `place_reason` text;--> statement-breakpoint
ALTER TABLE `work_items` ADD `place_need` text;