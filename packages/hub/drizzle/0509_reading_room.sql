-- The room the person reads in on a device (core `ReadingRoom`): what the
-- device is, and each chat it draws with its transcript's and composer's
-- widths, as a tab's last beat said it. The presence line names the room of
-- the device they read on last. Rows from before it, and devices that
-- measure none (the apps, machines, a send), hold none.
ALTER TABLE `presence_clients` ADD `room` text;
