CREATE TABLE `left_conversations` (
	`machine_id` text NOT NULL,
	`session_id` text NOT NULL,
	`account_id` text,
	`left_at` integer NOT NULL,
	PRIMARY KEY(`machine_id`, `session_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `left_conversations_account` ON `left_conversations` (`account_id`);