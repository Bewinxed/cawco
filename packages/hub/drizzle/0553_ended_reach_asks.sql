-- A delegate's ask for reach (reach_ask) stayed pending on its record when
-- its work ended before an answer, so its card went on offering Approve and
-- Deny. It is withdrawn as the work ends now (reach-calls.ts); those left
-- behind are here, by their session's item or, with none, by the session.
UPDATE `delegate_events` SET `status` = 'withdrawn' WHERE `kind` = 'ask' AND `status` = 'pending' AND `tool_name` = 'reach_ask' AND `instance_id` NOT IN (
  SELECT `instances`.`id` FROM `instances`
  LEFT JOIN `work_items` ON `work_items`.`id` = `instances`.`work_item_id`
  WHERE `instances`.`status` NOT IN ('stopping', 'stopped', 'discarded')
  AND (`work_items`.`id` IS NULL OR `work_items`.`state` IN ('starting', 'running'))
);
