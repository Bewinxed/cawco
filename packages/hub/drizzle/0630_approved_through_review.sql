ALTER TABLE `design_proposals` ADD `approved_at` integer;--> statement-breakpoint
ALTER TABLE `design_proposals` ADD `pull_url` text;--> statement-breakpoint
UPDATE `design_proposals` SET `approved_at` = `created_at` WHERE `approved_in` IS NOT NULL;