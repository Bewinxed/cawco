-- The dashboard opens on its onboarding while a hub's first session is still
-- to come (db/hub-settings.ts `firstRunOwed`, which reads whether one ever
-- was); a person can skip it, which is kept here.
ALTER TABLE `supervisor_config` ADD `first_run_ended_at` integer;
