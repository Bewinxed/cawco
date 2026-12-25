CREATE INDEX `instance_aliases_session` ON `instance_aliases` (`instance_id`);--> statement-breakpoint
CREATE INDEX `instances_continued_into` ON `instances` (`continued_into`) WHERE "instances"."continued_into" is not null;--> statement-breakpoint
CREATE INDEX `instances_forked_from` ON `instances` (`forked_from`) WHERE "instances"."forked_from" is not null;--> statement-breakpoint
CREATE INDEX `task_runs_instance` ON `task_runs` (`instance_id`) WHERE "task_runs"."instance_id" is not null;