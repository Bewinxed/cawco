-- A send that waits for its session's stop is stored as `behind`: the build
-- before 0586 does not know `stopping`, and a rollback to it leaves out a row
-- with a value it can't read (src/db/undone-trial.ts).
UPDATE `sent_messages` SET `hold` = 'behind' WHERE `hold` = 'stopping';
