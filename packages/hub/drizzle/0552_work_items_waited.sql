-- The minutes of an item's budget are those its session had to work in: how
-- long it only waited on an answer, and since when it waits now, are kept.
ALTER TABLE `work_items` ADD `waited_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `work_items` ADD `waiting_since` integer;