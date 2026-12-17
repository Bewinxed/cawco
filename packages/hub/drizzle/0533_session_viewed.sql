CREATE TABLE `session_viewed` (
	`instance_id` text NOT NULL,
	`path` text NOT NULL,
	`digest` text NOT NULL,
	PRIMARY KEY(`instance_id`, `path`),
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
