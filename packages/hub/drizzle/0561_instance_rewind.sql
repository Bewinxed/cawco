CREATE TABLE `instance_rewind` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`at_message` text NOT NULL,
	`rewind_id` text NOT NULL,
	`request_id` text,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
