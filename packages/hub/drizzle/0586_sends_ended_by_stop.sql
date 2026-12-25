ALTER TABLE `sent_messages` ADD `ended_by_stop` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- A stop still owed as the hub updates was given before sends were marked:
-- what its session was sent up to its row's last write, which is never before
-- the stop, is that stop's to end.
UPDATE `sent_messages` SET `ended_by_stop` = 1
WHERE `state` = 'pending'
  AND EXISTS (
    SELECT 1 FROM `instances`
    WHERE `instances`.`id` = `sent_messages`.`instance_id`
      AND `instances`.`end_intent` IS NOT NULL
      AND `instances`.`end_confirmed_at` IS NULL
      AND `instances`.`updated_at` >= `sent_messages`.`accepted_at`
  );
