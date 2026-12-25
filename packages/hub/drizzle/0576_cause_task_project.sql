-- The project a cause's task is in, kept with the task (schema
-- `fleetWatchCauses`). A cause filed before this has it where the hub's own
-- record of what it filed (`routine_findings`: the cause's fingerprint, that
-- task, in the cause's project or the Fleet project) names exactly one; any
-- other is left null, and fleet watch touches no task for it.
ALTER TABLE `fleet_watch_causes` ADD `task_project_id` text REFERENCES projects(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `fleet_watch_causes_task_project` ON `fleet_watch_causes` (`task_project_id`);--> statement-breakpoint
UPDATE `fleet_watch_causes` SET `task_project_id` = (
	SELECT min(f.`project_id`) FROM `routine_findings` f
	WHERE f.`trigger_id` IS NULL AND f.`filed_at` IS NOT NULL
		AND f.`key` = `fleet_watch_causes`.`fingerprint` AND f.`task_id` = `fleet_watch_causes`.`task_id`
		AND f.`project_id` IN (`fleet_watch_causes`.`project_id`, '00000000-0000-4000-8000-00000000f1ee')
	HAVING count(DISTINCT f.`project_id`) = 1
) WHERE `task_id` IS NOT NULL;
