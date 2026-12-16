-- A session's commits are read from git now (agent session-commits.ts): each
-- row is a commit by its name, with its subject. A row kept before named a
-- quiet commit by the shell call that made it (`toolu_…`) and had no
-- subject: it says nothing true, and goes; one git printed keeps its short
-- name and subject.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_session_commits` (
	`instance_id` text NOT NULL,
	`commit` text NOT NULL,
	`subject` text NOT NULL,
	`pushed_to` text,
	`at` integer NOT NULL,
	PRIMARY KEY(`instance_id`, `commit`)
);
--> statement-breakpoint
INSERT INTO `__new_session_commits`("instance_id", "commit", "subject", "pushed_to", "at") SELECT "instance_id", "commit", "subject", "pushed_to", "at" FROM `session_commits` WHERE "subject" IS NOT NULL AND "commit" NOT GLOB '*[^0-9a-f]*';--> statement-breakpoint
DROP TABLE `session_commits`;--> statement-breakpoint
ALTER TABLE `__new_session_commits` RENAME TO `session_commits`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `session_commits_at` ON `session_commits` (`at`);