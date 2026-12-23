-- A comment on a task that waits for a session says so on the task, and why:
-- what a project holds names the comments it carries and why it waits. One
-- held before this names none, so its comments say nothing until they go.
ALTER TABLE `held_triggers` ADD `comments` text;--> statement-breakpoint
ALTER TABLE `held_triggers` ADD `cause` text;--> statement-breakpoint
ALTER TABLE `held_triggers` ADD `cause_why` text;