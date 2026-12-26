-- An event names who did it. A close, a merge, a reopen and a label named
-- whoever opened the item as the one who did it: that name is the item's
-- `opener`, and who did it was not kept.
UPDATE `inbound_events` SET `payload` = json_set(
  `payload`,
  '$.opener', json_extract(`payload`, '$.actor'),
  '$.actor', NULL,
  '$.author', NULL
)
WHERE `kind` IN ('issue.closed', 'issue.reopened', 'issue.labeled', 'pr.closed', 'pr.merged', 'pr.reopened')
  AND json_valid(`payload`);
