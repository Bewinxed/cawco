ALTER TABLE `workspaces` ADD `cut_at` integer;--> statement-breakpoint
-- A clone never put away has stood since its workspace was made. When one that
-- was, or may have been, came back is not known, and stays unsaid.
UPDATE `workspaces` SET `cut_at` = `created_at`
WHERE `state` <> 'archived'
  AND `head_branch` IS NULL
  AND `head_commit` IS NULL
  AND `head_carry` IS NULL
  AND `head_unread` IS NULL
  AND `put_away` IS NULL
  AND `closing_at` IS NULL
  AND `stage_for` IS NULL;
