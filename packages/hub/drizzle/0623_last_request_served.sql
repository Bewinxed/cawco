-- `last_request_at` is now kept for every harness: when a session's provider
-- last served a request of its, which its cache lives from. One that has none
-- takes the end of its last recorded turn, what its cache was judged from
-- till now, so a turn that fails after this leaves it as it was. A session
-- with a measured cache lifetime has its own time and is left alone.
UPDATE `instances` SET `last_request_at` = (
  SELECT CAST(ROUND(MAX(unixepoch(`completed_at`, 'subsec')) * 1000) AS INTEGER)
  FROM `completed_turns` WHERE `completed_turns`.`instance_id` = `instances`.`id`
) WHERE `last_request_at` IS NULL AND `cache_ttl` IS NULL;
