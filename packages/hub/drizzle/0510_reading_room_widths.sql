-- A device's reading room said one width per chat, `transcriptPx`: the
-- transcript list's, which on a wide monitor is the turn's whole width, not
-- the column a reply stands in. It now says both, `measurePx` (a reply's
-- column) and `fullPx` (the turn's whole width), and no stored room can be
-- read into them. Each is dropped: a tab says its room again on its next
-- beat, and a device that says none was never told any.
UPDATE `presence_clients` SET `room` = NULL WHERE `room` IS NOT NULL;
