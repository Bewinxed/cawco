-- When the hub told of a workspace that its retirement keeps failing, kept
-- on its row so a hub start never tells it again; and the workspace a hub's
-- own notice in Needs you tells of, so that notice stands while it does.
ALTER TABLE `fleet_watch_notices` ADD `workspace_id` text;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `settle_told_at` integer;