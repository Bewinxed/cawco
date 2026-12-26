ALTER TABLE `agents` ADD `codex_accounts` text;--> statement-breakpoint
-- Until a machine says who is signed in to Codex on it, which it does as it
-- next connects, in place of all of this: the accounts its Codex sessions ran
-- on. A machine none ran on has yet to say it.
UPDATE `agents` SET `codex_accounts` = (
  SELECT json_group_array(`account_id`) FROM (
    SELECT DISTINCT `account_id` FROM `instances`
    WHERE `instances`.`machine_id` = `agents`.`machine_id`
      AND `instances`.`harness` = 'codex'
      AND `instances`.`account_id` IN (SELECT `id` FROM `accounts`)
    ORDER BY `account_id`
  )
)
WHERE EXISTS (
  SELECT 1 FROM `instances`
  WHERE `instances`.`machine_id` = `agents`.`machine_id`
    AND `instances`.`harness` = 'codex'
    AND `instances`.`account_id` IN (SELECT `id` FROM `accounts`)
);
