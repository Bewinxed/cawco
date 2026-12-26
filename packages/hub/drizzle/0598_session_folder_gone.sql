ALTER TABLE `instances` ADD `launched` integer;--> statement-breakpoint
ALTER TABLE `instances` ADD `folder_gone` integer DEFAULT false NOT NULL;