CREATE TABLE `sealed_under` (
	`id` text PRIMARY KEY NOT NULL,
	`key_name` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `fleet_harness_config` ADD `unopened_before` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_servers` ADD `unopened_before` integer DEFAULT false NOT NULL;