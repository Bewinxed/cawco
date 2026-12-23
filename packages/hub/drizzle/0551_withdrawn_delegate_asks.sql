CREATE INDEX `delegate_events_request` ON `delegate_events` (`request_id`);--> statement-breakpoint
-- A delegate's question withdrawn while it waited on its parent stayed
-- pending on its record there: the parent's card said it needed an answer,
-- and a handover asked it of the next session.
UPDATE `delegate_events` SET `status` = 'withdrawn' WHERE `kind` = 'ask' AND `status` = 'pending' AND `request_id` IN (SELECT `id` FROM `asks` WHERE `state` = 'withdrawn');
