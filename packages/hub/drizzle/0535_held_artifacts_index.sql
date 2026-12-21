DROP INDEX `artifacts_held_for`;--> statement-breakpoint
CREATE UNIQUE INDEX `artifacts_held_for` ON `artifacts` (`held_for`) WHERE "artifacts"."held_for" is not null;