ALTER TABLE `work_items` ADD `made` text;--> statement-breakpoint
-- What earlier attempts handed in with task_result: their artifacts, the
-- primary one first, are what the work made. Its other kinds have a place
-- already (a file is among its task's outputs, a landing's pull request is
-- pr_url) or none (a bare link says no kind).
UPDATE `work_items` SET `made` = json_object(
  'artifacts', json((
    SELECT json_group_array(`id`) FROM (
      SELECT json_extract(`one`.`value`, '$.artifactId') AS `id`
      FROM json_each(`work_items`.`task_result`, '$.artifacts') AS `one`
      WHERE json_extract(`one`.`value`, '$.kind') = 'artifact'
      GROUP BY 1
      ORDER BY max(coalesce(json_extract(`one`.`value`, '$.primary'), 0)) DESC, min(`one`.`key`)
    )
  )),
  'links', json('[]')
)
WHERE CASE WHEN json_valid(`task_result`) THEN EXISTS (
  SELECT 1 FROM json_each(`work_items`.`task_result`, '$.artifacts') AS `one`
  WHERE json_extract(`one`.`value`, '$.kind') = 'artifact'
) ELSE 0 END;
