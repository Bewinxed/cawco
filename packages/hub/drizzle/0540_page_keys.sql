CREATE TABLE `owner_page_keys` (
	`device_id` text NOT NULL,
	`origin` text NOT NULL,
	`key_hash` text NOT NULL,
	`claimed` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`device_id`, `origin`),
	FOREIGN KEY (`device_id`) REFERENCES `owner_devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `owner_devices` ADD `claimable` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Every browser paired so far holds a cookie and no key: its first page of
-- this build may bring one with the cookie alone, once. The app and the
-- command send their token themselves, and hold none.
UPDATE `owner_devices` SET `claimable` = 1 WHERE `kind` = 'browser';
