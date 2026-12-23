-- A session on its machine's own sign-in is held at that sign-in's limit too,
-- so a hold names no account for one; and each stop keeps when its limit
-- resets, as the refusal named it, which no account's windows say for it.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_limit_holds` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`account_id` text,
	`until` integer,
	`stale_at` integer,
	`later_to` text,
	`later_why` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_limit_holds`("instance_id", "account_id", "until", "stale_at", "later_to", "later_why", "created_at") SELECT "instance_id", "account_id", "until", "stale_at", "later_to", "later_why", "created_at" FROM `limit_holds`;--> statement-breakpoint
DROP TABLE `limit_holds`;--> statement-breakpoint
ALTER TABLE `__new_limit_holds` RENAME TO `limit_holds`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `limit_stops` ADD `resets_at` integer;