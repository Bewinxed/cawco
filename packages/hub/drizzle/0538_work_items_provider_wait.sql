-- A work item whose turn its provider failed on its own side is carried on
-- later (provider-retries.ts). When, until when and over what is the item's
-- own, so a hub that restarts in between carries it on on time.
ALTER TABLE `work_items` ADD `provider_again_at` integer;--> statement-breakpoint
ALTER TABLE `work_items` ADD `provider_deadline` integer;--> statement-breakpoint
ALTER TABLE `work_items` ADD `provider_said` text;