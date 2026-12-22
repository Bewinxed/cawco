-- A comment CawCo wrote is one on its host: two Giteas or two GitLabs number
-- their comments apart. Every row names its host already, and no two that
-- differed before are one now.
DROP INDEX `external_writes_comment`;--> statement-breakpoint
CREATE UNIQUE INDEX `external_writes_comment` ON `external_writes` (`provider`,`host`,`comment_id`) WHERE "external_writes"."comment_id" is not null;