CREATE TABLE `stage_trees` (
	`id` text PRIMARY KEY NOT NULL,
	`machine_id` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `stage_trees` (`id`, `machine_id`)
SELECT coalesce(`source_workspace`, `source_place`), max(`machine_id`) FROM `artifacts`
WHERE `machine_id` IS NOT NULL
	AND (`source_stage_dir` IS NOT NULL OR `source_serve_command` IS NOT NULL)
	AND coalesce(`source_workspace`, `source_place`) IS NOT NULL
GROUP BY 1;
