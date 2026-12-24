DROP INDEX `usage_buckets_session_idx`;--> statement-breakpoint
CREATE INDEX `usage_buckets_session_start_cost` ON `usage_buckets` (`session_id`,`start`,`cost_usd`);