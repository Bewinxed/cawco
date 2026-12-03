-- The session a run the hub started on its own is about (core
-- `SpawnPayload.about`): fleet watch's triage of a stuck session, a fresh
-- session a trigger on a session woke. The rails nest it under that session;
-- nothing reads it as a parent. Rows from before it are about none.
ALTER TABLE `instances` ADD `about_instance_id` text;
