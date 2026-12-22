ALTER TABLE `projects` ADD `caw_harness_chosen` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- A project on any other harness was given it, and so was one given a model,
-- which is picked with its harness. Claude Code with no model is what every
-- project was made on, so it says nothing.
UPDATE `projects` SET `caw_harness_chosen` = 1 WHERE `caw_harness` <> 'claude' OR `caw_model` IS NOT NULL;
