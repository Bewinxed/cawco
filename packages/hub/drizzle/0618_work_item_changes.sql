CREATE TABLE `work_item_changes_owed` (
	`item_id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `work_item_commits` (
	`item_id` text NOT NULL,
	`sha` text NOT NULL,
	`subject` text NOT NULL,
	PRIMARY KEY(`item_id`, `sha`),
	FOREIGN KEY (`item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `work_item_files` (
	`item_id` text NOT NULL,
	`path` text NOT NULL,
	PRIMARY KEY(`item_id`, `path`),
	FOREIGN KEY (`item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Every report already here, the oldest marked first: the hub takes the last
-- marked first, once it listens.
INSERT INTO `work_item_changes_owed` (`item_id`)
SELECT t.`work_item_id` FROM `work_item_texts` t JOIN `work_items` w ON w.`id` = t.`work_item_id`
WHERE t.`result` IS NOT NULL ORDER BY w.`ended_at`, w.`created_at`;
--> statement-breakpoint
-- A report written is owed its changes, whoever writes it. NOT EXISTS, since
-- a trigger's own OR IGNORE yields to the statement that fired it.
CREATE TRIGGER work_item_changes_owed_inserted AFTER INSERT ON work_item_texts
WHEN NEW.result IS NOT NULL
BEGIN
  INSERT INTO work_item_changes_owed (item_id) SELECT NEW.work_item_id
  WHERE NOT EXISTS (SELECT 1 FROM work_item_changes_owed WHERE item_id = NEW.work_item_id);
END;
--> statement-breakpoint
CREATE TRIGGER work_item_changes_owed_updated AFTER UPDATE OF result ON work_item_texts
WHEN NEW.result IS NOT OLD.result
BEGIN
  INSERT INTO work_item_changes_owed (item_id) SELECT NEW.work_item_id
  WHERE NOT EXISTS (SELECT 1 FROM work_item_changes_owed WHERE item_id = NEW.work_item_id);
END;
