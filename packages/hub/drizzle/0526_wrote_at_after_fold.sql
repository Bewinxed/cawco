-- A session folded into its continuation (db fold.ts `foldInto`) kept the
-- survivor's own `wrote_at`, never its former rows': a project's Caw moved
-- at its account's limit lost the person's last word to it and left the
-- sidebar's Recent list (Arabic linter's, 2026-12-12). Its former rows'
-- sends are the survivor's (`instance_aliases` names each), so its last
-- word is read again from them, by the rule `noteWrote` stamps it (core
-- `byPerson`: their words, or their act on an artifact, an ask, a plan or
-- in CawCo's words), as 0386 first read it. A Done or a look the folded
-- rows held is gone with them and stays so.
UPDATE `instances` SET `wrote_at` = (
  SELECT max(`sent_messages`.`accepted_at`)
  FROM `sent_messages`
  INNER JOIN `sent_message_bodies` ON `sent_message_bodies`.`uuid` = `sent_messages`.`uuid`
  WHERE `sent_messages`.`instance_id` = `instances`.`id`
    AND `sent_messages`.`state` <> 'failed'
    AND (
      json_extract(`sent_message_bodies`.`body`, '$.origin.kind') = 'human'
      OR (
        json_extract(`sent_message_bodies`.`body`, '$.origin.kind') = 'system'
        AND json_extract(`sent_message_bodies`.`body`, '$.origin.name') IN ('artifact', 'ask', 'plan', 'act')
      )
    )
)
WHERE `wrote_at` IS NULL
  AND `id` IN (SELECT `instance_id` FROM `instance_aliases`);
