CREATE TABLE `instance_fork_start` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`session_key` text,
	`at_message` text,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- A fork nobody has written to yet, from before what it was made from was
-- kept: its origin is known (`forked_from`) and the message it was made at is
-- not, so it is kept with no key, and a start of it again says so (core
-- relaunch.ts `relaunchOf`). One with a conversation of its own behind it
-- (`instance_conversations`: a continuation in place) had named one already.
INSERT INTO `instance_fork_start` (`instance_id`)
SELECT `id` FROM `instances`
WHERE `forked_from` IS NOT NULL AND `session_id` IS NULL
	AND NOT EXISTS (SELECT 1 FROM `instance_conversations` WHERE `instance_conversations`.`instance_id` = `instances`.`id`);
