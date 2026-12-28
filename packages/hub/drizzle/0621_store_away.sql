-- A name ending in _unread marks a value a migration could not read (db/forget.ts), which this column is not.
ALTER TABLE `instances` RENAME COLUMN `store_unread` TO `store_away`;
