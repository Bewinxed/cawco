-- The recap of the person's return stands over its session's composer until
-- they put it away (return-recap.ts): `session_lines.seen_at` says when. The
-- recaps drawn before this one were lines of the transcript alone, so each
-- is put away as of when it was drawn: none comes up as a card now. The
-- recap also tells what a session did itself: its ended turns, read by when
-- they ended, the first line of each reply it wrote (`session_replies`), and
-- the commits its shell made, by their subjects, where a push sent them and
-- what each changed (`session_commits`).
CREATE TABLE `session_commits` (
	`instance_id` text NOT NULL,
	`commit` text NOT NULL,
	`subject` text,
	`pushed_to` text,
	`files` integer,
	`added` integer,
	`removed` integer,
	`at` integer NOT NULL,
	PRIMARY KEY(`instance_id`, `commit`)
);
--> statement-breakpoint
CREATE INDEX `session_commits_at` ON `session_commits` (`at`);--> statement-breakpoint
CREATE TABLE `session_replies` (
	`instance_id` text NOT NULL,
	`record` text NOT NULL,
	`line` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`instance_id`, `record`)
);
--> statement-breakpoint
CREATE INDEX `session_replies_at` ON `session_replies` (`at`);--> statement-breakpoint
ALTER TABLE `session_lines` ADD `seen_at` integer;--> statement-breakpoint
CREATE INDEX `session_lines_kind_seen` ON `session_lines` (`kind`,`seen_at`);--> statement-breakpoint
CREATE INDEX `completed_turns_completed_at` ON `completed_turns` (`completed_at`);--> statement-breakpoint
UPDATE `session_lines` SET `seen_at` = `at` WHERE `kind` = 'recap';
