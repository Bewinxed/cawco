/**
 * A session in its project's place (Caw among them: roles.ts `allows`)
 * changes that project's settings (`project_settings`). The owner's word:
 * "caw should be able to do whatever it wants", so the change applies at
 * once, through the same code the person's own change runs; made by the
 * project's conversation, it is noted there with what changed, and any
 * other session's shows in Settings and its own call's answer. When the change is one the
 * session judges the person should decide, it asks with `ask: true`: the
 * change is recorded as the person's ask in that session (asks.ts) and
 * the call answers at once; Approve has the hub apply it
 * ({@link ProjectSettings.runApproved}) and Deny notes it declined, and the
 * session is told either way.
 *
 * A closed set of changes, each validated before anything applies:
 * - `grant_connection`: a connection that exists joins the project's
 *   connections, as Settings › Connections' `projects` does
 *   (connections.ts `update`): every session of the project may use it.
 * - `link_repo`: a link to a GitHub repository, `github.com/<owner>/<name>`,
 *   beside the ones its checkouts' origins give it (server.ts
 *   `learnRemote`): its GitHub events and pull requests reach the project.
 *   No file in any place of the project changes; a link it has, or one
 *   another project has, is refused.
 * - `add_place`: a folder that exists on one of the person's machines
 *   (`folder`, `machine`), connected as one the project's work runs in,
 *   through the person's own Connect existing folder (project-connect.ts):
 *   the place question clears and waiting work is placed as it does for
 *   theirs. The project's own Caw alone, when the person asks it to (the
 *   owner's pick "Caw adds it", ask_9daa1b1f, 2026-12-20): any other session
 *   is refused, asked or not. Refused too: a machine that is away, no folder
 *   there, and a codebase another project has, since making two projects one
 *   is the person's yes. Making or copying a folder stays theirs.
 * - `set_lands`: where the project's attempts land when their task says
 *   nothing, through the person's own edit (project-edit.ts), which writes
 *   it with the dispatch settings (dispatch.ts `configure`).
 * - `set_runs_on`: where the project's attempts run when their task says
 *   nothing (runs-on.ts): a machine or a capability like `apple`, or null
 *   for any machine; through the same dispatch settings.
 * - `create_repo`: one of the project's folders (`folder`; its only one when
 *   left out) published to a new GitHub repository, then linked as that
 *   repository's copy (repo-publish.ts). Each repository is published once.
 *   It reaches outside, so it is always asked, `ask` or not.
 * - `rename`: the project's name, checked and written as the person's own
 *   edit is (project-edit.ts). A name is a label the person can change back
 *   in a click, so it applies at once like the others.
 * - `set_dispatch`, `set_max_attempts`, `set_review_limit`, `set_budget`:
 *   the rest of the project's dispatch settings, each checked by the rule
 *   the dashboard's own change is (dispatch.ts `dispatchProblem`) and
 *   written by the same `configure` (`PATCH /api/projects/:id/dispatch`).
 * - `set_events`: whether the project's events reach its conversation,
 *   through the switch the person flips (caw.ts `configure`,
 *   `PATCH /api/projects/:id/caw`). Off lets what it started finish.
 * - `set_hears_tasks`, `set_attempts_hear_comments`: whether the
 *   conversation reads what the person writes on tasks (task-input.ts), and
 *   whether their comment reaches the task's attempt (jev-tasks.ts), through
 *   the same `configure`.
 * - `set_outsiders`: what an event from someone an outside service does
 *   not vouch for does (outsiders.ts): `hold` it for the person, or `start`,
 *   handled as anyone's, through the same `configure`.
 * - `set_account`: the account the project's sessions start on when a start
 *   names none (an account's id, nickname or email; null for the fleet's
 *   routing), checked and written as the person's own edit is
 *   (project-edit.ts), which moves its running conversation there too. It
 *   is the account Caw's chat runs on, so it is one of Caw's settings below.
 * - `set_account_at_limit`: what the project's sessions on that account do
 *   at its limit (core `ProjectAtLimit`): wait for the reset, or move to an
 *   account with room; through the same edit.
 * - `set_area`: the area it sits in (core areas.ts), by its id or name, or
 *   null for none, through the person's own move (areas.ts `place`): it
 *   takes the area's settings wherever it sets none, and the note says what
 *   it takes and what falls back to the fleet's.
 * - `set_starting_set`: the skills and MCP servers the project's sessions
 *   start with when their delegate type names none, written to its
 *   `starting-set.md` (project-starting-set.ts); null deletes the file, and
 *   they start with everything. Sessions started after it take it.
 * - `set_caw`: what Caw's chat runs as, its harness, model and mode, through
 *   the person's own change in Caw's settings (caw.ts `configure`,
 *   `PATCH /api/projects/:id/caw`); a harness or model it moves to ends the
 *   conversation it had, as the panel's own change does.
 * - `set_trigger`: what one kind of trigger's sessions start as here, its
 *   harness, model, mode and account, each null back to what it inherits,
 *   through the same write as the panel's (trigger-settings.ts
 *   `setProject`, `PATCH /api/projects/:id/trigger-settings/:kind`).
 * The settings Caw's settings panel holds (`set_caw`, `set_trigger`,
 * `set_account`, and with the account `set_account_at_limit`) change only while the project's switch lets its sessions
 * change them (`cawChangesSettings`, Allow Caw to change these settings,
 * off until the person turns it on in that panel; the owner's pick of
 * 2026-11-23: this panel only); off, each is refused, asked or not, and the
 * read shows them read only. A mode it names is one a session may choose
 * (core `SESSION_CHOSEN_MODES`): Full Send is the person's alone.
 * Decision rules are the person's alone: the read shows it, and nothing here
 * changes it.
 * Called with no changes, it answers the project's settings as they stand,
 * each named by the change that sets it, every setting in effect with where
 * it came from (its own, its area's, the fleet's), and what dispatch would
 * do now.
 * Only the session's own project, named by its id or its name in any case:
 * naming another is refused.
 */

import {
  type Account,
  accountNameAmong,
  PROJECT_AT_LIMIT,
} from "@cawco/core/accounts";
import type { SettingSource } from "@cawco/core/areas";
import { PROJECT_SETTINGS } from "@cawco/core/asks";
import {
  type StartingSet,
  startingSetProblem,
} from "@cawco/core/delegate-types";
import {
  EFFORT_LEVELS,
  HARNESSES,
  type HarnessKind,
  harnessName,
} from "@cawco/core/harness/kinds";
import {
  SESSION_CHOSEN_MODES,
  type SessionChosenMode,
} from "@cawco/core/harness/modes";
import { hubRepoSegment } from "@cawco/core/hub-repo";
import { OUTSIDER_RULES, type OutsiderRule } from "@cawco/core/outsiders";
import {
  PROJECT_LANDS,
  PROJECT_SETTING_KINDS,
  type ProjectSettingChange,
  projectSettingWords,
  publishedWords,
} from "@cawco/core/permission-presentation";
import type { ProjectNote } from "@cawco/core/project-conversation";
import type { InstanceRow } from "@cawco/core/protocol";
import { TRIGGER_KINDS } from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import { withoutUndefined } from "@cawco/core/without-undefined";
import { areaWords } from "@cawco/core/words/areas";
import { projectAccountWords } from "@cawco/core/words/project-account";
import { projectSettingsWords } from "@cawco/core/words/project-settings";
import { spawnWords } from "@cawco/core/words/spawn";
import { ElysiaStatus, problem } from "elysia";
import {
  array,
  boolean,
  type GenericSchema,
  literal,
  nullable,
  number,
  object,
  optional,
  picklist,
  safeParse,
  string,
  variant,
} from "valibot";
import { z } from "zod";
import type { Areas } from "./areas";
import type { CawRunsOnOf } from "./caw-runs-on";
import type { Connections } from "./connections";
import type { DbShape } from "./db";
import type { ProjectRow } from "./db/projects";
import type { decidesTable } from "./decides-file";
import { type Dispatcher, dispatchProblem } from "./dispatch";
import type { DispatchChange } from "./dispatch-shapes";
import { boardTitle } from "./labels";
import { defineTool, sentence } from "./mcp-tool";
import type { createProjectEdits } from "./project-edit";
import { accountChange, oneAccountAsked, projectName } from "./project-edit";
import { projectStartingSet } from "./project-starting-set";
import { normaliseRemote } from "./projects";
import { type AnyProblem, isProblem } from "./refusal";
import type { RepoPublish } from "./repo-publish";
import { runsOnValue } from "./runs-on";
import type { ReviewSetting } from "./session-review";
import { budgetParameter } from "./task-tools";
import type { TriggerSettingsShape } from "./trigger-settings";
import { budgetOf } from "./work-limits";

const GITHUB_REPO =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/u;

/** A refusal in one sentence: the call's error. */
/** A rename, checked as the person's own is (project-edit.ts `projectName`). */
const renamed = (project: ProjectRow, asked: { name?: string }) => {
  const name = projectName(asked.name ?? "");
  if (name instanceof ElysiaStatus) {
    return name;
  }
  if (name === project.name) {
    return problem(400, {
      code: "project-called-already",
      detail: `This project is called ${name} already.`,
    });
  }
  return { kind: "rename", name } satisfies ProjectSettingChange;
};

/** Why a folder was not added, in the connect path's own words (project-connect.ts). */
const placeRefused = ({ response }: AnyProblem) =>
  problem(409, { code: "add-place-refused", detail: response.detail });

/** What the tool takes: changes, flat, each read by its `kind`. */
const ASKED_CHANGE = z.object({
  kind: z.enum(PROJECT_SETTING_KINDS),
  connection: z.string().optional(),
  github: z.string().optional().describe("owner/name"),
  folder: z
    .string()
    .optional()
    .describe(
      "add_place: the absolute path of a folder that exists. create_repo: which of the project's folders, when it has several"
    ),
  machine: z
    .string()
    .optional()
    .describe("add_place: the hostname or id of the machine folder is on"),
  lands: z.enum(PROJECT_LANDS).optional(),
  runs_on: z.string().nullable().optional(),
  name: z.string().optional(),
  private: z.boolean().optional(),
  dispatch: z.boolean().optional(),
  max_attempts: z.number().int().optional(),
  review_limit: z.number().int().optional(),
  budget: budgetParameter("Per attempt; null: no limit.").nullable().optional(),
  events: z.boolean().optional(),
  hears_tasks: z.boolean().optional(),
  attempts_hear_comments: z.boolean().optional(),
  outsiders: z.enum(OUTSIDER_RULES).optional(),
  account: z
    .string()
    .nullable()
    .optional()
    .describe("id, nickname or email; null: routing, or inherited"),
  at_limit: z.enum(PROJECT_AT_LIMIT).optional(),
  area: z
    .string()
    .nullable()
    .optional()
    .describe("set_area: an area's id or name; null: none"),
  starting_set: z
    .object({ skills: z.array(z.string()), servers: z.array(z.string()) })
    .nullable()
    .optional()
    .describe(
      "set_starting_set: all its sessions start with, besides CawCo's own; skills named as your listing names them. null: everything"
    ),
  trigger: z.enum(TRIGGER_KINDS).optional(),
  harness: z.enum(HARNESSES).nullable().optional(),
  model: z.string().nullable().optional(),
  mode: z.enum(SESSION_CHOSEN_MODES).nullable().optional(),
  on: z
    .boolean()
    .optional()
    .describe("set_session_review: its scheduled runs on or off"),
  cron: z
    .string()
    .optional()
    .describe("set_session_review: its schedule, five values, like 0 9 * * 1"),
  zone: z
    .string()
    .optional()
    .describe("set_session_review: the IANA zone its schedule reads in"),
  effort: z.enum(EFFORT_LEVELS).nullable().optional(),
});
type AskedChange = z.infer<typeof ASKED_CHANGE>;

const definition = z.object({
  changes: z
    .array(ASKED_CHANGE)
    .min(1)
    .optional()
    .describe(
      "Left out: read only. A starting set can be proposed again at any time."
    ),
  reason: z
    .string()
    .optional()
    .describe("With changes: why, in one sentence the person reads."),
  ask: z
    .boolean()
    .optional()
    .describe("true asks the person first; create_repo always does."),
  project: z
    .string()
    .optional()
    .describe("Your own project, by its name or id; default yours."),
});

const DESCRIPTION =
  "Your project's settings, read or changed. Use it to read them, or to change one, like linking a repository, adding a folder the person named for its work (its Caw alone), granting a connection, proposing a starting set, or what Caw's chat and each trigger kind run as, if the person allows it.";

/** What a malformed call is told, after what it got wrong. */
const INPUT_HELP = `changes is a list of ${PROJECT_SETTING_KINDS.join(", ")}, and reason one sentence; leave changes out to read the settings.`;

const PROJECT_SETTINGS_DEFINITION = defineTool(
  PROJECT_SETTINGS,
  DESCRIPTION,
  definition.shape,
  sentence,
  {
    inputHelp: INPUT_HELP,
  }
);

/** The tool as a listing reads it, before any session's call is bound. */
export const projectSettingsListed = PROJECT_SETTINGS_DEFINITION.listed();

/**
 * One change as a parked ask's input keeps it (core `ProjectSettingChange`),
 * read back when the person answers.
 */
const ParkedChange: GenericSchema<unknown, ProjectSettingChange> = variant(
  "kind",
  [
    object({
      account: optional(string()),
      connection: string(),
      kind: literal("grant_connection"),
      service: optional(string()),
    }),
    object({ github: string(), kind: literal("link_repo") }),
    object({
      folder: string(),
      kind: literal("add_place"),
      machine: string(),
      machineId: string(),
    }),
    object({ kind: literal("set_lands"), lands: picklist(PROJECT_LANDS) }),
    object({ kind: literal("set_runs_on"), runsOn: nullable(string()) }),
    object({ kind: literal("rename"), name: string() }),
    object({ dispatch: boolean(), kind: literal("set_dispatch") }),
    object({ kind: literal("set_max_attempts"), maxAttempts: number() }),
    object({ kind: literal("set_review_limit"), reviewLimit: number() }),
    object({
      budget: nullable(
        object({
          minutes: optional(number()),
          turns: optional(number()),
          usd: optional(number()),
        })
      ),
      kind: literal("set_budget"),
    }),
    object({ events: boolean(), kind: literal("set_events") }),
    object({ hearsTasks: boolean(), kind: literal("set_hears_tasks") }),
    object({
      attemptsHearComments: boolean(),
      kind: literal("set_attempts_hear_comments"),
    }),
    object({
      kind: literal("set_outsiders"),
      outsiders: picklist(OUTSIDER_RULES),
    }),
    object({
      account: nullable(string()),
      kind: literal("set_account"),
      name: nullable(string()),
    }),
    object({
      atLimit: picklist(PROJECT_AT_LIMIT),
      kind: literal("set_account_at_limit"),
    }),
    object({
      area: nullable(string()),
      kind: literal("set_area"),
      name: nullable(string()),
    }),
    object({
      kind: literal("set_starting_set"),
      startingSet: nullable(
        object({ servers: array(string()), skills: array(string()) })
      ),
    }),
    object({
      harness: optional(picklist(HARNESSES)),
      kind: literal("set_caw"),
      mode: optional(nullable(picklist(SESSION_CHOSEN_MODES))),
      model: optional(nullable(string())),
    }),
    object({
      account: optional(nullable(string())),
      accountName: optional(nullable(string())),
      harness: optional(nullable(picklist(HARNESSES))),
      kind: literal("set_trigger"),
      mode: optional(nullable(picklist(SESSION_CHOSEN_MODES))),
      model: optional(nullable(string())),
      trigger: picklist(TRIGGER_KINDS),
    }),
    object({
      cron: optional(string()),
      effort: optional(nullable(picklist(EFFORT_LEVELS))),
      harness: optional(nullable(picklist(HARNESSES))),
      kind: literal("set_session_review"),
      model: optional(nullable(string())),
      on: optional(boolean()),
      zone: optional(string()),
    }),
    object({
      account: optional(string()),
      bytes: number(),
      connection: string(),
      files: number(),
      folder: optional(string()),
      kind: literal("create_repo"),
      large: optional(array(object({ bytes: number(), path: string() }))),
      leftOut: array(object({ path: string(), why: string() })),
      madeCommit: optional(string()),
      name: string(),
      private: boolean(),
    }),
  ]
);
/** A parked ask's card: its changes. */
const ParkedChanges = array(ParkedChange);

/** A stored change as the tool takes it: an ask approved after a restart is checked again from it. */
const askedOf = (change: ProjectSettingChange): AskedChange => {
  switch (change.kind) {
    case "grant_connection":
      return { kind: change.kind, connection: change.connection };
    case "link_repo":
      return { kind: change.kind, github: change.github };
    case "add_place":
      return {
        kind: change.kind,
        folder: change.folder,
        machine: change.machineId,
      };
    case "set_lands":
      return { kind: change.kind, lands: change.lands };
    case "set_runs_on":
      return { kind: change.kind, runs_on: change.runsOn };
    case "create_repo":
      return {
        kind: change.kind,
        name: change.name,
        private: change.private,
        ...(change.folder ? { folder: change.folder } : {}),
      };
    case "rename":
      return { kind: change.kind, name: change.name };
    case "set_dispatch":
      return { kind: change.kind, dispatch: change.dispatch };
    case "set_max_attempts":
      return { kind: change.kind, max_attempts: change.maxAttempts };
    case "set_review_limit":
      return { kind: change.kind, review_limit: change.reviewLimit };
    case "set_budget":
      return { kind: change.kind, budget: change.budget };
    case "set_events":
      return { kind: change.kind, events: change.events };
    case "set_hears_tasks":
      return { kind: change.kind, hears_tasks: change.hearsTasks };
    case "set_attempts_hear_comments":
      return {
        kind: change.kind,
        attempts_hear_comments: change.attemptsHearComments,
      };
    case "set_outsiders":
      return { kind: change.kind, outsiders: change.outsiders };
    case "set_account":
      return { kind: change.kind, account: change.account };
    case "set_account_at_limit":
      return { kind: change.kind, at_limit: change.atLimit };
    case "set_area":
      return { kind: change.kind, area: change.area };
    case "set_starting_set":
      return { kind: change.kind, starting_set: change.startingSet };
    case "set_caw":
      return {
        kind: change.kind,
        harness: change.harness,
        model: change.model,
        mode: change.mode,
      };
    case "set_session_review":
      return {
        kind: change.kind,
        on: change.on,
        cron: change.cron,
        zone: change.zone,
        harness: change.harness,
        model: change.model,
        effort: change.effort,
      };
    case "set_trigger":
      return {
        kind: change.kind,
        trigger: change.trigger,
        harness: change.harness,
        model: change.model,
        mode: change.mode,
        account: change.account,
      };
    default:
      return unhandled("project setting", change);
  }
};

/** The changes the dispatch settings write (dispatch.ts `configure`). */
const DISPATCH_KINDS = [
  "set_runs_on",
  "set_dispatch",
  "set_max_attempts",
  "set_review_limit",
  "set_budget",
] as const satisfies readonly ProjectSettingChange["kind"][];
type DispatchSetting = Extract<
  ProjectSettingChange,
  { kind: (typeof DISPATCH_KINDS)[number] }
>;

/** The columns a dispatch change writes, as the dashboard's own change names them. */
const dispatchColumns = (change: DispatchSetting): DispatchChange => {
  switch (change.kind) {
    case "set_runs_on":
      return { runsOn: change.runsOn };
    case "set_dispatch":
      return { dispatch: change.dispatch };
    case "set_max_attempts":
      return { maxAttempts: change.maxAttempts };
    case "set_review_limit":
      return { reviewLimit: change.reviewLimit };
    case "set_budget":
      return { budget: change.budget };
    default:
      return unhandled("dispatch setting", change);
  }
};

/** A dispatch change as asked, its value named, else refused saying which field it takes. */
const dispatchAsked = (
  asked: AskedChange & {
    kind: Exclude<DispatchSetting["kind"], "set_runs_on">;
  }
) => {
  const { needs } = projectSettingsWords;
  switch (asked.kind) {
    case "set_dispatch":
      return asked.dispatch === undefined
        ? problem(400, { code: "dispatch-needed", detail: needs.dispatch })
        : ({
            kind: asked.kind,
            dispatch: asked.dispatch,
          } satisfies DispatchSetting);
    case "set_max_attempts":
      return asked.max_attempts === undefined
        ? problem(400, {
            code: "max-attempts-needed",
            detail: needs.maxAttempts,
          })
        : ({
            kind: asked.kind,
            maxAttempts: asked.max_attempts,
          } satisfies DispatchSetting);
    case "set_review_limit":
      return asked.review_limit === undefined
        ? problem(400, {
            code: "review-limit-needed",
            detail: needs.reviewLimit,
          })
        : ({
            kind: asked.kind,
            reviewLimit: asked.review_limit,
          } satisfies DispatchSetting);
    case "set_budget": {
      if (asked.budget === undefined) {
        return problem(400, { code: "budget", detail: needs.budget });
      }
      const { budget } = asked;
      // Empty clears it, as null does (dispatch.ts `columnsOf`).
      return {
        kind: asked.kind,
        budget: budget && Object.keys(budget).length > 0 ? budget : null,
      } satisfies DispatchSetting;
    }
    default:
      return unhandled("dispatch setting", asked.kind);
  }
};

/** A dispatch change the project has already, refused in its own words. */
const alreadyWords = (change: DispatchSetting): string => {
  const { already } = projectSettingsWords;
  switch (change.kind) {
    case "set_dispatch":
      return already.dispatch(change.dispatch);
    case "set_max_attempts":
      return already.maxAttempts(change.maxAttempts);
    case "set_review_limit":
      return already.reviewLimit(change.reviewLimit);
    case "set_budget":
      return already.budget;
    case "set_runs_on":
      return already.runsOn(change.runsOn);
    default:
      return unhandled("dispatch setting", change);
  }
};

export interface ProjectSettingsDeps {
  /** The fleet's accounts, every provider's. */
  readonly accounts: () => Account[];
  /** The areas, by id or name, and a project put in one (areas.ts). */
  readonly areas: Pick<Areas, "named" | "place"> & {
    /** Every area's name, in its order. */
    readonly names: () => string[];
  };
  /**
   * Records the change as the person's ask in the session that asked (asks.ts):
   * what the call answers; undefined in Full Send, when it applies now.
   */
  readonly ask: (
    actor: InstanceRow,
    input: Record<string, unknown>,
    toolUseId: string | undefined
  ) => Promise<string | undefined>;
  /**
   * Turns the project's Caw on or off, or one switch of the person's writing
   * on tasks, or moves what his chat runs as, as his settings do (caw.ts
   * `configure`): his view, or its refusal.
   */
  readonly caw: (
    projectId: string,
    change:
      | { on: boolean }
      | { hearsTasks: boolean }
      | { attemptsHearComments: boolean }
      | { outsiders: OutsiderRule }
      | {
          harness?: HarnessKind;
          mode?: SessionChosenMode | null;
          model?: string | null;
        }
  ) => unknown;
  /** What the project's Caw runs on (caw-runs-on.ts). */
  readonly cawRunsOn: CawRunsOnOf;
  readonly connections: Pick<Connections, "get" | "list" | "update">;
  readonly db: Pick<
    DbShape,
    "addProjectLink" | "machineFacts" | "project" | "projectByRemote"
  >;
  /**
   * Changes the project's dispatch settings, and reads them with what the
   * dispatcher would do now: the dashboard's own path (dispatch.ts
   * `configure`, `view`).
   */
  readonly dispatch: Pick<Dispatcher, "configure" | "view">;
  /**
   * The project's name, default landing and account,
   * through the person's own edit (project-edit.ts).
   */
  readonly edit: ReturnType<typeof createProjectEdits>["edit"];
  /**
   * Its decision rules and delegate types in effect (decides-file.ts,
   * project-delegate-types.ts): each kind's member and each type, with
   * where it came from.
   */
  readonly inEffect: (project: ProjectRow) => Promise<
    | {
        decides: { kind: string; member: string; from: SettingSource }[];
        types: { name: string; from: SettingSource }[];
      }
    | Extract<
        Awaited<ReturnType<typeof decidesTable>>,
        { readonly "~status": true }
      >
  >;
  /** Whether the session is its project's Caw (caw.ts `isConversation`): the one session `add_place` answers. */
  readonly isCaw: (actor: InstanceRow) => boolean;
  readonly machineName: (machineId: string) => string;
  /** Notes what happened in the project's conversation (caw.ts `noteOwnAct`) when `actor` is that conversation; nothing for another session. */
  readonly note: (actor: InstanceRow, note: ProjectNote) => void;
  /** A folder that exists, connected as the person's Connect existing folder does (project-connect.ts `planAsked`, `connectAsked`). */
  readonly places: {
    readonly connect: (
      projectId: string,
      machineId: string,
      folder: string
    ) => Promise<object | AnyProblem>;
    /** The one online machine `named` names, by its id; throws why there is none (delegation-actions.ts `resolveMachine`). */
    readonly machine: (named: string) => string;
    /** The folder as its machine reads it, or why it cannot be added. */
    readonly plan: (
      projectId: string,
      machineId: string,
      folder: string
    ) => Promise<{ path: string } | AnyProblem>;
  };
  /** A place published to a new GitHub repository (repo-publish.ts). */
  readonly publish: Pick<RepoPublish, "publish" | "read">;
  /** The project's session review, read and set as Project details does (routines.ts `review`, `setReview`). */
  readonly review: {
    readonly read: (projectId: string) => ReviewSetting | AnyProblem;
    readonly set: (
      projectId: string,
      asked: Partial<Omit<ReviewSetting, "taskId">>
    ) => Promise<ReviewSetting | AnyProblem>;
  };
  /**
   * Each kind of trigger's settings in the project, read and written as
   * Caw's settings panel does (trigger-settings.ts).
   */
  readonly triggers: Pick<TriggerSettingsShape, "project" | "setProject">;
  /**
   * Writes the project's `starting-set.md` with `set`, by `author`, or
   * deletes it for null (project-starting-set.ts).
   */
  readonly writeStartingSet: (
    projectId: string,
    set: StartingSet | null,
    author: string
  ) => Promise<unknown>;
}

/** The session review as the settings' read says it: on, its schedule, what its runs run as, its routine's task. */
const reviewRead = (now: ReviewSetting, cawHarness: HarnessKind) => ({
  on: now.on,
  schedule: `${now.cron} (${now.zone})`,
  runs: [
    harnessName(now.harness ?? cawHarness),
    now.model ?? "its harness's default model",
    `${now.effort ?? "default"} effort`,
  ].join(", "),
  task: now.taskId,
});

export const createProjectSettings = ({
  accounts,
  areas,
  ask,
  caw,
  cawRunsOn,
  connections,
  db,
  dispatch,
  edit,
  inEffect,
  isCaw,
  machineName,
  note,
  places,
  publish,
  review,
  triggers,
  writeStartingSet,
}: ProjectSettingsDeps) => {
  /**
   * The caller's own project, and nothing else: its scope already holds
   * (roles.ts `allows`), and `named` must be it, by its id or its name in
   * any case (`cawco-dev` is the project Cawco-Dev).
   */
  const ownProject = (actor: InstanceRow, named?: string) => {
    const project = actor.projectId ? db.project(actor.projectId) : undefined;
    if (!project) {
      return problem(400, {
        code: "project-settings-changes-sessions",
        detail:
          "project_settings changes this session's project, and this session is in none.",
      });
    }
    const asked = named?.trim().toLowerCase();
    if (
      asked &&
      asked !== project.id.toLowerCase() &&
      asked !== project.name.trim().toLowerCase()
    ) {
      return problem(400, {
        code: "not-yours",
        detail: projectSettingsWords.notYours(
          named?.trim() ?? "",
          project.name
        ),
      });
    }
    return project;
  };

  /** The connections the project is not granted yet, by name: what grant_connection takes. */
  const grantable = (project: ProjectRow): string[] =>
    connections
      .list()
      .filter((view) => !view.projects.includes(project.id))
      .map((view) => view.name);

  /** A repository link, checked against the project as it stands. */
  const linkable = (project: ProjectRow, remote: string) => {
    if (project.links.includes(remote)) {
      return problem(400, {
        code: "project-linked-already",
        detail: `This project is linked to ${remote} already.`,
      });
    }
    const other = db.projectByRemote(remote);
    if (other && other.id !== project.id) {
      return problem(400, {
        code: "project-repository",
        detail: `${remote} is the project “${other.name}”'s repository.`,
      });
    }
  };

  /** Where the project's attempts run, checked against the fleet (runs-on.ts); null or empty: any machine. */
  const runsOnChange = (
    project: ProjectRow,
    asked: string | null | undefined
  ) => {
    if (asked === undefined) {
      return problem(400, {
        code: "set-runs-names-runs",
        detail: "set_runs_on names runs_on: apple, linux, a machine, or null.",
      });
    }
    let to: string | null = null;
    if (asked?.trim()) {
      const value = runsOnValue(asked, db.machineFacts());
      if (!("value" in value)) {
        return problem(400, { code: "runs-on-unknown", detail: value.problem });
      }
      to = value.value;
    }
    const change: DispatchSetting = { kind: "set_runs_on", runsOn: to };
    return project.runsOn === to
      ? problem(400, { code: "already-words", detail: alreadyWords(change) })
      : change;
  };

  /**
   * A dispatch setting but where work lands or runs, checked by the
   * dashboard's own rule (dispatch.ts `dispatchProblem`) and refused when it
   * is that already.
   */
  const dispatchSet = (
    project: ProjectRow,
    asked: Parameters<typeof dispatchAsked>[0]
  ) => {
    const change = dispatchAsked(asked);
    if (change instanceof ElysiaStatus) {
      return change;
    }
    const columns = dispatchColumns(change);
    // A budget that does not read is never one a change names again.
    const now = new Map<string, unknown>([
      ["budget", project.budgetUnread ?? budgetOf(project)],
      ["dispatch", project.dispatch],
      ["lands", project.lands],
      ["maxAttempts", project.maxAttempts],
      ["reviewLimit", project.reviewLimit],
      ["runsOn", project.runsOn],
    ]);
    const same = Object.entries(columns).every(([key, value]) =>
      Bun.deepEquals(now.get(key) ?? null, value ?? null)
    );
    const misfit = same ? alreadyWords(change) : dispatchProblem(columns);
    return misfit
      ? problem(400, { code: "dispatch-set-refused", detail: misfit })
      : change;
  };

  /** Caw on or off, refused when he is that already. */
  const eventsSet = (project: ProjectRow, asked: AskedChange) => {
    const on = asked.events;
    if (on === null || on === undefined) {
      return problem(400, {
        code: "events",
        detail: projectSettingsWords.needs.events,
      });
    }
    if (on === project.eventsOn) {
      return problem(400, {
        code: "events",
        detail: projectSettingsWords.already.events(on),
      });
    }
    return { kind: "set_events", events: on } satisfies ProjectSettingChange;
  };

  /** One switch of the person's writing on tasks, refused when it is that already. */
  const writingSet = (
    project: ProjectRow,
    asked: AskedChange & {
      kind: "set_hears_tasks" | "set_attempts_hear_comments";
    }
  ) => {
    const { needs, already } = projectSettingsWords;
    if (asked.kind === "set_hears_tasks") {
      const on = asked.hears_tasks;
      if (on === null || on === undefined) {
        return problem(400, { code: "hears-tasks", detail: needs.hearsTasks });
      }
      if (on === project.hearsTasks) {
        return problem(400, {
          code: "hears-tasks",
          detail: already.hearsTasks(on),
        });
      }
      return {
        kind: asked.kind,
        hearsTasks: on,
      } satisfies ProjectSettingChange;
    }
    const on = asked.attempts_hear_comments;
    if (on === null || on === undefined) {
      return problem(400, {
        code: "attempts-hear-comments",
        detail: needs.attemptsHearComments,
      });
    }
    if (on === project.attemptsHearComments) {
      return problem(400, {
        code: "attempts-hear-comments",
        detail: already.attemptsHearComments(on),
      });
    }
    return {
      kind: asked.kind,
      attemptsHearComments: on,
    } satisfies ProjectSettingChange;
  };

  /** What an outsider's event does, refused when it does that already. */
  const outsidersSet = (project: ProjectRow, asked: AskedChange) => {
    const rule = asked.outsiders;
    if (rule === null || rule === undefined) {
      return problem(400, {
        code: "outsiders",
        detail: projectSettingsWords.needs.outsiders,
      });
    }
    if (rule === project.outsiders) {
      return problem(400, {
        code: "outsiders",
        detail: projectSettingsWords.already.outsiders(rule),
      });
    }
    return {
      kind: "set_outsiders",
      outsiders: rule,
    } satisfies ProjectSettingChange;
  };

  /** An account by its name among the fleet's; null: none. */
  const accountName = (id: string | null): string | null => {
    const all = accounts();
    const account = id ? all.find((one) => one.id === id) : undefined;
    if (!account) {
      return id;
    }
    return accountNameAmong(account, all);
  };

  /** The account its sessions start on, checked as the person's own edit is, refused when it is that already. */
  const accountSet = (project: ProjectRow, asked: AskedChange) => {
    if (asked.account === undefined) {
      return problem(400, {
        code: "account-set-refused",
        detail: projectAccountWords.needs,
      });
    }
    const change = accountChange(project, asked.account, accounts());
    if (change instanceof ElysiaStatus) {
      return change;
    }
    if (!change) {
      return problem(400, {
        code: "already",
        detail: projectAccountWords.already(accountName(project.account)),
      });
    }
    return {
      kind: "set_account",
      account: change.account,
      name: accountName(change.account),
    } satisfies ProjectSettingChange;
  };

  /** What its sessions on its account do at that account's limit, refused when it is that already. */
  const atLimitSet = (project: ProjectRow, asked: AskedChange) => {
    const atLimit = asked.at_limit;
    if (atLimit === null || atLimit === undefined) {
      return problem(400, {
        code: "at-limit-set-refused",
        detail: projectAccountWords.atLimit.needs,
      });
    }
    if (atLimit === project.accountAtLimit) {
      return problem(400, {
        code: "already",
        detail: projectAccountWords.atLimit.already(atLimit),
      });
    }
    return {
      kind: "set_account_at_limit",
      atLimit,
    } satisfies ProjectSettingChange;
  };

  /** The area it is put in, by id or name, or none; refused when it is there already. */
  const areaSet = (project: ProjectRow, asked: AskedChange) => {
    const { area: wanted } = asked;
    if (wanted === undefined) {
      return problem(400, {
        code: "area-set-refused",
        detail: areaWords.needs,
      });
    }
    const area = wanted === null ? null : areas.named(wanted);
    if (area === undefined && wanted !== null) {
      return problem(400, {
        code: "unknown-area",
        detail: areaWords.unknown(wanted, areas.names()),
      });
    }
    const id = area?.id ?? null;
    if (id === project.areaId) {
      return problem(400, {
        code: "already",
        detail: areaWords.already(area?.name ?? null),
      });
    }
    return {
      kind: "set_area",
      area: id,
      name: area?.name ?? null,
    } satisfies ProjectSettingChange;
  };

  /** The set its sessions start with, its names each once; refused when it is that already. */
  const startingSetChange = (project: ProjectRow, asked: AskedChange) => {
    const wanted = asked.starting_set;
    if (wanted === undefined) {
      return problem(400, {
        code: "starting-set-needed",
        detail: projectSettingsWords.needs.startingSet,
      });
    }
    const set = wanted && {
      skills: [...new Set(wanted.skills.map((name) => name.trim()))],
      servers: [...new Set(wanted.servers.map((name) => name.trim()))],
    };
    const misfit = set ? startingSetProblem(set) : undefined;
    if (misfit) {
      return problem(400, {
        code: "starting-set-refused",
        detail: `${misfit}.`,
      });
    }
    const now = projectStartingSet(project.id);
    const same = set ? Bun.deepEquals(now.set, set) : now.text === undefined;
    if (same) {
      return problem(400, {
        code: "already",
        detail: projectSettingsWords.already.startingSet,
      });
    }
    return {
      kind: "set_starting_set",
      startingSet: set,
    } satisfies ProjectSettingChange;
  };

  /**
   * Caw's settings (what his chat and each kind of trigger run as, the
   * project's account and what its sessions do at its limit) change only
   * while the project lets its sessions change them: refused, asked or
   * not, while its switch is off.
   */
  const changesAllowed = (project: ProjectRow) =>
    project.cawChangesSettings
      ? undefined
      : problem(403, {
          code: "caw-settings-read-only",
          detail: projectSettingsWords.changesOff,
        });

  /** What Caw's chat runs as: the harness, model and mode it names. */
  const chatSet = (project: ProjectRow, asked: AskedChange) => {
    const { harness, model, mode } = asked;
    if (
      harness === null ||
      (harness === undefined && model === undefined && mode === undefined)
    ) {
      return problem(400, {
        code: "set-caw-names",
        detail: projectSettingsWords.needs.chat,
      });
    }
    return (
      changesAllowed(project) ??
      ({
        kind: "set_caw",
        ...(harness === undefined ? {} : { harness }),
        ...(model === undefined ? {} : { model: model?.trim() || null }),
        ...(mode === undefined ? {} : { mode }),
      } satisfies ProjectSettingChange)
    );
  };

  /** The session review as asked: the fields it names, at least one. */
  const reviewChange = (asked: AskedChange) => {
    const { on, cron, zone, harness, model, effort } = asked;
    const fields = withoutUndefined({ on, cron, zone, harness, model, effort });
    if (Object.keys(fields).length === 0) {
      return problem(400, {
        code: "set-session-review-names",
        detail: projectSettingsWords.needs.review,
      });
    }
    return {
      kind: "set_session_review",
      ...fields,
      ...(model === undefined ? {} : { model: model?.trim() || null }),
    } satisfies ProjectSettingChange;
  };

  /** A trigger kind's account as asked, by id with its name; null hands it back; left out, nothing. */
  const triggerAccount = (asked: string | null | undefined) => {
    if (asked === undefined) {
      return {};
    }
    const raw = asked?.trim() ?? "";
    if (!raw) {
      return { account: null, accountName: null };
    }
    const all = accounts();
    const one = oneAccountAsked(all, raw);
    return one instanceof ElysiaStatus
      ? one
      : { account: one.id, accountName: accountNameAmong(one, all) };
  };

  /** What one kind of trigger runs as: the fields it names, its account resolved among the fleet's. */
  const triggerSet = (project: ProjectRow, asked: AskedChange) => {
    const { trigger, harness, model, mode, account } = asked;
    if (
      trigger === undefined ||
      (harness === undefined &&
        model === undefined &&
        mode === undefined &&
        account === undefined)
    ) {
      return problem(400, {
        code: "set-trigger-names",
        detail: projectSettingsWords.needs.trigger,
      });
    }
    const off = changesAllowed(project);
    if (off) {
      return off;
    }
    const named = triggerAccount(account);
    if (named instanceof ElysiaStatus) {
      return named;
    }
    return {
      kind: "set_trigger",
      trigger,
      ...(harness === undefined ? {} : { harness }),
      ...(model === undefined ? {} : { model: model?.trim() || null }),
      ...(mode === undefined ? {} : { mode }),
      ...named,
    } satisfies ProjectSettingChange;
  };

  /** One asked change, checked against the project as it stands, as the hub stores it. */
  const grantChange = (project: ProjectRow, asked: AskedChange) => {
    const name = asked.connection?.trim();
    if (!name) {
      return problem(400, {
        code: "grant-connection-names-connection",
        detail: "grant_connection names the connection.",
      });
    }
    let view: ReturnType<Connections["get"]>;
    try {
      view = connections.get(name);
    } catch {
      return problem(400, {
        code: "no-connection",
        detail: projectSettingsWords.noConnection(name, grantable(project)),
      });
    }
    if (view.projects.includes(project.id)) {
      return problem(400, {
        code: "granted-project-already",
        detail: `${name} is granted to this project already.`,
      });
    }
    return {
      kind: "grant_connection",
      connection: name,
      service: view.service,
      account: view.account,
    } satisfies ProjectSettingChange;
  };

  const linkChange = (project: ProjectRow, asked: AskedChange) => {
    const named = asked.github?.trim() ?? "";
    const link = GITHUB_REPO.test(named)
      ? normaliseRemote(`https://github.com/${named}`)
      : null;
    if (!link) {
      return problem(400, {
        code: "link-repo-takes-github",
        detail: "link_repo takes the GitHub repository as owner/name.",
      });
    }
    const github = link.slice("github.com/".length);
    const refused = linkable(project, link);
    if (refused instanceof ElysiaStatus) {
      return refused;
    }
    return { kind: "link_repo", github } satisfies ProjectSettingChange;
  };

  /**
   * `add_place` is its project's Caw's alone: refused to any other session.
   * Held as the call is made, not as each change is checked: an approved ask
   * is checked again then, and that yes is the person's own.
   */
  const placeAllowed = (actor: InstanceRow, asked: AskedChange[]) =>
    asked.some((one) => one.kind === "add_place") && !isCaw(actor)
      ? problem(403, {
          code: "add-place-caw-alone",
          detail: projectSettingsWords.placeNotYours,
        })
      : undefined;

  /** The folder to add, read on its machine as the person's connect reads it; refused with why it cannot be added. */
  const placeChange = async (project: ProjectRow, asked: AskedChange) => {
    const folder = asked.folder?.trim();
    const named = asked.machine?.trim();
    if (!(folder && named)) {
      return problem(400, {
        code: "add-place-names-folder",
        detail: projectSettingsWords.needs.place,
      });
    }
    let machineId: string;
    try {
      machineId = places.machine(named);
    } catch (error) {
      return problem(409, {
        code: "add-place-machine",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    const planned = await places.plan(project.id, machineId, folder);
    if (isProblem(planned)) {
      return placeRefused(planned);
    }
    const { path } = planned;
    const machine = machineName(machineId);
    if (
      project.places.some(
        (place) =>
          place.kind === "checkout" &&
          place.machineId === machineId &&
          place.path === path
      )
    ) {
      return problem(409, {
        code: "already",
        detail: projectSettingsWords.already.place(path, machine),
      });
    }
    return {
      kind: "add_place",
      folder: path,
      machine,
      machineId,
    } satisfies ProjectSettingChange;
  };

  const checked = async (project: ProjectRow, asked: AskedChange) => {
    switch (asked.kind) {
      case "grant_connection":
        return grantChange(project, asked);
      case "link_repo":
        return linkChange(project, asked);
      case "add_place":
        return await placeChange(project, asked);
      case "create_repo":
        return await publish.read(project, asked);
      case "set_runs_on":
        return runsOnChange(project, asked.runs_on);
      case "rename":
        return renamed(project, asked);
      case "set_dispatch":
      case "set_max_attempts":
      case "set_review_limit":
      case "set_budget":
        return dispatchSet(project, { ...asked, kind: asked.kind });
      case "set_events":
        return eventsSet(project, asked);
      case "set_hears_tasks":
      case "set_attempts_hear_comments":
        return writingSet(project, { ...asked, kind: asked.kind });
      case "set_outsiders":
        return outsidersSet(project, asked);
      case "set_account":
        return changesAllowed(project) ?? accountSet(project, asked);
      case "set_account_at_limit":
        return changesAllowed(project) ?? atLimitSet(project, asked);
      case "set_area":
        return areaSet(project, asked);
      case "set_starting_set":
        return startingSetChange(project, asked);
      case "set_caw":
        return chatSet(project, asked);
      case "set_trigger":
        return triggerSet(project, asked);
      case "set_session_review":
        return reviewChange(asked);
      case "set_lands":
        break;
      default:
        return unhandled("project setting", asked.kind);
    }
    const to = asked.lands;
    if (to === null || to === undefined) {
      return problem(400, {
        code: "set-lands-names-main",
        detail: "set_lands names main, branch or pr.",
      });
    }
    if (project.lands === to) {
      return problem(400, {
        code: "projects-work-lands-already",
        detail: `This project's work lands on ${to} already.`,
      });
    }
    return { kind: "set_lands", lands: to } satisfies ProjectSettingChange;
  };

  /** Every change checked, else the first refusal; two changes of one kind to one thing are refused. */
  const checkAll = async (project: ProjectRow, asked: AskedChange[]) => {
    const kinds = new Set(
      asked.map(
        (one) =>
          `${one.kind}:${one.connection ?? ""}:${one.trigger ?? ""}:${one.machine ?? ""}:${one.folder ?? ""}`
      )
    );
    if (kinds.size !== asked.length) {
      return problem(400, {
        code: "name-each-change-once",
        detail: "Name each change once.",
      });
    }
    const out: ProjectSettingChange[] = [];
    for (const one of asked) {
      const answered = await checked(project, one);
      if (answered instanceof ElysiaStatus) {
        return answered;
      }
      out.push(answered);
    }
    return out;
  };

  /** Applies one checked change through its setting's own code path; answers what the note says of it. */
  /** A change of the project's own fields (project-edit.ts), made: its note, or its refusal. */
  const editSaid = async (
    change: ProjectSettingChange,
    projectId: string,
    asked: Parameters<typeof edit>[1]
  ) => {
    const edited = await edit(projectId, asked);
    return edited instanceof ElysiaStatus
      ? edited
      : [projectSettingWords(change)];
  };

  /**
   * A publish applied: the repository made and linked, as its repository's
   * copy. What it says names each file the place's first commit left out
   * for its size, so the session that asked knows of them.
   */
  const created = async (
    project: ProjectRow,
    change: Extract<ProjectSettingChange, { kind: "create_repo" }>
  ) => {
    const published = await publish.publish(project, change);
    if (published instanceof ElysiaStatus) {
      return published;
    }
    const { full, from } = published;
    const refused = linkable(project, `github.com/${full}`);
    if (refused instanceof ElysiaStatus) {
      return refused;
    }
    db.addProjectLink(project.id, `github.com/${full}`, hubRepoSegment(from));
    return [
      projectSettingWords(change),
      projectSettingWords({ kind: "link_repo", github: full }),
      ...(change.large?.length
        ? [projectSettingsWords.leftForSize(change.large)]
        : []),
    ] satisfies string[];
  };

  /** What Caw's chat or a kind of trigger runs as, changed through the panel's own writes: its note, or its refusal. */
  const runsAsSet = (
    projectId: string,
    change: Extract<ProjectSettingChange, { kind: "set_caw" | "set_trigger" }>
  ) => {
    const { harness, mode, model } = change;
    const fields = {
      ...(mode === undefined ? {} : { mode }),
      ...(model === undefined ? {} : { model }),
    };
    const answered =
      change.kind === "set_caw"
        ? caw(projectId, { ...fields, ...(harness ? { harness } : {}) })
        : triggers.setProject(projectId, change.trigger, {
            ...fields,
            ...(harness === undefined ? {} : { harness }),
            ...(change.account === undefined
              ? {}
              : { account: change.account }),
          });
    return answered instanceof ElysiaStatus
      ? answered
      : [projectSettingWords(change)];
  };

  const applyOne = async (
    project: ProjectRow,
    change: ProjectSettingChange,
    /** Who its file's commit is by. */
    author: string
  ) => {
    switch (change.kind) {
      case "grant_connection": {
        const view = connections.get(change.connection);
        await connections.update(change.connection, {
          projects: [...view.projects, project.id],
        });
        break;
      }
      case "link_repo":
        db.addProjectLink(project.id, `github.com/${change.github}`);
        break;
      case "add_place": {
        const placed = await places.connect(
          project.id,
          change.machineId,
          change.folder
        );
        if (isProblem(placed)) {
          return placeRefused(placed);
        }
        break;
      }
      case "rename":
        return await editSaid(change, project.id, { name: change.name });
      case "create_repo":
        return await created(project, change);
      case "set_runs_on":
      case "set_dispatch":
      case "set_max_attempts":
      case "set_review_limit":
      case "set_budget": {
        const configured = await dispatch.configure(
          project.id,
          dispatchColumns(change)
        );
        if (configured instanceof ElysiaStatus) {
          return configured;
        }
        break;
      }
      case "set_events":
        caw(project.id, { on: change.events });
        break;
      case "set_hears_tasks":
        caw(project.id, { hearsTasks: change.hearsTasks });
        break;
      case "set_attempts_hear_comments":
        caw(project.id, { attemptsHearComments: change.attemptsHearComments });
        break;
      case "set_outsiders":
        caw(project.id, { outsiders: change.outsiders });
        break;
      case "set_account": {
        const answered = await edit(project.id, {
          account: change.account,
        });
        if (answered instanceof ElysiaStatus) {
          return answered;
        }
        const { conversation } = answered;
        return [
          projectSettingWords(change),
          ...(conversation
            ? [projectAccountWords.conversation(conversation)]
            : []),
        ] satisfies string[];
      }
      case "set_account_at_limit":
        return await editSaid(change, project.id, {
          accountAtLimit: change.atLimit,
        });
      case "set_area": {
        const placed = await areas.place(project.id, change.area);
        return placed instanceof ElysiaStatus
          ? placed
          : [projectSettingWords(change), ...placed.said];
      }
      case "set_starting_set":
        await writeStartingSet(project.id, change.startingSet, author);
        break;
      case "set_caw":
      case "set_trigger":
        return runsAsSet(project.id, change);
      case "set_session_review": {
        const { kind: _kind, ...fields } = change;
        const set = await review.set(project.id, fields);
        return isProblem(set)
          ? problem(409, {
              code: "set-session-review-refused",
              detail: set.response.detail,
            })
          : [projectSettingWords(change)];
      }
      case "set_lands":
        return await editSaid(change, project.id, { lands: change.lands });
      default:
        unhandled("project setting", change);
    }
    return [projectSettingWords(change)] satisfies string[];
  };

  /** Applies checked changes, each before the next. */
  const apply = async (
    project: ProjectRow,
    changes: ProjectSettingChange[],
    author: string
  ) => {
    const said: string[] = [];
    for (const change of changes) {
      const answered2 = await applyOne(project, change, author);
      if (answered2 instanceof ElysiaStatus) {
        return answered2;
      }
      said.push(...answered2);
    }
    console.log(`[project-settings] ${project.name}: ${said.join("; ")}`);
    return said;
  };

  const reasonOf = (raw: string | undefined) => {
    const reason = raw?.trim();
    if (!reason) {
      return problem(400, {
        code: "say-why-one-sentence",
        detail: "Say why, in one sentence.",
      });
    }
    return reason;
  };

  /** What the note says of it: each change, what a publish took and left out, then why. */
  const noteBody = (
    lines: string[],
    changes: ProjectSettingChange[],
    reason: string
  ) => {
    const published = changes.flatMap((one) =>
      one.kind === "create_repo" ? [publishedWords(one)] : []
    );
    return `${lines.map((line) => `- ${line}`).join("\n")}${
      published.length > 0 ? `\n\n${published.join("\n")}` : ""
    }${reason ? `\n\nWhy: ${reason}` : ""}`;
  };

  /**
   * Asked and approved: checked again against the project as it is now,
   * then applied. A publish keeps what its card said it left out: the
   * place's first commit was made as the card was, so a read now finds
   * nothing left to leave out.
   */
  const approved = async (
    actor: InstanceRow,
    asked: AskedChange[],
    reason: string,
    card: readonly ProjectSettingChange[]
  ) => {
    const fresh = ownProject(actor);
    if (fresh instanceof ElysiaStatus) {
      return fresh;
    }
    const shown = card.find((one) => one.kind === "create_repo");
    const answered3 = await checkAll(fresh, asked);
    if (answered3 instanceof ElysiaStatus) {
      return answered3;
    }
    const changes = answered3.map((one) =>
      one.kind === "create_repo" && shown?.kind === "create_repo"
        ? {
            ...one,
            leftOut: shown.leftOut,
            ...(shown.large ? { large: shown.large } : {}),
          }
        : one
    );
    // Approved: the person's own change.
    const said = await apply(fresh, changes, "you");
    if (said instanceof ElysiaStatus) {
      return said;
    }
    note(actor, {
      title: "You approved a project setting",
      body: noteBody(said, changes, reason),
      event: { kind: "project", what: "settings-approved", name: fresh.name },
    });
    return said;
  };

  /** The project's settings as they stand, and what dispatch would do now. */
  const read = async (project: ProjectRow) => {
    const now = await dispatch.view(project.id);
    if (now instanceof ElysiaStatus) {
      return now;
    }
    const area = project.areaId
      ? (areas.named(project.areaId)?.name ?? null)
      : null;
    const from = (source: SettingSource) => areaWords.source(source, area);
    const { cap, cawMode, onCap } = project.inEffect;
    const folder = await inEffect(project);
    const own = projectStartingSet(project.id);
    if (folder instanceof ElysiaStatus) {
      return folder;
    }
    const kinds = triggers.project(project.id);
    if (kinds instanceof ElysiaStatus) {
      return kinds;
    }
    const modelText = (model: string | null) =>
      model ?? "its harness's default model";
    const reviewNow = review.read(project.id);
    if (isProblem(reviewNow)) {
      return reviewNow;
    }
    const runs = cawRunsOn(project);
    return projectSettingsWords.read({
      name: project.name,
      area,
      account: accountName(project.inEffect.account.value),
      accountAtLimit: project.inEffect.accountAtLimit.value,
      accountFrom: from(project.inEffect.account.from),
      cawMode: {
        value: cawMode.value ?? "the mode last chosen on its machine",
        from: from(cawMode.from),
      },
      cap: {
        value: cap.value ? `$${cap.value.usd} a ${cap.value.period}` : "none",
        from: from(cap.from),
      },
      onCap: { value: onCap.value, from: from(onCap.from) },
      decides: folder.decides.map(
        (one) => `${one.kind}: ${one.member} (${from(one.from)})`
      ),
      types: folder.types.map((one) => `${one.name} (${from(one.from)})`),
      changesSettings: project.cawChangesSettings,
      review: reviewRead(reviewNow, runs.harness),
      chat: {
        harness: harnessName(runs.harness),
        model: modelText(runs.model),
        mode: cawMode.value
          ? spawnWords.modes[cawMode.value]
          : "the mode last chosen on its machine",
      },
      triggers: TRIGGER_KINDS.map((kind) => {
        const set = kinds.kinds[kind].inEffect;
        return {
          kind,
          harness: {
            value: harnessName(set.harness.value),
            from: set.harness.from,
          },
          model: { value: modelText(set.model.value), from: set.model.from },
          mode: {
            value: spawnWords.modes[set.mode.value],
            from: set.mode.from,
          },
          account: {
            value: accountName(set.account.value) ?? "the fleet's routing",
            from: set.account.from,
          },
        };
      }),
      events: project.eventsOn,
      hearsTasks: project.hearsTasks,
      attemptsHearComments: project.attemptsHearComments,
      outsiders: project.outsiders,
      dispatch: now.dispatch,
      maxAttempts: now.maxAttempts,
      reviewLimit: now.reviewLimit,
      budget: now.budget,
      lands: now.lands,
      runsOn: now.runsOn,
      startingSet:
        own.set ?? (own.problems ? { problems: own.problems } : null),
      links: project.links,
      places: project.places.flatMap((place) =>
        place.kind === "checkout"
          ? [`${place.path} on ${machineName(place.machineId)}`]
          : []
      ),
      connections: connections.list().flatMap((view) => {
        if (view.projects.includes(project.id)) {
          return [`${view.name} (${from("project")})`];
        }
        return project.areaId && view.areas.includes(project.areaId)
          ? [`${view.name} (${from("area")})`]
          : [];
      }),
      live: now.live,
      reviewing: now.review,
      paused: now.paused,
      frontier: now.frontier,
      held: now.held,
    });
  };

  /** The call: a read with no changes; else checked, then applied at once, or asked about first; answers what was done. */
  const changeSettings = async (
    actor: InstanceRow,
    input: z.infer<typeof definition>,
    toolUseId: string | undefined
  ) => {
    const project = ownProject(actor, input.project);
    if (project instanceof ElysiaStatus) {
      return project;
    }
    if (!input.changes) {
      return await read(project);
    }
    const off = placeAllowed(actor, input.changes);
    if (off) {
      return off;
    }
    const reason = reasonOf(input.reason);
    if (reason instanceof ElysiaStatus) {
      return reason;
    }
    const changes = await checkAll(project, input.changes);
    if (changes instanceof ElysiaStatus) {
      return changes;
    }
    // Creating a remote and pushing reach outside: always the person's.
    const asking =
      input.ask === true || changes.some((one) => one.kind === "create_repo");
    if (!asking) {
      const said = await apply(project, changes, boardTitle(actor));
      if (said instanceof ElysiaStatus) {
        return said;
      }
      note(actor, {
        title: `${boardTitle(actor)} changed this project's settings`,
        body: noteBody(said, changes, reason),
        event: {
          kind: "project",
          what: "settings-changed",
          name: project.name,
        },
      });
      return `Applied: ${said.join("; ")}.`;
    }
    const recorded = await ask(
      actor,
      { changes, reason, project: project.name },
      toolUseId
    );
    if (recorded !== undefined) {
      return recorded;
    }
    const said = await approved(actor, input.changes, reason, changes);
    if (said instanceof ElysiaStatus) {
      return said;
    }
    return `The person approved it, and it applied: ${said.join("; ")}.`;
  };

  /** `project_settings`, bound to the calling session and its call; with none, its listing. */
  const definitionFor = (actor: InstanceRow | undefined, toolUseId?: string) =>
    PROJECT_SETTINGS_DEFINITION.run((input) => {
      if (!actor) {
        return Promise.reject(new Error("Discovery cannot execute tools"));
      }
      return changeSettings(actor, input, toolUseId);
    });

  /** The card's changes, as the ask's input holds them, checked then; undefined when they do not read as changes. */
  const cardOf = (
    input: Record<string, unknown>
  ): ProjectSettingChange[] | undefined => {
    const parked = safeParse(ParkedChanges, input.changes);
    return parked.success ? parked.output : undefined;
  };

  /** The asker's own words on why, as the ask's input holds them. */
  const reasonIn = (input: Record<string, unknown>): string =>
    typeof input.reason === "string" ? input.reason : "";

  /** An approved ask (asks.ts `carryOut`): applied for its asker now. */
  const runApproved = async (
    actor: InstanceRow,
    input: Record<string, unknown>
  ) => {
    // The ask's input carries the card's changes, as checked then: each
    // is checked again as the tool takes it.
    const card = cardOf(input);
    if (!card) {
      return problem(422, {
        code: "project-settings-unread",
        detail:
          "The approved changes no longer read, so nothing changed. If they are still wanted, ask again.",
      });
    }
    const said = await approved(
      actor,
      card.map(askedOf),
      reasonIn(input),
      card
    );
    if (said instanceof ElysiaStatus) {
      return said;
    }
    return `Applied: ${said.join("; ")}.`;
  };

  /** A declined ask (asks.ts `carryOut`): nothing applied; noted in the project's conversation when it asked. */
  const runDeclined = (
    actor: InstanceRow,
    input: Record<string, unknown>
  ): void => {
    const card = cardOf(input);
    if (!card) {
      console.warn(
        `[project-settings] a declined ask of ${actor.id} names changes that do not read: nothing noted`
      );
      return;
    }
    note(actor, {
      title: "You declined a project setting",
      body: noteBody(card.map(projectSettingWords), card, reasonIn(input)),
      event: {
        kind: "project",
        what: "settings-declined",
        name: typeof input.project === "string" ? input.project : "",
      },
    });
  };

  return {
    tool: definitionFor,
    runApproved,
    runDeclined,
    definition: projectSettingsListed,
  };
};

export type ProjectSettings = ReturnType<typeof createProjectSettings>;
