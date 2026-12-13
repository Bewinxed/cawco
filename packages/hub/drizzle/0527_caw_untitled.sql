-- A project's Caw was started titled "Caw" by the hub (caw.ts
-- `startConversation`), which read as a real title: it was never derived
-- from its first turn and Caw never replaced it with set_title. A Caw now
-- starts untitled like every other session. Each Caw still holding the
-- hub's "Caw" loses it: stored as the agent's (db instances.ts `openInstance`)
-- and never Caw's own, since set_title refuses "Caw" for it (session-calls.ts
-- `cawTitleProblem`); a rename by the owner stays. It is then
-- named as any session is: its derived title, which the next
-- registration of its machine reads off the catalog for a row nothing named
-- (server.ts `nameStoredSessions`), until it calls set_title.
UPDATE `instances` SET `title` = NULL, `title_source` = NULL
WHERE `title` = 'Caw'
  AND (`title_source` IS NULL OR `title_source` <> 'owner')
  AND `id` IN (
    SELECT `conversation_instance_id` FROM `projects`
    WHERE `conversation_instance_id` IS NOT NULL
  );
