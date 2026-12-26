-- Whether sessions have their agent's own subagents is the fleet's choice of
-- helpers (core own-tools.ts), which denies them where it says delegates. The
-- list every hub was made with (0032) denied them too, from before there was
-- a choice, so choosing the agent's own subagents gave no session any. One a
-- person wrote a replacement for is theirs, and stays.
DELETE FROM `fleet_denied_tools` WHERE `tool` IN ('Task', 'Agent') AND `use_instead` IS NULL;
