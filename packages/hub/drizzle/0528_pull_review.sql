-- A pull request a session owns keeps its review decision beside its checks
-- (providers `FollowMark`, GitHub's `reviewDecision`), so its tray chip says
-- whether it waits for review, has changes requested or is approved. Null
-- until the next follow reads it; every open request is followed each poll.
ALTER TABLE `session_pulls` ADD `review` text;
