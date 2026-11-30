-- A delegate call is priced from recorded usage (turn_usage) instead: the
-- fresh starts 0501 kept are no longer read (hub db turn-usage.ts
-- `firstTurnUsd`).
DROP TABLE `start_requests`;
