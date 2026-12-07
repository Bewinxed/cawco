-- A request recorded on a session by a person's hand (the `person` way, its
-- route now gone) is dropped: a session owns a request only as the hub saw
-- it open one. The requests sessions opened before the hub recorded this
-- are recorded once as the hub opens its store (db pull-owners-backfill.ts).
DELETE FROM `session_pulls` WHERE `via` = 'person';
