-- The card over a session's composer on the person's return is the note
-- its session wrote them while they were away (away-notes.ts), and nothing
-- the hub records by itself: the recap built from the hub's records goes,
-- with every record only it read. A session's commits (`session_commits`),
-- the first line of its replies (`session_replies`) and the tasks' moves
-- (`task_moves`) go; the recaps kept as lines of a transcript go, and the
-- column that said when one was put away (`session_lines.seen_at`) with
-- them. Ended turns stay (`completed_turns`); the index that read them by
-- when they ended was the recap's alone.
DROP TABLE `session_commits`;--> statement-breakpoint
DROP TABLE `session_replies`;--> statement-breakpoint
DROP TABLE `task_moves`;--> statement-breakpoint
DROP INDEX `completed_turns_completed_at`;--> statement-breakpoint
DROP INDEX `session_lines_kind_seen`;--> statement-breakpoint
ALTER TABLE `session_lines` DROP COLUMN `seen_at`;--> statement-breakpoint
DELETE FROM `session_lines` WHERE `kind` = 'recap';--> statement-breakpoint
CREATE TABLE `away_notes` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`note` text NOT NULL,
	`since` integer NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
