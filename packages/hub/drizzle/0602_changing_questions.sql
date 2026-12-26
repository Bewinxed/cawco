CREATE TABLE `changing_questions` (
	`question` text PRIMARY KEY NOT NULL,
	`artifact_id` text,
	`asked_by` text NOT NULL,
	`worked_by` text NOT NULL,
	`until` text,
	`stood` text,
	`at` integer NOT NULL
);
