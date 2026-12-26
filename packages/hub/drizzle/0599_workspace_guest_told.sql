ALTER TABLE `workspaces` ADD `guest_told` text;--> statement-breakpoint
CREATE INDEX `instances_folder` ON `instances` (`machine_id`,`cwd`);--> statement-breakpoint
CREATE INDEX `instances_workplace` ON `instances` (("workplace" ->> '$.workspace.id')) WHERE "instances"."workplace" is not null;