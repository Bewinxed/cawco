-- A denied tool, the fleet's or a delegate type's, may name the tool a
-- session is told to use instead; null names none.
ALTER TABLE `delegate_type_deny_tools` ADD `use_instead` text;--> statement-breakpoint
ALTER TABLE `fleet_denied_tools` ADD `use_instead` text;