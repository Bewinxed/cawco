-- CawCo's `forge_post` tool is now `git_post`; a request recorded as opened
-- by the old name is recorded under the new one.
UPDATE `session_pulls` SET `via` = 'git_post' WHERE `via` = 'forge_post';
