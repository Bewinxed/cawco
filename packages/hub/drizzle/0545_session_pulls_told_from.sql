-- From when what happens on an item is told to the session that opened it:
-- its opening, so what came before the hub first read it is told too.
--
-- A request owned before this and not followed yet is told from now on, and
-- nothing of what came before; one already followed, and an issue, go on from
-- where their last read stands.
ALTER TABLE `session_pulls` ADD `told_from` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `session_pulls` SET `told_from` = CASE
  WHEN `head` IS NOT NULL THEN `owned_at`
  WHEN (SELECT `kind` FROM `external_items` WHERE `external_items`.`id` = `session_pulls`.`item_id`) = 'issue' THEN `owned_at`
  ELSE CAST(unixepoch('subsec') * 1000 AS integer)
END;
