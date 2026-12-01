-- A write the hub made where sessions work is owed to each session working
-- there (hub server.ts `workersAt`): a clone workspace's, or a folder's a
-- session works in outside any workspace, which has no workspace row. A row
-- owed to a workspace before this is owed to the session of its newest item.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_untold_writes` (
	`id` text PRIMARY KEY NOT NULL,
	`instance_id` text NOT NULL,
	`file` text NOT NULL,
	`by` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_untold_writes`("id", "instance_id", "file", "by", "at") SELECT `untold_writes`.`id`, (SELECT `work_items`.`instance_id` FROM `work_items` WHERE `work_items`.`workspace_id` = `untold_writes`.`workspace_id` ORDER BY `work_items`.`created_at` DESC LIMIT 1), `untold_writes`.`file`, `untold_writes`.`by`, `untold_writes`.`at` FROM `untold_writes` WHERE EXISTS (SELECT 1 FROM `work_items` WHERE `work_items`.`workspace_id` = `untold_writes`.`workspace_id`);--> statement-breakpoint
DROP TABLE `untold_writes`;--> statement-breakpoint
ALTER TABLE `__new_untold_writes` RENAME TO `untold_writes`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `untold_writes_session` ON `untold_writes` (`instance_id`);