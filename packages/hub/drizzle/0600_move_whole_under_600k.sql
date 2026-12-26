-- "Move it whole if it's under" starts at 600k tokens, where it was 200k. A
-- saved policy holds every field, so one saved for another field's sake holds
-- the old 200 nobody chose, and nothing tells it from a chosen one: both take
-- the new start.
UPDATE `account_routing` SET `at_limit_move_whole_under_k` = 600 WHERE `at_limit_move_whole_under_k` = 200;
