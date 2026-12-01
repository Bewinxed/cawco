-- When a card's writer withdrew it (question_close as withdrawn): its member
-- holds it no more (db decides.ts `holds`). The cards withdrawn before this
-- are stamped once as the hub starts, from their pages' closes (settling.ts
-- `releaseWithdrawnOnce`): those live in the artifacts' docs, not here.
ALTER TABLE `card_settlings` ADD `withdrawn_at` integer;
