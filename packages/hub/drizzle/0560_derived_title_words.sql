-- A session named after its first message as its harness stored it could hold
-- what CawCo had put around that message: its word to the agent after it
-- ("Fix the login page [CawCo presence] The person is on…"), or the tag a
-- hand-off opens with. The hub names a session by its sender's words alone
-- now (core title.ts), and these are put right once.
--
-- Only where the hub's own record says whose words they are: a message of the
-- session's, or of the one it was forked from, is kept, and none holds the
-- mark itself. A person who wrote it keeps it, a session with no record is
-- left as it is, and a name someone gave (`title`) is never read.
UPDATE `instances` SET `derived_title` = nullif(rtrim(substr(
	`derived_title`, 1,
	CASE WHEN instr(`derived_title`, '[CawCo presence]') > 0
		THEN instr(`derived_title`, '[CawCo presence]')
		ELSE length(`derived_title`) - length('[CawCo…') + 1
	END - 1
)), '')
WHERE (instr(`derived_title`, '[CawCo presence]') > 0 OR substr(`derived_title`, -length('[CawCo…')) = '[CawCo…')
	AND EXISTS (
		SELECT 1 FROM `sent_messages` WHERE `sent_messages`.`instance_id` IN (`instances`.`id`, `instances`.`forked_from`)
	)
	AND NOT EXISTS (
		SELECT 1 FROM `sent_messages`
		JOIN `sent_message_bodies` ON `sent_message_bodies`.`uuid` = `sent_messages`.`uuid`
		WHERE `sent_messages`.`instance_id` IN (`instances`.`id`, `instances`.`forked_from`)
			AND instr(`sent_message_bodies`.`body`, '[CawCo') > 0
	);
--> statement-breakpoint
-- Its tag first, and so nothing of its sender's to keep: named again from its
-- messages when it is next listed.
UPDATE `instances` SET `derived_title` = NULL
WHERE substr(`derived_title`, 1, 7) = '[cawco:'
	AND EXISTS (
		SELECT 1 FROM `sent_messages` WHERE `sent_messages`.`instance_id` IN (`instances`.`id`, `instances`.`forked_from`) AND `sent_messages`.`origin_kind` <> 'human'
	);
