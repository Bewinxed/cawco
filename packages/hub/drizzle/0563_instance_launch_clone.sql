CREATE TABLE `instance_launch_clone` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`repo` text NOT NULL,
	`base_dir` text NOT NULL,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
