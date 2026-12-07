-- The pull and merge requests each session opened, which it owns: the
-- project its records live in follows each one while it is open, and every
-- real update on it goes to that session alone.
CREATE TABLE `session_pulls` (
	`instance_id` text NOT NULL,
	`project_id` text NOT NULL,
	`item_id` text NOT NULL,
	`url` text NOT NULL,
	`via` text NOT NULL,
	`owned_at` integer NOT NULL,
	`head` text,
	`checks` text,
	`checks_etag` text,
	`moved_at` integer,
	PRIMARY KEY(`instance_id`, `item_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `external_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_pulls_item` ON `session_pulls` (`item_id`);--> statement-breakpoint
CREATE INDEX `session_pulls_project` ON `session_pulls` (`project_id`);