CREATE TABLE `artifact_draws` (
	`artifact_id` text NOT NULL,
	`file` text NOT NULL,
	`at` text NOT NULL,
	`by` text NOT NULL,
	`errors` text NOT NULL,
	`section` text NOT NULL,
	PRIMARY KEY(`artifact_id`, `file`),
	FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON UPDATE no action ON DELETE cascade
);
