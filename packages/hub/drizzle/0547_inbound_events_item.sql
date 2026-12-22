-- Inbound events by their item: a write or a delete of an item looks for the
-- events that name it.
CREATE INDEX `inbound_events_item` ON `inbound_events` (`item_id`) WHERE "inbound_events"."item_id" is not null;