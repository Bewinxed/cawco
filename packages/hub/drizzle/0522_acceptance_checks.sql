CREATE TABLE `acceptance_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`task_id` text NOT NULL,
	`item_id` text NOT NULL,
	`decider` text NOT NULL,
	`decider_name` text NOT NULL,
	`tree_sha` text NOT NULL,
	`head_sha` text NOT NULL,
	`base_sha` text NOT NULL,
	`checker_item_id` text,
	`landed_sha` text,
	`state` text NOT NULL,
	`submission` text,
	`verdict` text,
	`failure` text,
	`created_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE INDEX `acceptance_checks_item` ON `acceptance_checks` (`item_id`);--> statement-breakpoint
CREATE INDEX `acceptance_checks_checker` ON `acceptance_checks` (`checker_item_id`);--> statement-breakpoint
-- Marking tasks done means a check by any decider but You and The agent
-- now: the built-in kind's line agents read says so, unless he reworded it.
UPDATE `decides_kinds` SET `example` = 'With You, finished tasks wait in review for the person. With The agent, the session that started a task marks it done. Any other decider checks each finished task against its acceptance criteria.' WHERE `id` = 'done' AND `example` = 'With you, finished tasks wait in a review column for you. With anyone else, agents mark their own tasks done.';
