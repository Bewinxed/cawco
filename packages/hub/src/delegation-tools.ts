import type { ArtifactPickAsked } from "@cawco/core/artifact-kinds";
import { AWAY_NOTE_TOOL } from "@cawco/core/away-note";
import { DECIDES_RULE, type Kind } from "@cawco/core/decides";
import {
  DEFAULT_DELEGATE_TYPE,
  type MayStart,
  spawningToolAllowed,
  startableTypes,
  startsAny,
} from "@cawco/core/delegate-types";
import type { MachineWriteOp } from "@cawco/core/git-post";
import {
  descriptorOf,
  HARNESSES,
  type HarnessKind,
} from "@cawco/core/harness/kinds";
import { SESSION_CHOSEN_MODES } from "@cawco/core/harness/modes";
import {
  DEFAULT_IMAGE_PROVIDER,
  IMAGE_GENERATION_DESCRIPTION,
  IMAGE_PROVIDER_MODELS,
  IMAGE_PROVIDERS,
  IMAGE_QUALITIES,
  MAX_REFERENCE_IMAGES,
} from "@cawco/core/image-generation";
import { LANDS_MODES } from "@cawco/core/injected";
import { NAMED_KINDS } from "@cawco/core/linked";
import { NO_REPLY_OWED, NO_REPLY_TOOL } from "@cawco/core/no-reply";
import { REACH_RIGHTS } from "@cawco/core/reach-rights";
import { REFERENCE_GUIDANCE } from "@cawco/core/references";
import { awayNoteWords } from "@cawco/core/words/away-note";
import { changingLines } from "@cawco/core/words/changing-lines";
import { kindsLine } from "@cawco/core/words/decides-lines";
import { reachWords } from "@cawco/core/words/reach";
import { type TypeChoice, workWords } from "@cawco/core/words/work";
import { ElysiaStatus, problem } from "elysia";
import { z } from "zod";
import {
  artifactAsk,
  artifactBrowse,
  artifactCreate,
  artifactDelete,
  artifactList,
  artifactPromote,
  artifactRead,
  artifactShow,
  artifactUpdate,
  commentRead,
  commentReply,
  commentResolve,
  designMap,
  questionClose,
  recordPick,
  settle,
} from "./artifacts/tools";
import { namesAsk } from "./ask-closes";
import type {
  HandoffActions,
  HandoffDeps,
  ItemEnd,
} from "./delegation-actions";
import { decodeCursor } from "./find";
import { handedInputsListed } from "./handed-input";
import { cardNamed } from "./handles";
import { type Presenter, sentence, toolOn } from "./mcp-tool";
import {
  artifactAskedWords,
  artifactBrowsedWords,
  artifactCreatedDetailed,
  artifactCreatedWords,
  artifactListWords,
  artifactPromotedWords,
  artifactReadDetailed,
  artifactReadWords,
  artifactRemovedWords,
  artifactShownWords,
  artifactUpdatedDetailed,
  artifactUpdatedWords,
  citedWords,
  commentReadWords,
  commentRepliedWords,
  commentResolvedWords,
  designMapWords,
  questionClosedWords,
  settledWords,
  type Updated,
} from "./presenters/artifacts";
import {
  delegateListWords,
  delegateTypesWords,
  delegateWords,
  imageWords,
  sessionListWords,
  startedWords,
  tookOverWords,
} from "./presenters/sessions";
import type { AnyProblem } from "./refusal";
import {
  SESSION_LIST_LIMIT,
  SESSION_LIST_MAX,
  SESSION_ROLES,
  SESSION_SORTS,
} from "./session-list";
import {
  budgetParameter,
  groupParameter,
  ownsParameter,
  type TaskTool,
} from "./task-tools";
import { SESSION_TITLE_DESCRIPTION } from "./work-items";

/**
 * A tool whose answer the hub wrote already in the form asked for
 * (`open_items`, concise or detailed): it is given as written, and the
 * tool takes `response_format` (mcp-tool.ts lists it for any presenter but
 * {@link sentence}).
 */
const verbatim: Presenter<string, unknown> = (text) => text;

/** The name the caller gives a session it starts or delegates to; never cut from the brief. */
const sessionTitle = () =>
  z.string().trim().min(1).describe(SESSION_TITLE_DESCRIPTION);

const ISO_TIME =
  "an ISO date or datetime, like 2026-10-20 or 2026-10-20T14:00Z";
/** A day, as `find` and `list_sessions` take `since`. */
const DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** A card's link or `<page>#<card>` (handles.ts `cardNamed`) read as its page and its card; thrown in words when it names no card. */
const pageCard = (ref: string): [string, string] => {
  const named = cardNamed(ref);
  if (!named) {
    throw new Error(
      `“${ref}” names no card: write <page>#<card>, or the card's link.`
    );
  }
  return [named.artifact, named.card];
};

/** `list_sessions`'s `since`: its day's first ms in UTC, or the refusal with one call that works. */
const dayStart = (day: string): number => {
  const at = DAY.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(at)) {
    throw new Error(
      `since is "${day}": give a day as YYYY-MM-DD. Example: {"stopped": "limit", "since": "2026-11-05"}`
    );
  }
  return at;
};

/**
 * `list_sessions`, for the question an orchestrator asks of the fleet:
 * which sessions stopped (at a usage limit above all), whose, and in what
 * order they were touched. Told apart from `delegate_list` (the caller's
 * own delegates' work) and `find` (words said).
 */
const LIST_SESSIONS_DESCRIPTION =
  "Sessions on every machine, each with its state, stop reason, account, resume time and last activity, then the machines online. " +
  "Use it to find the session that owns some work or the ones stopped at a usage limit; your own delegates' work is delegate_list's, and what was said is find's.";

/** An ISO time opens on its date; `Date.parse` alone takes "Oct 20" too. */
const ISO_DATE_FIRST = /^\d{4}-\d{2}-\d{2}/u;

/** A bound of `delegate_list`'s window: an ISO date or datetime the hub's clock reads. */
const isoTime = () =>
  z
    .string()
    .refine(
      (text) => ISO_DATE_FIRST.test(text) && !Number.isNaN(Date.parse(text)),
      { error: `Give ${ISO_TIME}.` }
    )
    .optional();

/** The account a session runs on, for `delegate` and `start_session`. */
const accountParameter = () =>
  z
    .string()
    .optional()
    .describe(
      "The account the session runs on, by its label, email or id. Name one only when the user asks for that account; omitted, the hub places it by the fleet's routing."
    );

/** What `git_post` opens: an issue, a pull or merge request, or a comment. */
const GIT_POST_KINDS = ["issue", "pull_request", "comment"] as const;
/** What a comment's `number` names. */
const GIT_POST_ON = ["issue", "pull_request"] as const;

/** `git_post`'s arguments as the one write they name, or a refusal saying what the kind needs. */
const forgeWriteOf = (asked: {
  base?: string;
  body: string;
  head?: string;
  kind: (typeof GIT_POST_KINDS)[number];
  number?: number;
  on?: (typeof GIT_POST_ON)[number];
  title?: string;
}): MachineWriteOp => {
  const { kind, body, title, head, base, number } = asked;
  if (kind === "issue" && title) {
    return { op: "issue.create", title, body };
  }
  if (kind === "pull_request" && title && head && base) {
    return { op: "change-request.open", title, body, head, base };
  }
  if (kind === "comment" && number && body.trim()) {
    return {
      op: "comment.create",
      body,
      on: {
        kind: asked.on === "pull_request" ? "pr" : "issue",
        key: String(number),
      },
    };
  }
  throw new Error(
    {
      issue: "An issue needs its title.",
      pull_request:
        "A pull or merge request needs its title, head (the pushed branch) and base.",
      comment:
        "A comment needs its body and the number of the issue or pull request it is on.",
    }[kind]
  );
};

/**
 * What `finish_item` says, the one place a report's content is told: the
 * report is all the parent reads; the commits are the evidence, so it holds
 * the work's loose ends and nothing else (the owner's rule, 2026-11-15); and
 * what the hub does with the work, the session's own work item's landing
 * (`lands`), so a delegate is never told the hub pushes to the base branch
 * when it does not; a host-scope item hands in its report and its
 * `$TMPDIR/outputs/`.
 */
const finishItemDescription = (lands: ItemEnd = "main"): string => {
  const report =
    "Your work item's report, with what the work made, which ends the item";
  const committed =
    " Use it once your work is committed and the checks your project's instructions name pass, or with `blocked` when something outside your control stops the work.";
  const done =
    " Use it once the work is done, or with `blocked` when something outside your control stops it.";
  switch (lands) {
    case "host":
      return `${report}; nothing is landed, as you ran on the machine itself.${done}`;
    case "folder":
      return `${report}; what you changed is then written into the folder you work on.${done}`;
    case "branch":
      return `${report}; the hub then pushes your branch to origin, not to the base branch.${committed}`;
    case "pr":
      return `${report}; the hub then pushes your branch and opens a pull request against the base branch, or updates the open one.${committed}`;
    case "none":
      return `${report}; nothing is pushed.${done}`;
    case "main":
      return `${report}; the hub then rebases your commits onto the base branch and pushes them.${committed}`;
  }
};

/**
 * `finish_item`'s `summary`, the one place a report's content is told: the
 * report is all the parent reads; the commits are the evidence, so it holds
 * the work's loose ends and nothing else (the owner's rule, 2026-11-15);
 * what else the work made is in `artifacts` and `links`, and an item that
 * lands nothing gives its answer in brief beside it.
 */
const summaryDescription = (lands: ItemEnd = "main"): string => {
  // Prompting Claude Fable 5.2, "Make reports easy to follow": the parent
  // reads the report having seen none of the work behind it.
  const alone =
    "All your parent reads; chat messages reach no one. Write it for a reader who saw none of your tool calls or files: key points first, in plain full sentences, no term you coined during the work.";
  const ends =
    "the work's loose ends: each caveat, what is left undone, each defect found, what your boundary could not run. With none, one line saying so";
  switch (lands) {
    case "folder":
    case "host":
      return `${alone} It carries the findings and changes whole, then ${ends}.`;
    case "none":
      return `${alone} It gives the answer in brief, what you made holding it whole, then ${ends}.`;
    case "branch":
    case "pr":
    case "main":
      return `${alone} Your commits are the evidence, so it holds ${ends}.`;
  }
};

const REPLACE = z
  .array(z.string())
  .optional()
  .describe(
    "After a landing was held off by files that changed in the folder too: the paths, as it named them, where your version takes the folder's place. The folder's is saved in a carry first."
  );

interface ReplaceField {
  replace: typeof REPLACE;
}

/** `finish_item`'s `replace`, a folder item's alone, and the shared discovery's, which lists every session's: where it isn't listed, a call has none, as one that leaves it out. */
const replaceField = (lands: ItemEnd | undefined): ReplaceField =>
  lands === "folder" || lands === undefined
    ? { replace: REPLACE }
    : ({} as ReplaceField);

/** Who messages without the message right's rule (reach.ts `message`, way `person`): a session that answers to the person, not to a parent. */
const SESSION_MESSAGES_ALL =
  "A session with no work item, as the person's own, messages every one.";

/** How a tool's parameter names a session: every form handles.ts reads. */
const SESSION_NAMED = "its handle, id, directory or cawco: link";

/** How `handoff`'s target names a session by the work it does (places.ts `sessionNamed`). */
const WORK_REACHES =
  "a workspace, work item or artifact by its handle, id or cawco: link, reaching the session working there";

/**
 * `handoff`'s description: a session that may start delegates is told how
 * one is guided and reopened; a leaf that starts none, which has no
 * delegate of its own, is told what it does have, its parent and the
 * sessions that own work. How the message reaches its target is said by
 * the answer, and a cold target's refusal says how to deliver it anyway
 * (delegation-actions.ts).
 */
const handoffDescription = (startsNone: boolean): string =>
  startsNone
    ? `Messages to another session: your parent, or a session that owns work you found something in. Use it to ask your parent while you work, or to tell a session what you found in its work. ${reachWords.messages}`
    : `Messages to another session: your delegate, while it works or after it reported, or a session that already owns the work. Use it to guide or reopen a delegate, or to brief a running session on its own work; new standalone work goes to delegate. ${reachWords.messages} ${SESSION_MESSAGES_ALL}`;

/** `handoff`'s target and message, every session's; a delegate's reopening is said to a session that has delegates. */
const handoffShape = (startsNone: boolean) => ({
  target: z
    .string()
    .describe(
      startsNone
        ? `The session: ${SESSION_NAMED} (cockpit#5a167bde), or its title; or ${WORK_REACHES}.`
        : `The session: ${SESSION_NAMED} (cockpit#5a167bde), or its title; or ${WORK_REACHES}. A delegate that reported reopens its item in the same session.`
    ),
  message: z
    .string()
    .describe(
      "For an engineer who cannot see your conversation: what you found, where, and the ask."
    ),
});

/**
 * `inputs` of delegate and handoff (hub handed-input.ts): a path to a file
 * or a folder on the caller's machine, or what the hub holds by name,
 * landing in the receiver's inputs folder (its `$TMPDIR/inputs/`, or a
 * session with no work item's own, work-items.ts `handOff`), a folder
 * and an item's assets as their trees. Listed open and small
 * ({@link handedInputsListed}); the hub checks each entry strictly
 * (work-items.ts `readInputs`).
 */
const inputsParameter = () =>
  handedInputsListed
    .optional()
    .describe(
      "Files for its inputs folder: absolute paths to files or folders on your machine; what the hub holds, as {report|assets|artifact|pins|find|attachment: its handle, id or cawco: link}; text files of work you see, as {files: paths from its root, at: a session, workspace, work item or artifact, by its handle, id or cawco: link}; or {text, name} or {blob: base64, name}."
    );

/** `handoff`'s call: the message, with files for the receiver's inputs folder. */
const handed =
  (actions: HandoffActions) =>
  ({
    target,
    message,
    inputs,
  }: {
    inputs?: unknown[];
    message: string;
    target: string;
  }) =>
    actions.handoff(target, message, inputs);

/** A read the harness may run without asking: it changes nothing. */
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** Hub-owned tool definitions; every harness discovers this same registry. */

/** The tools themselves, separated from the server so they can be exercised directly. */
/**
 * What listing a session's tools reads of it: their words and which tools
 * it gets turn on these alone (delegation-mcp.ts lists them with nothing
 * else of the session).
 */
export interface ToolView {
  /**
   * The harness the tools are listed for and called from: what a tool's
   * words say can differ by it (its descriptor's `words.noReply`).
   */
  readonly harness: HarnessKind;
  /** Where this session's work item lands, which finish_item's description follows; `main` when unknown. */
  readonly lands?: ItemEnd;
  /** The delegate types THIS session may start (core `MayStart`): its row's list. */
  readonly mayStart: MayStart;
  /**
   * The delegate types this session's calls resolve against, in the order
   * list_delegate_types reads them: its project's catalog (its own types
   * shadowing the fleet's), the fleet's for a session in none and for shared
   * discovery. The `type` parameters are written from them ({@link typeParameter}).
   */
  readonly types: readonly TypeChoice[];
  /** Delegate role: the session runs a work item, so finish_item is offered. */
  readonly workItem?: boolean;
}

/** What a session's tool acts through as it is called: its actions, and whether the person is owed an answer. */
interface HandoffOn {
  readonly actions: HandoffActions;
  readonly replyOwed: HandoffDeps["replyOwed"];
}

/** What `list_delegate_types` acts through: the catalog alone, which a call with no session reads too. */
interface CatalogOn {
  readonly actions: Pick<HandoffActions, "listDelegateTypes">;
}

const handoffTool = toolOn<HandoffOn>();
const catalogTool = toolOn<CatalogOn>();

/** `list_delegate_types`: the same for every session, and read by a call that names none. */

/** `artifact_update`'s fields a design graph's own route takes alone: a states file's, its spec's, a design folder's. */
const COMPONENT_FIELDS = [
  "args",
  "story",
  "edges",
  "group",
  "dials",
  "directions",
  "content",
] as const;

/**
 * Whether an `artifact_update` goes by a design graph's own route: it
 * names a field of one ({@link COMPONENT_FIELDS}), or html or dir for an
 * artifact that is a design folder (`isDesign`), whose page or folder it
 * is. A folder preview's dir goes by the update's own route.
 */
const componentChange = (
  change: Partial<
    Record<(typeof COMPONENT_FIELDS)[number] | "dir" | "html", unknown>
  >,
  isDesign: () => boolean
): boolean =>
  COMPONENT_FIELDS.some((key) => change[key] !== undefined) ||
  ((change.html !== undefined || change.dir !== undefined) && isDesign());

/**
 * The `type` parameter of delegate and start_session: the types `view`'s
 * session may start, each with what it runs and its own description, and
 * what runs with none named (work-items.ts `resolveSpawnType`), unless that
 * is a type it may not start, which `mayStartRefusal` refuses.
 */
export const typeParameter = (view: Pick<ToolView, "mayStart" | "types">) => {
  const startable = startableTypes(view.types, view.mayStart);
  return workWords.typeParameter(
    startable,
    startable.some((type) => type.name === DEFAULT_DELEGATE_TYPE)
      ? `\`${DEFAULT_DELEGATE_TYPE}\``
      : undefined
  );
};

export const listDelegateTypesTool = catalogTool(
  "list_delegate_types",
  "Delegate types you can start, each with its whole settings: what it is for, what it runs, its skills, denied tools, connections and the types it may start. The `type` parameter of delegate, start_session and task_create already lists each type's description; use this for the rest.",
  {},
  (_asked, _format, bound) => bound.actions.listDelegateTypes(),
  delegateTypesWords
);

/** Where an update's `pick` goes: in the head's own write, or, `none` sent with directions, in the change that writes them, so the two are taken or refused together. */
const pickParted = <Change extends { directions?: unknown }>(
  pick: ArtifactPickAsked | undefined,
  change: Change
): {
  change: Change & { pick?: ArtifactPickAsked };
  head: ArtifactPickAsked | undefined;
} =>
  pick === "none" && change.directions !== undefined
    ? { change: { ...change, pick }, head: undefined }
    : { change, head: pick };

/** `artifact_update`'s `ask`, `title` then `pick`, each through its own route; undefined when it names none. */
const headWritten = async (
  actions: HandoffActions,
  id: string,
  head: {
    ask: string | undefined;
    pick: ArtifactPickAsked | undefined;
    title: string | undefined;
  }
) => {
  const { ask, title, pick } = head;
  if (ask === undefined && title === undefined && pick === undefined) {
    return;
  }
  const asked =
    ask === undefined ? undefined : await actions.artifacts.askUpdate(id, ask);
  if (asked instanceof ElysiaStatus) {
    return asked;
  }
  const titled =
    title === undefined
      ? undefined
      : await actions.artifacts.titleUpdate(id, title);
  if (titled instanceof ElysiaStatus) {
    return titled;
  }
  const picked =
    pick === undefined
      ? undefined
      : await actions.artifacts.pickUpdate(id, pick);
  if (picked instanceof ElysiaStatus) {
    return picked;
  }
  return {
    id,
    ...(asked ? { ask: asked.ask } : {}),
    ...(titled ? { title: titled.title } : {}),
    ...(picked ? { pick: picked.pick } : {}),
  };
};

type ArtifactUpdateAsked = z.output<z.ZodObject<typeof artifactUpdate.input>>;

/** One `artifact_update` but its `since`: each part by the route its kind takes, or the first that refuses it. */
const artifactUpdated = async (
  actions: HandoffActions,
  {
    id,
    statements,
    ask,
    title,
    pick,
    ...change
  }: Omit<ArtifactUpdateAsked, "since">
): Promise<Updated | AnyProblem> => {
  const changes = Object.values(change).some((value) => value !== undefined);
  if (statements !== undefined && changes) {
    throw new Error(
      "statements revises a decision page alone: pass it without html, patch, elements, delete, mermaid, args or story."
    );
  }
  // A new ask, title and pick are checked and written first, so a refused one changes nothing, and a change that opens a pick finds it named.
  const { head: named, change: moved } = pickParted(pick, change);
  const head = await headWritten(actions, id, {
    ask,
    title,
    pick: named,
  });
  if (head instanceof ElysiaStatus) {
    return head;
  }
  if (statements !== undefined) {
    const answer = await actions.artifacts.revise(id, statements);
    return answer instanceof ElysiaStatus
      ? answer
      : { change: "statements", answer };
  }
  if (!changes && head) {
    return { change: "head", answer: head };
  }
  // A design graph's states file, its own spec and a design folder's pages have their own route; a page's html and a folder preview's dir go by the update's.
  const component = componentChange(change, () =>
    actions.artifacts.isDesign(id)
  );
  if (component) {
    const answer = await actions.artifacts.updateComponent(id, moved);
    return answer instanceof ElysiaStatus
      ? answer
      : { change: "component", answer };
  }
  const answer = await actions.artifacts.update(id, change);
  return answer instanceof ElysiaStatus ? answer : { change: "page", answer };
};

export function handoffTools(view: ToolView) {
  const all = [
    handoffTool(
      "generate_image",
      IMAGE_GENERATION_DESCRIPTION,
      {
        prompt: z
          .string()
          .trim()
          .min(1)
          .describe(
            "Use, subject, framing, style, lighting and exclusions; exact text quoted with its placement. An edit: 'Change only X; preserve Y'."
          ),
        output_path: z
          .string()
          .min(1)
          .describe(
            "A new .png path, relative to your directory; in a workspace, in its clone or `$TMPDIR/`. A JPEG lands beside it as .jpg."
          ),
        reference_images: z
          .array(z.string().min(1))
          .max(MAX_REFERENCE_IMAGES)
          .optional()
          .describe(
            "Local image paths, each given its role in the prompt ('Image 1: person to preserve')."
          ),
        size: z
          .string()
          .optional()
          .describe(
            "auto or WIDTHxHEIGHT, multiples of 16, edge at most 3840."
          ),
        quality: z
          .enum(IMAGE_QUALITIES)
          .optional()
          .describe("low for drafts; high for dense text or fine detail."),
        provider: z
          .enum(IMAGE_PROVIDERS)
          .optional()
          .describe(
            `Left out: the fleet's default (${DEFAULT_IMAGE_PROVIDER} unless changed). Another only when asked.`
          ),
        model: z
          .enum(IMAGE_PROVIDER_MODELS["gemini-api"])
          .optional()
          .describe(
            `gemini-api only; left out, ${IMAGE_PROVIDER_MODELS["gemini-api"][0]}.`
          ),
      },
      (request, _format, bound) => bound.actions.generateImage(request),
      imageWords,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
      }
    ),
    handoffTool(
      "git_post",
      "Issues, pull or merge requests and comments, opened on a repository's git host with your machine's own sign-in. Use it to post to the repository you work in, or one the person names.",
      {
        kind: z
          .enum(GIT_POST_KINDS)
          .describe(
            "issue: title, body. pull_request: title, body, head, base. comment: body, number, on."
          ),
        repo: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Git URL or host/path; omitted, this project's."),
        title: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("An issue's or pull request's title."),
        body: z.string().optional().describe("Its text, in markdown."),
        head: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("The branch it opens from, pushed first."),
        base: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("The branch it merges into."),
        number: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("The issue or pull request the comment is on."),
        on: z
          .enum(GIT_POST_ON)
          .optional()
          .describe("What number names; default issue."),
      },
      ({ kind, repo, title, body, head, base, number, on }, _format, bound) => {
        const op = forgeWriteOf({
          kind,
          body: body ?? "",
          ...(title ? { title } : {}),
          ...(head ? { head } : {}),
          ...(base ? { base } : {}),
          ...(number ? { number } : {}),
          ...(on ? { on } : {}),
        });
        return bound.actions.gitPost({
          op,
          ...(repo ? { repo } : {}),
        });
      },
      sentence,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
      }
    ),
    handoffTool(
      "git_take_over",
      "Open pull requests, merge requests and issues no open session answers for, made yours: what happens on each from now on comes to you, as if you had opened it. Use it when you take on one whose session is gone, or that no session opened.",
      {
        urls: z
          .array(z.string().trim().min(1))
          .min(1)
          .describe(
            "Each one's page, like https://github.com/owner/repo/pull/12."
          ),
      },
      ({ urls }, _format, bound) => bound.actions.gitTakeOver(urls),
      tookOverWords,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      }
    ),
    listDelegateTypesTool,
    handoffTool(
      "list_sessions",
      LIST_SESSIONS_DESCRIPTION,
      {
        role: z
          .enum(SESSION_ROLES)
          .optional()
          .describe(
            "main: the person's own; delegate: another session started it. Default all."
          ),
        stopped: z
          .enum(["limit"])
          .optional()
          .describe(
            "limit: its latest turn ended at a usage limit and nothing carried it on, asleep too. Default: running ones."
          ),
        sort: z
          .enum(SESSION_SORTS)
          .optional()
          .describe(
            "Newest first by: active (default), interacted (the person's last message) or created."
          ),
        since: z
          .string()
          .optional()
          .describe("YYYY-MM-DD: active since; with stopped, stopped since."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(SESSION_LIST_MAX)
          .optional()
          .describe(`Default ${SESSION_LIST_LIMIT}, max ${SESSION_LIST_MAX}.`),
        cursor: z.string().optional().describe("next_cursor."),
      },
      async ({ role, stopped, sort, since, limit, cursor }, _format, bound) => {
        const offset = decodeCursor(cursor);
        if (offset instanceof ElysiaStatus) {
          return offset;
        }
        return await bound.actions.listSessions({
          role: role ?? "all",
          sort: sort ?? "active",
          limit: limit ?? SESSION_LIST_LIMIT,
          offset,
          ...(stopped ? { stopped } : {}),
          ...(since ? { since: dayStart(since) } : {}),
        });
      },
      sessionListWords,
      { annotations: READ_ONLY }
    ),
    handoffTool(
      "handoff",
      handoffDescription(view.mayStart.length === 0),
      {
        ...handoffShape(view.mayStart.length === 0),
        inputs: inputsParameter(),
      },
      (asked, _format, bound) => handed(bound.actions)(asked),
      sentence
    ),
    handoffTool(
      "start_session",
      "New sessions of their own, each with its own sidebar row and transcript, that outlive this turn and report nothing back. " +
        "Use it when the user asks to spin something off, or for work in a directory or machine where no session runs yet; a session already running there takes handoff.",
      {
        cwd: z
          .string()
          .describe(
            "An absolute path on its machine: the repository or folder the user named, else this session's. In a repository it gets its own folder, cut from the remote's default branch: uncommitted changes aren't in it."
          ),
        machine: z
          .string()
          .optional()
          .describe(
            "A hostname (list_sessions names those online) or machineId; default this session's."
          ),
        prompt: z
          .string()
          .describe("A full brief: it cannot see this conversation."),
        title: sessionTitle(),
        spinOff: z
          .boolean()
          .optional()
          .describe("Throwaway: its transcript goes when it is discarded."),
        type: z.string().optional().describe(typeParameter(view)),
        harness: z
          .enum(HARNESSES)
          .optional()
          .describe(
            `Overrides the type's. Without a type, a harness other than the '${DEFAULT_DELEGATE_TYPE}' type's needs a model.`
          ),
        model: z.string().optional().describe("Overrides the type's model."),
        account: accountParameter(),
        // Never `fullSend`: only the owner puts a session in Full Send. A
        // session that is in it passes it on by leaving this out.
        permissionMode: z
          .enum(SESSION_CHOSEN_MODES)
          .optional()
          .describe(
            "Default this session's; a pi session must name one for a harness that has modes. Omit for pi."
          ),
      },
      (
        {
          cwd,
          prompt,
          title,
          spinOff,
          type,
          harness,
          model,
          account,
          permissionMode,
          machine,
        },
        _format,
        bound
      ) =>
        bound.actions.startSession(cwd, prompt, title, {
          spinOff,
          type,
          harness,
          model,
          account,
          permissionMode,
          machine,
        }),
      startedWords
    ),
    handoffTool(
      "delegate",
      "Bounded work run by a new session in its own workspace with fresh context, which reports back once the hub has landed its commits. " +
        "Use it for substantial self-contained work that no warm session holding its context can take: pieces run at once, a multi-file build, a sweep whose raw output would flood your context, a check made blind to the work.",
      {
        prompt: z
          .string()
          .describe(
            "The full brief; unless forked, all the delegate sees. Write it for an engineer who cannot see this conversation: the goal and what done looks like, what you know and where, the person's constraints, the checks it must pass."
          ),
        title: sessionTitle(),
        type: z.string().optional().describe(typeParameter(view)),
        harness: z
          .enum(HARNESSES)
          .optional()
          .describe(
            "Overrides the type's. opencode with model opencode-go/deepseek-v4-pro runs DeepSeek."
          ),
        model: z.string().optional().describe("Overrides the type's model."),
        account: accountParameter(),
        cwd: z
          .string()
          .optional()
          .describe(
            "The repository a new workspace is cut from, an absolute path on `machine`. Default: this session's; where that is on another machine, or is no folder of the project's, the project's own. With host: the folder it runs in; default the agent user's home."
          ),
        machine: z
          .string()
          .optional()
          .describe(
            "A hostname (list_sessions names those online) or machineId; default this session's. Without cwd, one the project has no folder on waits for the person to add it there."
          ),
        skills: z
          .array(z.string())
          .optional()
          .describe("Loaded before the prompt; overrides the type's."),
        workspace: z
          .string()
          .optional()
          .describe(
            "An earlier delegate's work to follow up: its session, workspace, work item or artifact, by its handle, id or cawco: link. The brief goes to its last session, landing as this call's `lands` says, never the earlier item's. It goes on as it runs: not with fork or skills, nor another type, model, harness or machine."
          ),
        from: z
          .string()
          .optional()
          .describe(
            `An ended delegate's work to start from: its session, workspace, work item or artifact, by its handle, id or cawco: link. The new workspace is cut at its branch head, its commits included. ${reachWords.copies} New or clean-slate work leaves it out.`
          ),
        fork: z
          .boolean()
          .optional()
          .describe(
            "Start as a copy of this conversation, on this session's harness and model. Only the conversation is copied: its workspace is cut from the default branch, or where `from` says."
          ),
        clean: z
          .boolean()
          .optional()
          .describe(
            "Start without instruction files, memory, skills or hooks; not on OpenCode."
          ),
        may_start: z
          .array(z.string())
          .optional()
          .describe(
            'Types it may start; ["any"] for an orchestrator that fans out. Default its type\'s, else none.'
          ),
        inputs: inputsParameter(),
        lands: z
          .enum(LANDS_MODES)
          .optional()
          .describe(
            "main (default): rebased onto the default branch and pushed. branch: pushed to cawco/<item>. pr: that, with a pull request. none: nothing pushed; name its deliverables in outputs. Work on a machine rather than a repository: host instead."
          ),
        host: z
          .boolean()
          .optional()
          .describe(
            "Run on `machine` itself in `cwd`, outside any clone or boundary: its network, processes and the agent user's groups (docker). For work whose subject is the machine. Lands nothing; what it leaves in $TMPDIR/outputs/ comes back as assets/<item>/. Not with from, workspace, owns or outputs."
          ),
        outputs: z
          .array(z.string())
          .optional()
          .describe(
            "Deliverables that are not commits: files or folders by path from the repository's root; copied to the project folder's assets/<item>/, as is anything it leaves in $TMPDIR/outputs/."
          ),
        group: groupParameter().optional(),
        owns: ownsParameter().optional(),
        budget: budgetParameter().optional(),
        task: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            "The task it does: its id, like tsk-12, or its link, cawco:task/<project>/tsk-12. An attempt at it, your prompt above its task file, run where the task runs; landing moves it on. Not with workspace, host, cwd or machine."
          ),
      },
      (
        {
          prompt,
          title,
          type,
          harness,
          model,
          account,
          cwd,
          skills,
          workspace,
          from,
          fork,
          clean,
          may_start,
          inputs,
          machine,
          lands,
          host,
          outputs,
          group,
          owns,
          budget,
          task,
        },
        _format,
        bound
      ) =>
        bound.actions.delegate(prompt, {
          title,
          cwd,
          harness,
          model,
          account,
          skills,
          workspace,
          from,
          fork,
          clean,
          type,
          mayStart: may_start,
          inputs,
          machine,
          lands,
          host,
          outputs,
          group,
          owns,
          budget,
          task,
        }),
      delegateWords
    ),
    handoffTool(
      "delegate_list",
      `The sessions you direct, your delegates and those you took charge of, newest first with theirs nested: each one's state, cache warmth, cost to take up again, report, folder and changed files, under the files changed in more than one of their folders and each folder several share; then the queued ones, the workspaces held with unlanded work and the reach granted under you. It also says what your next turn and each type's fresh first turn cost. Use it when you need where one stands, and with \`target\` while one works and you need its progress or context before its report. ${reachWords.grants}`,
      {
        target: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe(
            `One of them, by ${SESSION_NAMED}: that one in full, its step now, its last steps, its context against its model's window, what it has made so far and its last words.`
          ),
        page: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "With target and detailed: which 50 steps, newest first (default 1)."
          ),
        include: z
          .enum(["live", "all"])
          .optional()
          .describe(
            "live (default): not ended over an hour ago. all: every one, the default with since or before."
          ),
        since: isoTime().describe(
          "ISO time: only items ended after it, or live."
        ),
        before: isoTime().describe("ISO time: only items started before it."),
      },
      ({ include, since, before, target, page }, format, bound) => {
        const windowed = since !== undefined || before !== undefined;
        return bound.actions.delegateList({
          include: include ?? (windowed ? "all" : "live"),
          ...(target === undefined
            ? {}
            : {
                target: {
                  asked: target,
                  page: page ?? 1,
                  steps: format === "detailed" ? "all" : "recent",
                },
              }),
          ...(since === undefined ? {} : { since: new Date(since) }),
          ...(before === undefined ? {} : { before: new Date(before) }),
        });
      },
      delegateListWords,
      { annotations: READ_ONLY }
    ),
    handoffTool(
      "finish_item",
      finishItemDescription(view.lands),
      {
        headline: z
          .string()
          .trim()
          .min(1)
          .describe(
            "What is done, in one or two plain sentences. No ids or file names."
          ),
        summary: z.string().describe(summaryDescription(view.lands)),
        acceptance: z
          .array(
            z.object({
              line: z
                .string()
                .describe("The line, word for word as your task writes it."),
              met: z
                .union([z.boolean(), z.literal("not shown yet")])
                .describe(
                  'true, false, or "not shown yet" when only the landed work can show it (a release, a deploy).'
                ),
              evidence: z
                .string()
                .describe(
                  "What shows it: a command's output, a file, a commit. Not shown yet: what will show it."
                ),
            })
          )
          .optional()
          .describe(
            "Each acceptance criterion of your task. Required while your task has any; whoever your project names for marking tasks done checks it."
          ),
        findings: z
          .array(z.object({ title: z.string(), detail: z.string() }))
          .optional()
          .describe("Noticed outside the brief."),
        artifacts: z
          .array(z.string().trim().min(1))
          .optional()
          .describe(
            "Each artifact the work made, by the handle, id or link artifact_create answered. Whoever asked judges the thing itself: research, an answer or data as a page, a changed screen or part as its design graph, a running thing as a preview."
          ),
        links: z
          .array(
            z.object({
              kind: z
                .enum(NAMED_KINDS)
                .describe(
                  "change-request: a pull or merge request. issue: an issue or ticket. message: a sent message, post or email. release: a release or deploy."
                ),
              url: z.string().trim().min(1).describe("Where it lives."),
              title: z
                .string()
                .optional()
                .describe(
                  "Its title; a pull request's and an issue's are read from where they live."
                ),
              state: z
                .string()
                .optional()
                .describe(
                  "A message's: draft or sent. A release's: building, live or failed."
                ),
              undo: z
                .boolean()
                .optional()
                .describe("true: its service lets the message be taken back."),
            })
          )
          .optional()
          .describe(
            "What the work made outside CawCo. Your landed commit and the pull request the hub opens are already in the report."
          ),
        blocked: z
          .object({ command: z.string(), error: z.string() })
          .optional()
          .describe(
            "Only when something outside your control stops the work: the exact command and error."
          ),
        ...replaceField(view.lands),
      },
      (request, _format, bound) => bound.actions.finishItem(request),
      sentence
    ),
    handoffTool(
      "continue_session",
      "Another session carried on in a fresh conversation, started from a summary of the old one by a model you pick; it stays one session. Use it when a delegate is stuck or its context is spent.",
      {
        session: z
          .string()
          .min(1)
          .describe(`Another session than this one, by ${SESSION_NAMED}.`),
        from: z
          .enum(["summary", "asks"])
          .optional()
          .describe(
            '"asks": the messages it was asked alone (a delegate\'s brief and hand-offs), nothing summarised.'
          ),
        summarizer_harness: z
          .enum(HARNESSES)
          .optional()
          .describe(
            "The harness that writes the summary. Absent: the summariser its account's routing names."
          ),
        summarizer_model: z
          .string()
          .min(1)
          .optional()
          .describe("Like opencode-go/deepseek-v4.1-flash."),
        target_harness: z
          .enum(HARNESSES)
          .describe("The harness the new session runs on."),
        target_model: z
          .string()
          .min(1)
          .describe("The model the new session runs on."),
        // Never `fullSend`: only the owner puts a session in Full Send.
        target_permission_mode: z
          .enum(SESSION_CHOSEN_MODES)
          .optional()
          .describe(
            "Default this session's; a pi session must name one for a harness that has modes."
          ),
        note: z
          .string()
          .optional()
          .describe("What the summary focuses on, and its next step."),
      },
      (input, _format, bound) => bound.actions.continueSession(input),
      startedWords
    ),
    handoffTool(
      "stop_delegate",
      "Stops a session you direct, a delegate's item cancelled with it, or withdraws a queued delegate. Use it when its work is no longer wanted; to cut a turn and keep the item, use interrupt_delegate.",
      {
        target: z
          .string()
          .describe(
            `Your delegate, by ${SESSION_NAMED}; or a queued delegate's id.`
          ),
      },
      ({ target }, _format, bound) => bound.actions.stopDelegate(target),
      sentence
    ),
    handoffTool(
      "discard_workspace",
      "Clears a held workspace, your delegates' or one of your project whose starter will never decide it: what it holds is saved to a carry on its machine and its private copy goes; a handoff to its session, or delegate's workspace, makes it again with all of it but what a tool makes again (installed packages, a build), or, on a machine whose CawCo is too old for that, once it is updated, which the hub's notice and this call's answer say. One that could never be made again is refused with why, and the same call again clears it for good. Use it for a workspace nobody is going on with now.",
      {
        workspace: z.string().describe("Its id, as the hub's notice names it."),
        ask: z
          .boolean()
          .optional()
          .describe(
            "true asks the person, for a workspace that serves what waits on them, which is refused without it."
          ),
        reason: z.string().optional().describe("With ask: why."),
      },
      ({ workspace, ask, reason }, _format, bound) =>
        bound.actions.discardWorkspace(workspace, {
          ...(ask ? { ask } : {}),
          ...(reason ? { reason } : {}),
        }),
      sentence
    ),
    handoffTool(
      "interrupt_delegate",
      "Interrupts a session you direct mid-turn without ending it, its state kept. Use it to stop a turn going the wrong way before you redirect it with handoff.",
      {
        target: z.string().describe(`Your delegate, by ${SESSION_NAMED}.`),
      },
      ({ target }, _format, bound) =>
        Promise.resolve(bound.actions.interruptDelegate(target)),
      sentence
    ),
    handoffTool(
      "machine_pause",
      "Pauses a machine for some minutes: its turns stop and nothing starts there until then. Use it when work on a machine must stop for a while, and with `resume` to end the pause early.",
      {
        machine: z
          .string()
          .describe(
            "A hostname (list_sessions names those online) or machineId."
          ),
        minutes: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("How long to pause it; give this or resume."),
        resume: z
          .boolean()
          .optional()
          .describe("true ends its pause; give this or minutes."),
      },
      ({ machine, minutes, resume }, _format, bound) =>
        bound.actions.machinePause(machine, minutes, resume),
      sentence
    ),
    handoffTool(
      "answer_delegate",
      `Answers or forwards an ask your delegate routed to you. Use it when a "[delegate-ask ...]" message reaches you. ${reachWords.grants}`,
      {
        target: z
          .string()
          .describe(`The delegate that asked, by ${SESSION_NAMED}.`),
        requestId: z.string().describe("The message's request=."),
        answers: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            "Each question's exact text → the chosen option's label, both copied from the message."
          ),
        deny: z
          .boolean()
          .optional()
          .describe(
            "true refuses the ask; with neither deny nor answers, it is allowed as asked. A reach_ask is allowed only where you reach the thing with that right yourself."
          ),
        forward: z
          .boolean()
          .optional()
          .describe(
            "true: only the person can answer; it goes to them. A reach_ask is never forwarded: the person sees it on the delegate's card."
          ),
      },
      ({ target, requestId, answers, deny, forward }, _format, bound) =>
        Promise.resolve(
          forward
            ? bound.actions.forwardAsked(requestId)
            : bound.actions.answerDelegate(target, requestId, answers, deny)
        ),
      sentence
    ),
    handoffTool(
      "reach_grant",
      reachWords.grantTool.description,
      {
        delegate: z.string().describe(reachWords.grantTool.delegate),
        at: z.string().describe(reachWords.grantTool.at),
        right: z
          .enum(REACH_RIGHTS)
          .optional()
          .describe(reachWords.grantTool.right),
        revoke: z.boolean().optional().describe(reachWords.grantTool.revoke),
      },
      (input, _format, bound) =>
        Promise.resolve(bound.actions.reachGrant(input)),
      sentence
    ),
    handoffTool(
      "reach_ask",
      reachWords.askTool.description,
      {
        at: z.string().describe(reachWords.askTool.at),
        right: z.enum(REACH_RIGHTS).describe(reachWords.askTool.right),
        reason: z.string().trim().min(1).describe(reachWords.askTool.reason),
      },
      (input, _format, bound) => Promise.resolve(bound.actions.reachAsk(input)),
      sentence
    ),
    handoffTool(
      AWAY_NOTE_TOOL,
      awayNoteWords.tool.description,
      {
        note: z.string().describe(awayNoteWords.tool.note),
      },
      ({ note }, _format, bound) => bound.actions.setAwayNote(note),
      sentence,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      }
    ),
    handoffTool(
      "open_items",
      "Your open items: your plan, task to-dos, every question you and your delegates put to the person, your asks, your project's open questions to them, and the tasks you filed. Use it first after a compaction, and to see which questions were answered.",
      {
        cursor: z
          .string()
          .optional()
          .describe("next_cursor, for more questions."),
      },
      ({ cursor }, format, bound) => bound.actions.openItems(cursor, format),
      verbatim,
      { annotations: { readOnlyHint: true }, detailed: verbatim }
    ),
    handoffTool(
      "set_title",
      "This session's title, shown wherever the session is listed. Use it once its task is clear, and again only when the task changes.",
      {
        title: z
          .string()
          .trim()
          .min(1)
          .describe(
            "3–6 plain words, verb first, like 'Fix tray chip overflow'."
          ),
      },
      ({ title }, _format, bound) => bound.actions.setTitle(title),
      sentence,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      }
    ),
    handoffTool(
      NO_REPLY_TOOL,
      descriptorOf(view.harness).words.noReply.description,
      {},
      (_asked, _format, bound) => {
        // Thrown, the result is an error with no end-of-turn mark: the model
        // takes its next step, on any harness (core no-reply.ts).
        const owed = bound.replyOwed();
        if (owed) {
          throw new Error(NO_REPLY_OWED[owed]);
        }
        return Promise.resolve(descriptorOf(view.harness).words.noReply.result);
      },
      sentence,
      {
        endsTurn: true,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      }
    ),
    handoffTool(
      "show_image",
      "An image or video file, any size, shown to the user in this session's transcript at its own quality, by path, without you reading it. Use it whenever they should see a screenshot, render, diagram or recording.",
      {
        path: z.string().describe("Absolute."),
        caption: z
          .string()
          .optional()
          .describe("One line under it saying what it shows."),
      },
      ({ path }, _format, bound) =>
        Promise.resolve(bound.actions.showImage(path)),
      sentence
    ),
    handoffTool(
      artifactList.name,
      artifactList.description,
      artifactList.input,
      ({ cursor, waiting }, _format, bound) =>
        bound.actions.artifacts.status({
          ...(cursor === undefined ? {} : { cursor }),
          waitingOnly: waiting === true,
        }),
      artifactListWords,
      { annotations: READ_ONLY }
    ),
    handoffTool(
      artifactCreate.name,
      artifactCreate.description,
      artifactCreate.input,
      (input, _format, bound) => bound.actions.artifacts.create(input),
      artifactCreatedWords,
      { detailed: artifactCreatedDetailed }
    ),
    handoffTool(
      artifactUpdate.name,
      artifactUpdate.description,
      artifactUpdate.input,
      async (
        { since, ...asked },
        _format,
        bound
      ): Promise<Updated | AnyProblem> => {
        const { id, ...change } = asked;
        const updated =
          since !== undefined &&
          Object.values(change).every((value) => value === undefined)
            ? { change: "head" as const, answer: { id, since } }
            : await artifactUpdated(bound.actions, asked);
        // What changed is said once the change stands, and brings its question back.
        const unsaid =
          since === undefined || updated instanceof ElysiaStatus
            ? undefined
            : bound.actions.artifacts.askedSince(id, since);
        return unsaid ?? updated;
      },
      artifactUpdatedWords,
      { detailed: artifactUpdatedDetailed }
    ),
    handoffTool(
      settle.name,
      settle.description,
      settle.input,
      ({ card, ...picked }, _format, bound) => {
        const [page, id] = pageCard(card);
        return bound.actions.artifacts.settle(page, { card: id, ...picked });
      },
      settledWords
    ),
    handoffTool(
      recordPick.name,
      recordPick.description,
      recordPick.input,
      async ({ card, answers, options, ...picked }, _format, bound) => {
        if (namesAsk(card)) {
          return bound.actions.recordAsked(card, {
            ...picked,
            ...(answers ? { answers } : {}),
            ...(options ? { options } : {}),
          });
        }
        if (!options) {
          throw new Error(
            `A card's pick names its option ids: record_pick { card: "${card}", options: ["<option id>"], quote, message or pin }.`
          );
        }
        const [page, id] = pageCard(card);
        const cited = await bound.actions.artifacts.cite(page, {
          card: id,
          options,
          ...picked,
        });
        return cited instanceof ElysiaStatus ? cited : citedWords(cited);
      },
      sentence
    ),
    handoffTool(
      questionClose.name,
      questionClose.description,
      questionClose.input,
      async ({ evidence, until, ...closing }, _format, bound) => {
        if (until !== undefined) {
          if (closing.as === "taken") {
            throw new Error(changingLines.untilTaken);
          }
          return await bound.actions.closeUntil(closing.question, until);
        }
        if (namesAsk(closing.question)) {
          return await bound.actions.closeAsked(closing.question, {
            as: closing.as,
            why: closing.why,
            ...(evidence ? { evidence } : {}),
          });
        }
        const closed = await bound.actions.artifacts.closeQuestion(closing);
        return closed instanceof ElysiaStatus
          ? closed
          : questionClosedWords(closed);
      },
      sentence
    ),
    handoffTool(
      artifactRead.name,
      artifactRead.description,
      artifactRead.input,
      async ({ id, state, measure, ...asked }, _format, bound) => {
        let target = id;
        if (target === undefined) {
          const newest = bound.actions.artifacts.newest();
          if (newest instanceof ElysiaStatus || newest === undefined) {
            return (
              newest ??
              problem(404, {
                code: "artifact-none-made",
                detail: "This session has made no artifact yet.",
              })
            );
          }
          target = newest;
        }
        // A frame's `state` and a `measure` go as their JSON, as the read takes them.
        return await bound.actions.artifacts.read(target, {
          ...asked,
          ...(state ? { state: JSON.stringify(state) } : {}),
          ...(measure ? { measure: JSON.stringify(measure) } : {}),
        });
      },
      artifactReadWords,
      { annotations: READ_ONLY, detailed: artifactReadDetailed }
    ),
    handoffTool(
      designMap.name,
      designMap.description,
      designMap.input,
      ({ dir, at, query, component, limit, cursor }, format, bound) =>
        bound.actions.artifacts.designMap(
          {
            ...(dir ? { dir } : {}),
            ...(query ? { query } : {}),
            ...(component ? { component } : {}),
            ...(limit ? { limit } : {}),
            ...(cursor ? { cursor } : {}),
            ...(format === "detailed" ? { detailed: true } : {}),
          },
          at
        ),
      designMapWords,
      { annotations: READ_ONLY }
    ),
    handoffTool(
      artifactShow.name,
      artifactShow.description,
      artifactShow.input,
      async ({ id, since }, _format, bound) => {
        const shown = await bound.actions.artifacts.show(id);
        const unsaid =
          since === undefined || shown instanceof ElysiaStatus
            ? undefined
            : bound.actions.artifacts.askedSince(id, since);
        return unsaid ?? shown;
      },
      artifactShownWords
    ),
    handoffTool(
      artifactBrowse.name,
      artifactBrowse.description,
      artifactBrowse.input,
      ({ id }, _format, bound) => bound.actions.artifacts.browse(id),
      artifactBrowsedWords,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      }
    ),
    handoffTool(
      artifactPromote.name,
      artifactPromote.description,
      artifactPromote.input,
      ({ id }, _format, bound) => bound.actions.artifacts.promote(id),
      artifactPromotedWords,
      {
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      }
    ),
    handoffTool(
      artifactDelete.name,
      artifactDelete.description,
      artifactDelete.input,
      ({ id }, _format, bound) => bound.actions.artifacts.remove(id),
      artifactRemovedWords
    ),
    handoffTool(
      commentRead.name,
      commentRead.description,
      commentRead.input,
      ({ artifact, filter, since }, _format, bound) =>
        bound.actions.artifacts.commentRead({
          filter,
          ...(artifact ? { artifact } : {}),
          ...(since ? { since } : {}),
        }),
      commentReadWords,
      { annotations: READ_ONLY }
    ),
    handoffTool(
      artifactAsk.name,
      artifactAsk.description,
      artifactAsk.input,
      (asked, _format, bound) => bound.actions.artifacts.elementAsk(asked),
      artifactAskedWords
    ),
    handoffTool(
      commentReply.name,
      commentReply.description,
      commentReply.input,
      ({ pin, ...reply }, _format, bound) =>
        bound.actions.artifacts.commentReply(pin, reply),
      commentRepliedWords
    ),
    handoffTool(
      commentResolve.name,
      commentResolve.description,
      commentResolve.input,
      ({ pin, ...resolve }, _format, bound) =>
        bound.actions.artifacts.commentResolve(pin, resolve),
      commentResolvedWords
    ),
  ];
  return all.filter(
    (entry) =>
      spawningToolAllowed(entry.name, view.mayStart) &&
      (entry.name !== "finish_item" || !!view.workItem)
  );
}

/**
 * The CawCo tools a session loads upfront, where its toolset has them (MCP
 * `_meta`, its harness's always-load key, delegation-mcp.ts `listedFor`);
 * Claude Code defers every other one behind ToolSearch. These are the calls a
 * session makes every turn or must not miss: in one orchestrator, handoff
 * 69 calls, delegate 32, artifact_create 11 (2026-10-15); a leaf's
 * finish_item and every session's set_title are asked for by name, and a
 * silent turn ends on no_reply_needed, which a ToolSearch call in front of it
 * would only delay. When delegate sat deferred, one name among 133, sessions ran work inline 79
 * times for each delegation. "Keep your 3–5 most frequently used tools
 * non-deferred so Claude can call them without searching first"
 * (platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool).
 */
const ALWAYS_LOAD: ReadonlySet<string> = new Set([
  "delegate",
  "handoff",
  "finish_item",
  "set_title",
  NO_REPLY_TOOL,
  "artifact_create",
]);

/** Which of the role-bound groups load upfront for one session ({@link loadsUpfront}). */
export interface UpfrontFor {
  /** Its role has task_link (roles.ts). */
  filesTasks: boolean;
  /** An orchestrator or a project's Caw (roles.ts `memoryRoleOf`). */
  searcher: boolean;
}

/**
 * `find` (find-tool.ts) loads upfront too for the sessions that search most,
 * an orchestrator and a project's Caw (roles.ts `memoryRoleOf`): the owner
 * saw the orchestrator grep transcripts and query the hub's database for
 * what a session said, with the dashboard's own search a tool away
 * (2026-10-19). Every other session loads it through ToolSearch like any
 * deferred tool.
 */
export const loadsUpfront = (name: string, upfront: UpfrontFor): boolean =>
  ALWAYS_LOAD.has(name) ||
  (upfront.searcher && name === "find") ||
  (upfront.filesTasks && CORE_TASK_TOOLS.has(name));

/**
 * The core task tools load upfront together for a session that files tasks
 * (its role has task_link, roles.ts): filing, reading and linking are one
 * act, and linking sat a separate ToolSearch away while agents wrote 32 of
 * 91 open tasks' waits as prose and none as links (2026-10-26).
 */
const CORE_TASK_TOOLS: ReadonlySet<string> = new Set([
  "task_create",
  "task_read",
  "task_link",
] satisfies readonly TaskTool[]);

/**
 * What a session can be listed over its life: its role and whether it may
 * delegate are fixed at its start, its project is not (`project_from_session`
 * makes one). `names` is the union across both.
 */
export interface Listable {
  names: readonly string[];
  /** The names Claude loads upfront for this session ({@link loadsUpfront}). */
  upfront: ReadonlySet<string>;
}

/**
 * One sentence: which tools load upfront on Claude. The harness lists every
 * deferred tool's name itself and ToolSearch says how to load one, so the
 * line names only what it cannot: the upfront set and the server's prefix.
 */
const loadingLine = (listable: Listable): string =>
  `On Claude, ${listable.names.filter((name) => listable.upfront.has(name)).join(", ")} load upfront; every other one loads through ToolSearch by name or prefix.`;

/**
 * How a leaf carries its brief to the end, from Prompting Claude Fable 5.2,
 * "Finish the whole task": a leaf runs unattended, most at the `medium` and
 * `low` types' effort, where that model ends turns early with work left. It
 * keeps the guide's line between an ordinary obstacle, worked through, and
 * a deliberate one (the workspace's boundary among them), left alone and
 * named in finish_item's `blocked`.
 */
const LEAF_FINISHING =
  "Keep working while the brief still owes work, and work that does not depend on an open question or card goes on while it waits. An error, a timeout, a busy or failing tool, a locked file or an empty result is an ordinary obstacle: diagnose it and work through it with the access you have (wait and retry, fix the call, use another tool or source). A deliberate block is different: the workspace's boundary, access that was withheld, a file the brief says not to touch, a guardrail. Leave it alone, look for another safe way to finish, and when there is none, name it in finish_item's `blocked`. None of this lifts a confirmation the harness asks for a risky or destructive action.";

/**
 * When a session draws a block in its reply (tsk-330), opened with the
 * medium it is drawn in. Every session hears it on every turn, so it holds
 * only when a block is the right form and the pointer to the inline-block
 * skill, which holds everything else (its fence, versions, keeping, sizes;
 * generated from the block library, core openui-views.ts).
 */
const BLOCKS =
  "Blocks: a block is a small UI drawn inline in this chat's transcript, between your reply's paragraphs, and read on a desk and on a phone. When a reply compares options, tracks many items, or shows figures, a chart or a diagram, draw it as a block in place of a markdown table. Prose stays prose. A block shows a page or a design live with Preview, and asks a quick choice with a Pick, each option under what shows it, answered where it is drawn as an ask is; a choice a task waits on by its handle goes on a decision page. Load the inline-block skill before your first block.";

/**
 * How a project's Caw names itself: by its focus, set with set_title as any
 * session names itself, and shown as is wherever a session's name shows,
 * beside Caw's mark under its project's name (set_title refuses "Caw" and
 * the project's name, session-calls.ts `cawTitleProblem`). The owner's pick,
 * 2026-12-13: the row says what Caw is on now.
 */
const CAW_TITLE =
  "This session is its project's Caw. Its title is its focus, what you are on now, read in the sidebar beside Caw's mark under the project's name: as a turn starts on an ask, task or report that moves your focus, call set_title with the new one, like 'Measure Arabic encoders for reader'.";

/**
 * What CawCo tells one session of its place here and of CawCo's tools, from
 * what it can be listed; `caw` for a project's conversation ({@link
 * CAW_TITLE}). It is one of the documents the session launches with
 * (launches.ts `launchInstructions`), and CawCo's MCP server says nothing
 * of itself: of a server's instructions Codex shows its model the first
 * line, pi and Antigravity none, and OpenCode reads them before it has a
 * session, so it gave each one the same.
 */
export function sessionGuidance(
  view: Pick<ToolView, "mayStart">,
  listable: Listable,
  kinds: readonly Kind[],
  caw: boolean
): string {
  const { names } = listable;
  // How a session names another in its words (core references.ts): the
  // dashboard draws the link as that session's chip.
  // Decision rules' kinds are the fleet's rows: the live list, read as the
  // session starts, so a kind added reaches the next session.
  const naming = `${DECIDES_RULE} ${kindsLine(kinds)}\n\n${REFERENCE_GUIDANCE} ${reachWords.guidance}\n\n${BLOCKS}`;
  // Sessions said image generation was unavailable on models without it:
  // the tool is the hub's, on every model, and stays the session's own.
  const images = names.includes("generate_image")
    ? `\n\ngenerate_image makes images on any model through this machine's own sign-in to an image provider (the fleet's default, ${DEFAULT_IMAGE_PROVIDER} unless changed, or the one provider names): this session makes its own.`
    : "";
  const loading = `\n\n${loadingLine(listable)}`;
  const { mayStart } = view;
  if (!startsAny(mayStart)) {
    // A leaf that may start a few types hands them the work they name and
    // waits on their reports like any parent.
    const starts =
      mayStart.length > 0
        ? ` It may delegate only to ${mayStart.join(", ")}, whose reports wake it: end the turn to wait for one.`
        : "";
    return `${caw ? `${CAW_TITLE}\n\n` : ""}This session is a leaf delegate: do the assigned work yourself and call finish_item when it is done.${starts}\n\n${LEAF_FINISHING}\n\n${naming}${loading}${images}`;
  }
  // The orchestrator's seat, the same on every model. Work splits by
  // context: a delegate takes self-contained work (the delegate tool's
  // description names the cases), and the session that traces a cause
  // decides its fix, since a delegate's report hands back a summary and
  // every delegate pays a fresh session's start-up reading (claude.com,
  // "Building agents: When to fold subagents into your main agent loop",
  // 2026-10-22; the owner's pick on decision page delegation-by-context,
  // 2026-11-30). The session with the work's context fixes it while warm
  // (`delegate`'s answer names it, work-items.ts `warmOwner`);
  // once it is cold, the asking session weighs its own next turn against a
  // fresh delegate's first turn (the owner's rule as restated 2026-11-30).
  return [
    ...(caw ? [CAW_TITLE] : []),
    "This session orchestrates: it plans and decides. Work goes first to the session that holds its context: while that session is warm, it takes the work; once it is cold, you weigh your own next turn against a fresh delegate's first turn (delegate_list gives both) and make it yourself or delegate it, each delegate with a concrete deliverable. `owns` keeps two items from overlapping; a screen's design session owns it whole, its behaviour and the person's pins on it included. Reports arrive by themselves, so independent parent work keeps moving. Finished work goes to the person as it is; a review runs when they ask for one. CawCo's delegate is not the harness's own subagents, which do not resolve CawCo's types.",
    "When a delegate call is refused, read the refusal and fix the call (another type, a missing field, a narrower brief), then call again. When no type fits or the refusal stands, tell the person with its error; bulk exploration still goes to a delegate once one can run.",
    `${naming}${loading}${images}`,
  ].join("\n\n");
}
