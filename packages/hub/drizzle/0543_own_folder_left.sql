-- The folder of its own a deleted session left behind, by that session's name:
-- filed as a workspace as the session's end is confirmed, listed while it
-- holds work that is nowhere else. Null for every workspace.
ALTER TABLE `workspaces` ADD `session_name` text;
