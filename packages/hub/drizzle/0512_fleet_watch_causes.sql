-- Fleet watch's causes and hits (hub fleet-watch.ts): every episode with one
-- fingerprint in one project, with the overseer's verdict on it, and one row
-- per episode that has a fingerprint, each rung's time written once. A cause
-- goes with its project, a hit with its project or its session.
CREATE TABLE `fleet_watch_causes` (
	`project_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`signal` text NOT NULL,
	`tool` text NOT NULL,
	`identity` text NOT NULL,
	`verdict` text,
	`finding` text,
	`decided_at` integer,
	`task_id` text,
	`issue_url` text,
	`first_at` integer NOT NULL,
	`last_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `fingerprint`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `fleet_watch_hits` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`instance_id` text NOT NULL,
	`harness` text NOT NULL,
	`opened_at` integer NOT NULL,
	`line` text NOT NULL,
	`told_self_at` integer,
	`told_steward_at` integer,
	`told_person_at` integer,
	`closed_at` integer,
	`closed_by` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `fleet_watch_hits_cause` ON `fleet_watch_hits` (`project_id`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `fleet_watch_hits_open` ON `fleet_watch_hits` (`instance_id`,`closed_at`);