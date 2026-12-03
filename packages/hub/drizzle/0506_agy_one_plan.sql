-- An Antigravity session on a Google sign-in runs on that one plan (core
-- `isOnePlan`): Google's Antigravity FAQ forbids "sharing, pooling, or
-- reselling individual entitlements", and Google names automated
-- multi-account rotation as a cause of suspension. Antigravity's routing
-- (provider antigravity) now offers Pinned alone (core `strategiesFor`), as
-- ChatGPT's does (0444): a choice stored as Fill first, Spread or Soonest
-- reset is Pinned, its pin none, so the first Antigravity account by order
-- stands in.
UPDATE `account_routing` SET `yours_strategy` = 'pinned', `yours_pinned` = NULL
WHERE `provider` = 'antigravity' AND `yours_strategy` <> 'pinned';--> statement-breakpoint
UPDATE `account_routing` SET `delegates_strategy` = 'pinned', `delegates_pinned` = NULL
WHERE `provider` = 'antigravity' AND `delegates_strategy` <> 'pinned';
