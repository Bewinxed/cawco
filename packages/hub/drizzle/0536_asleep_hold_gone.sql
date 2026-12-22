-- A delegate asleep past a day (or its minutes budget) is woken like any
-- other now (work-items.ts `wakeOrFail`), so nothing marks a hold as that
-- rule's. An item it held stays held (`held_at`) until its parent or the
-- person writes to it, as its notice in Needs you says: letting them all go
-- here would start every one at once, cold.
ALTER TABLE `work_items` DROP COLUMN `held_asleep_at`;