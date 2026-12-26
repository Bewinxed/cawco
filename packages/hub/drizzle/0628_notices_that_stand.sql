-- A session may have more than one notice in Needs you: one for each cause
-- (core `NoticeCause`), which alone ends it. So a notice is kept by its own
-- id, no longer by its session's, with its cause; and one the person
-- dismissed is kept, unshown, until that cause is over.
-- Written by hand from the generator's: it copies `cause` and `dismissed_at`
-- from the old table, which has neither, and SQLite may read such a name in
-- its quotes as text, so every notice would come over dismissed. Generated
-- anew, the INSERT is this one again: a notice's cause is what it had to be
-- by its row and its workspace's, and none is dismissed. Its folders come
-- first: whatever else was told of its session went on in the one that says
-- where files are, and took its workspace's place on the row.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_fleet_watch_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`instance_id` text NOT NULL,
	`machine_id` text NOT NULL,
	`project_id` text,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`at` integer NOT NULL,
	`cause` text NOT NULL,
	`workspace_id` text,
	`dismissed_at` integer,
	`folders` text,
	`store` text,
	`origin` text
);
--> statement-breakpoint
INSERT INTO `__new_fleet_watch_notices`("id", "instance_id", "machine_id", "project_id", "title", "body", "at", "cause", "workspace_id", "folders", "store", "origin")
SELECT n.`id`, n.`instance_id`, n.`machine_id`, n.`project_id`, n.`title`, n.`body`, n.`at`,
	CASE
		WHEN n.`folders` IS NOT NULL THEN 'files'
		WHEN n.`origin` IS NOT NULL THEN 'origin'
		WHEN n.`store` IS NOT NULL THEN 'store'
		WHEN n.`workspace_id` IS NULL THEN 'conversation'
		WHEN EXISTS (SELECT 1 FROM `workspaces` w WHERE w.`id` = n.`workspace_id` AND w.`settle_told_at` IS NOT NULL) THEN 'stuck'
		ELSE 'landing-cut'
	END,
	n.`workspace_id`, n.`folders`, n.`store`, n.`origin`
FROM `fleet_watch_notices` n;--> statement-breakpoint
DROP TABLE `fleet_watch_notices`;--> statement-breakpoint
ALTER TABLE `__new_fleet_watch_notices` RENAME TO `fleet_watch_notices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;