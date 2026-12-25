CREATE TABLE `stream_marks` (
	`instance_id` text PRIMARY KEY NOT NULL,
	`line_epoch` text,
	`line_seq` integer,
	`sent_epoch` text,
	`sent_seq` integer,
	FOREIGN KEY (`instance_id`) REFERENCES `instances`(`id`) ON UPDATE no action ON DELETE cascade
);
