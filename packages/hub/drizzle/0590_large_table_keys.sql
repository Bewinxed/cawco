CREATE INDEX `capability_calls_last` ON `capability_calls` (`last_at`);--> statement-breakpoint
CREATE INDEX `inbound_events_watch` ON `inbound_events` (`watch_id`) WHERE "inbound_events"."watch_id" is not null;--> statement-breakpoint
CREATE INDEX `instances_turn_open` ON `instances` (`turn_open_at`) WHERE "instances"."turn_open_at" is not null;--> statement-breakpoint
CREATE INDEX `instances_delegate_type` ON `instances` (`delegate_type`,`harness`) WHERE "instances"."delegate_type" is not null;--> statement-breakpoint
CREATE INDEX `instances_delegate_type_project` ON `instances` (`delegate_type_project`) WHERE "instances"."delegate_type_project" is not null;--> statement-breakpoint
CREATE INDEX `instances_account` ON `instances` (`account_id`) WHERE "instances"."account_id" is not null;