CREATE TABLE `kept_sign_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`share` text NOT NULL,
	`site` text,
	`origin` text NOT NULL,
	`sites` text NOT NULL,
	`own` text NOT NULL,
	`instance_id` text,
	`machine_id` text,
	`carried` text,
	`since` integer NOT NULL,
	`taken_back_at` integer,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`machine_id`) REFERENCES `agents`(`machine_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `browsers` ADD `sign_ins` text;