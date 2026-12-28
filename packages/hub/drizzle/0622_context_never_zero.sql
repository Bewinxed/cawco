-- A session's context read as 0 where its last turn made no request: Claude
-- Code writes such a failure (offline, signed out) as a message whose counts
-- are all 0, and the hub kept them over the session's own. The size is not
-- known again, so the next reader takes it off its stored conversation.
UPDATE `instances` SET `context_tokens` = NULL, `context_read_at` = NULL WHERE `context_tokens` = 0;
