CREATE TABLE `project_folds_owed` (
	`from_id` text PRIMARY KEY NOT NULL,
	`from_name` text NOT NULL,
	`into_id` text NOT NULL,
	FOREIGN KEY (`into_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_folds_owed_into` ON `project_folds_owed` (`into_id`);--> statement-breakpoint
CREATE TABLE `project_merge_tasks` (
	`from_id` text NOT NULL,
	`into_id` text NOT NULL,
	`was` text NOT NULL,
	`now` text NOT NULL,
	`blob` text NOT NULL,
	PRIMARY KEY(`from_id`, `into_id`, `was`),
	FOREIGN KEY (`from_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`into_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_merge_tasks_into` ON `project_merge_tasks` (`into_id`);