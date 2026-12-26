ALTER TABLE `session_pulls` ADD `checks_failed` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- A red request's checks are read whole once more, so the names of those that
-- failed are known: its ETags alone would answer that nothing changed.
UPDATE `session_pulls` SET `checks_etag` = NULL WHERE `checks` = 'red';
