ALTER TABLE `session_pulls` ADD `taken_over` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- An item a session took over is written as one 0.1.24 reads, so a rollback keeps the session's hold on it (rollback-keeps.ts `VIA_KEEP`).
UPDATE `session_pulls` SET `taken_over` = 1, `via` = 'git_post' WHERE `via` = 'taken_over';
