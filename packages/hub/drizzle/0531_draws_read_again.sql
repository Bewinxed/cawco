-- A design graph's kept draws were whichever read drew last: one at a width
-- or scheme a read had named, a cropped story under its crop's width, a
-- story of no width of its own under its content's. The kept draw is now
-- the one a read naming neither draws, and each graph's reader draws it
-- again on its next read, from the same files.
DELETE FROM `artifact_draws`;
