CREATE TABLE `work_item_landings` (
	`item_id` text NOT NULL,
	`seq` integer NOT NULL,
	`sha` text NOT NULL,
	`onto` text,
	`at` integer,
	PRIMARY KEY(`item_id`, `seq`),
	FOREIGN KEY (`item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
-- Each item that landed before its landings had rows kept its newest alone:
-- that one is its first here.
INSERT INTO `work_item_landings` (`item_id`, `seq`, `sha`, `onto`, `at`)
SELECT `id`, 1, `landed_sha`, `landed_onto`, coalesce(`landed_at`, `ended_at`)
FROM `work_items` WHERE `landed_sha` IS NOT NULL;
