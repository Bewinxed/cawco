-- What a session may reach of work outside its delegation tree (hub reach.ts
-- `reaches`): a link a carried message hands writes one row, its sender the
-- grantor. And a write the hub made into a workspace for someone else, said to
-- the workspace's session with its next message (core injected.ts
-- `withWrittenLine`).
CREATE TABLE `reach_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`grantor` text,
	`grantee` text NOT NULL,
	`thing` text NOT NULL,
	`right` text NOT NULL,
	`at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`grantor`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`grantee`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reach_grants_thing` ON `reach_grants` (`thing`,`grantee`);--> statement-breakpoint
CREATE TABLE `untold_writes` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`file` text NOT NULL,
	`by` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `untold_writes_workspace` ON `untold_writes` (`workspace_id`);