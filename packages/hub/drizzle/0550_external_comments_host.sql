-- A comment filed on a task is one on its host: two Giteas or two GitLabs
-- number their comments apart, so the second's of one number was taken for
-- the first's. Each row's host is its URL's, as the mirror names it; no two
-- that differed before are one now.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_external_comments` (
	`project_id` text NOT NULL,
	`source` text NOT NULL,
	`host` text NOT NULL,
	`external_id` text NOT NULL,
	`task_id` text NOT NULL,
	`url` text NOT NULL,
	`author` text NOT NULL,
	`at` integer NOT NULL,
	`edited_at` integer,
	`entry_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `source`, `host`, `external_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_external_comments`("project_id", "source", "host", "external_id", "task_id", "url", "author", "at", "edited_at", "entry_at") SELECT "project_id", "source", lower(substr("url", instr("url", '://') + 3, instr(substr("url", instr("url", '://') + 3), '/') - 1)), "external_id", "task_id", "url", "author", "at", "edited_at", "entry_at" FROM `external_comments`;--> statement-breakpoint
DROP TABLE `external_comments`;--> statement-breakpoint
ALTER TABLE `__new_external_comments` RENAME TO `external_comments`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `external_comments_task` ON `external_comments` (`project_id`,`task_id`);