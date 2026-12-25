ALTER TABLE `session_plan_steps` ADD `done` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `session_plan_steps` SET `done` = 1 WHERE `status` = 'completed';
