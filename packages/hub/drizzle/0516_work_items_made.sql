-- What a work item's finish_item named it made: the artifacts drawn in
-- place in its report and the links to what it made outside CawCo (core
-- linked.ts `Made`), as JSON; null until it named any.
ALTER TABLE `work_items` ADD `made` text;