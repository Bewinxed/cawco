ALTER TABLE `held_triggers` ADD `pieces` text;--> statement-breakpoint
-- What a held row's words were made of: its comments, by when each was
-- written and in the words `person_said` keeps first, then its to-dos, each
-- there as a list item, or the task itself.
UPDATE `held_triggers` SET `pieces` = (
  SELECT json_group_array(json(`piece`)) FROM (
    SELECT json_object(
      'at', `value`,
      'kind', 'comment',
      'text', coalesce(json_extract(`held_triggers`.`person_said`, '$[' || `key` || ']'), `held_triggers`.`delta`)
    ) AS `piece`
    FROM json_each(coalesce(`held_triggers`.`comments`, '[]'))
    UNION ALL
    SELECT json_object('at', `held_triggers`.`at`, 'kind', 'todo', 'text', substr(`value`, 3))
    FROM json_each(coalesce(`held_triggers`.`person_said`, '[]'))
    WHERE `key` >= json_array_length(coalesce(`held_triggers`.`comments`, '[]'))
    UNION ALL
    SELECT json_object('at', `held_triggers`.`at`, 'kind', 'task', 'text', `held_triggers`.`thing_name`)
    WHERE `held_triggers`.`what` LIKE 'The person added [%'
  )
)
WHERE `kind` = 'task-input';--> statement-breakpoint
ALTER TABLE `held_triggers` DROP COLUMN `comments`;--> statement-breakpoint
ALTER TABLE `work_items` ADD `brief_owed` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Live work whose session was never sent anything waits for its inputs, and
-- its brief after them.
UPDATE `work_items` SET `brief_owed` = 1
WHERE `state` IN ('starting', 'running')
  AND NOT EXISTS (
    SELECT 1 FROM `sent_messages`
    WHERE `sent_messages`.`instance_id` = `work_items`.`instance_id`
  )
  AND NOT EXISTS (
    SELECT 1 FROM `instances`
    WHERE `instances`.`continued_into` = `work_items`.`instance_id`
  );
