-- What was kept only for an app build that has expired goes.
-- `by_person` was sent with a work item and read by nothing: `origin` says
-- whose start it was.
ALTER TABLE `work_items` DROP COLUMN `by_person`;--> statement-breakpoint
-- No project page is `pipeline`. A view placed there is its own tab, as the
-- dashboard already shows it, and a draft proposed there is a tab as well.
DELETE FROM `project_blocks` WHERE `page` = 'pipeline';--> statement-breakpoint
DELETE FROM `view_proposals` WHERE `page` = 'pipeline';
