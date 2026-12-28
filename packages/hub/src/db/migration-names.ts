import { FILE_HASH_SCHEME } from "@cawco/core/file-hash";

/**
 * The name each once-step keeps in `data_migrations`, spelled as live hubs
 * hold it: the steps db/migrate.ts runs, and those the hub runs itself as it
 * starts, once what they read exists. A leaf: feature code and the steps
 * import it without the database.
 */
/** server.ts `keepSendsAtStart`, through db `migrateSendsOnce`. */
export const TAG_MARKERS = "tag-markers";
/** server.ts `keepSendsAtStart`, through db `migrateSendsOnce`: sheet-notices.ts. */
export const SHEET_NOTICES = "sheet_notices_component";
/** server.ts `repairSplitContinuations`. */
export const SPLIT_CONTINUATIONS = "split_continuations:2026-11-05";
/** settled-names.ts `nameSettledOnce`. Past `settled_member_names`, whose reader from 2026-11-16 on asked for the name it was there to give, so it named none and was marked done. */
export const SETTLED_NAMES = "settled_member_names_reread";
/** decisions.ts `datePicksOnce`, once a project: this, `:`, the project's id. */
export const DECISION_TIMES = "decision_pick_times";
/** decisions.ts `ownWordsOnce`, once a project: this, `:`, the project's id. */
export const DECISION_OWN_WORDS = "decision_own_words";
/** settling.ts `takeBackPickedOnce`. */
export const PICKED_TAKEN_BACK = "picked_cards_taken_back";
/** settling.ts `releaseWithdrawnOnce`. */
export const WITHDRAWN_RELEASED = "withdrawn_cards_released";
/** place-cards.ts `removePlaceCardsOnce`. */
export const PLACE_CARDS_REMOVED = "place_cards_removed";
/** artifact-titles.ts `titleUntitledOnce`. */
export const ARTIFACT_TITLES = "artifact_titles";
/** server.ts, through db `migrateSendsOnce`: artifact-titles.ts `titledStoredNotice`. */
export const NOTICE_TITLES = "artifact_notice_titles";
/** db `versionStoredOnce`, at the hub's boot. */
export const SKILL_PLUGIN_VERSIONS = "skill_plugin_versions";
/** db `sshMachines.claim`. */
export const SSH_MACHINES_HUB = "ssh_machines_hub";
/** db/migrate.ts's `opened` step, rehash-stored-files.ts. */
export const FILE_HASHES = `file_hashes:${FILE_HASH_SCHEME}`;
/** db/migrate.ts's `opened` step, shed-artifact-histories.ts: again since it sheds a doc with its held next version. */
export const ARTIFACT_HISTORIES_SHED = "artifact_histories_shed:held";
/** pull-owners-backfill.ts, once each machine's transcripts answered: this, `:`, the machine's id. Past `pull_owners_transcripts`, which read the shell's opens alone, and `pull_owners_opened`, which passed over a shell create whose call failed after it printed and one run in the background. */
export const PULL_OWNERS_TRANSCRIPTS = "pull_owners_reread";
/** server.ts's start step, artifacts/stored-logs.ts `compactStoredLogs`: its first sweep of every artifact log past 1 MB, each doc's draws moved out of it. */
export const ARTIFACT_LOGS_SWEPT = "artifact_logs_swept";
/** server.ts's start step: what a project held of what the person sent before holds were said on the artifact (core held-sends.ts), said on it. */
export const HELD_SENDS_SAID = "held_sends_said";
/** tasks.ts `settleOffered`, once a project: this, `:`, the project's id. One made since is marked as it is made (project-joining.ts). */
export const OFFERED_TODOS_SETTLED = "offered_todos_settled";
/** db/migrate.ts's `opened` step, unopened-rows.ts `settleUnopened`. */
export const UNOPENED_BEFORE = "unopened_rows_before";
/** db/migrate.ts's `opened` step, give-browser-tool.ts. */
export const BROWSER_TOOL_GIVEN = "browser_tool_given";
