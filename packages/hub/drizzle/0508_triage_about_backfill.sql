-- Fleet watch's triage runs from before 0507 kept no `about_instance_id`, so
-- the rails hung them under nothing (core `railParentOf`). Each one's title
-- is "Triage · <the watched session's name>" (fleet-watch.ts `launch`): the
-- one session in its project by that name, started before it and never a
-- triage run itself, is the session it was about. A name that matches no
-- session, or more than one, leaves the run unlinked.
UPDATE `instances` SET `about_instance_id` = (
  SELECT `w`.`id` FROM `instances` `w`
  WHERE `w`.`id` <> `instances`.`id`
    AND `w`.`project_id` IS `instances`.`project_id`
    AND `w`.`created_at` <= `instances`.`created_at`
    AND coalesce(`w`.`role`, '') <> 'overseer'
    AND substr(`instances`.`title`, length('Triage · ') + 1) IN (`w`.`title`, `w`.`derived_title`)
)
WHERE `role` = 'overseer'
  AND `about_instance_id` IS NULL
  AND `title` LIKE 'Triage · %'
  AND (
    SELECT count(*) FROM `instances` `w`
    WHERE `w`.`id` <> `instances`.`id`
      AND `w`.`project_id` IS `instances`.`project_id`
      AND `w`.`created_at` <= `instances`.`created_at`
      AND coalesce(`w`.`role`, '') <> 'overseer'
      AND substr(`instances`.`title`, length('Triage · ') + 1) IN (`w`.`title`, `w`.`derived_title`)
  ) = 1;
