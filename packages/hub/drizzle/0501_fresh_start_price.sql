-- A delegate call is priced against the warm session that already owns its
-- work (hub work-items.ts `warmOwner`). `start_requests` keeps each
-- delegate's fresh start, its first request's tokens, which price the next
-- one (hub fresh-start.ts). `fresh_context` marks a type whose sessions start
-- fresh by design: the fleet's seeded types of that kind are marked, every
-- other type builds.
CREATE TABLE `start_requests` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`delegate_type` text NOT NULL,
	`harness` text NOT NULL,
	`model` text NOT NULL,
	`cache_ttl` text,
	`input_tokens` integer NOT NULL,
	`cache_read_tokens` integer NOT NULL,
	`cache_write_tokens` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `start_requests_type_idx` ON `start_requests` (`delegate_type`,`harness`,`at`);--> statement-breakpoint
ALTER TABLE `delegate_types` ADD `fresh_context` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `delegate_types` SET `fresh_context` = true WHERE `name` IN ('advisor', 'browser', 'design-review', 'reader', 'research');
