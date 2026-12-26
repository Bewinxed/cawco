CREATE TABLE `commit_makers` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`at` integer NOT NULL,
	`instance_id` text,
	`harness` text,
	`models` text NOT NULL,
	`paths` text NOT NULL,
	`found` text,
	`kept_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `commit_makers_at` ON `commit_makers` (`project_id`,`at`);--> statement-breakpoint
CREATE INDEX `commit_makers_session` ON `commit_makers` (`instance_id`,`at`);--> statement-breakpoint
CREATE INDEX `instances_session` ON `instances` (`session_id`) WHERE "instances"."session_id" is not null;