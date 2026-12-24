-- An Antigravity transcript's rows are named by their conversation and its
-- step (`agy-<conversation>-<step>`): a failed send kept after one named by
-- the step alone keeps its place.
UPDATE `sent_messages`
SET `anchor` = 'agy-' || (
  SELECT `session_id` FROM `instances` WHERE `instances`.`id` = `sent_messages`.`instance_id`
) || substr(`anchor`, 4)
WHERE `anchor` GLOB 'agy-[0-9]*'
  AND `anchor` NOT GLOB 'agy-????????-????-*'
  AND `instance_id` IN (
    SELECT `id` FROM `instances` WHERE `harness` = 'agy' AND `session_id` IS NOT NULL
  );
