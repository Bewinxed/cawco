-- A connector poll's record keeps the hash of what a route reads of it,
-- its version field left out, so a newer version that changed nothing a
-- route reads (a bare updated_at) raises no event.
ALTER TABLE `external_items` ADD `digest` text;