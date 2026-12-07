-- A request recorded on a session from the write ledger is dropped: the
-- ledger marked every request a connection's write named as opened, a
-- comment's or a review's too, so it named owners that only touched them.
-- The requests sessions opened before ownership was recorded are read from
-- each machine's transcripts instead, each by the call that opened it
-- (pull-owners-backfill.ts).
DELETE FROM `session_pulls` WHERE `via` = 'ledger';
