-- The session that took charge of one with no work item (core controller.ts):
-- null, the person directs it, which is so of every session until one is told
-- to orchestrate it.
ALTER TABLE `instances` ADD `controlled_by` text;--> statement-breakpoint
CREATE INDEX `instances_controlled_by` ON `instances` (`controlled_by`) WHERE "instances"."controlled_by" is not null;