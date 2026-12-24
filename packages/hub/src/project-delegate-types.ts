/**
 * A project's own delegate types (Projects spec §5.1, D16): one file each in
 * the project folder's `delegates/`, shadowing a fleet type of the same name.
 * A project in an area (core areas.ts) also has its area's, from the area
 * folder's `delegates/`, read the same way: the project's own shadow the
 * area's, and both shadow the fleet's.
 *
 * ```
 * delegates/writer.md
 * ---
 * harness: claude
 * model: claude-opus-5-6
 * effort: high
 * skills: [brand-voice, x-post]
 * mcp: [x-brand]          # named connections
 * role: web-facing        # its toolset
 * budget: { usd: 2, per: day }
 * lands: none             # drafts, not commits
 * deny: [WebSearch]
 * use_instead: { WebSearch: crw_search }
 * fresh_context: true      # never pointed at a warm owner (core `freshContext`)
 * starting_set:           # what its sessions start with, besides CawCo's own
 *   skills: [brand-voice, x-post]
 *   servers: [exa]
 * ---
 * Draft posts in the brand voice.
 * ```
 *
 * The file's name is the type's name; the body is its description (what a
 * calling model routes by), unless the front matter gives one. A type is a
 * preset: there is no persona text. `deny` (Claude's tool
 * names), `use_instead` (a denied name: the tool to use instead) and
 * `may_start` (`[browser]`, or `any`) mean what a fleet type's `denyTools`,
 * `useInstead` and `mayStart` mean, `account:` names the account its sessions prefer
 * (an account id), and `starting_set:` is a fleet type's `startingSet` (core
 * `StartingSet`), read as the project's own `starting-set.md` is: a delegate
 * of the type takes it before its project's (hub starting-set.ts).
 *
 * Files are the truth: the catalog is read from the folder each time it is
 * asked for, synchronously (a handful of small files), so the work-item path
 * that resolves a type in one synchronous step can ask too. A file that does
 * not make a type is left out of the catalog and named in `problems`, never
 * guessed at.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SettingSource } from "@cawco/core/areas";
import {
  DELEGATE_TYPE_NAME,
  type DelegateType,
  delegateTypeProblem,
  mayStartProblem,
  SESSION_ROLES,
  type StartingSet,
} from "@cawco/core/delegate-types";
import { type FrontMatterLine, frontMatterBlock } from "@cawco/core/fleet";
import { harnessNamed, isEffortLevel } from "@cawco/core/harness/kinds";
import { LANDS_MODES, type LandsMode } from "@cawco/core/injected";
import { isOneOf } from "@cawco/core/one-of";
import { delegateTypesWords } from "@cawco/core/words/delegate-types";
import { FOLDER_FILE_LIMIT } from "@cawco/core/workspace/controls";
import { Elysia, ElysiaStatus, problem } from "elysia";
import type { DelegateTypesShape } from "./db/delegate-types";
import { areaFolder, projectRoot } from "./project-folder";
import { startingSetOfLines } from "./project-starting-set";

import { listOf, scalarOf } from "./task-file";

/**
 * The toolsets a type may run in (§5.3's roles): every role but `trimmer`,
 * the trim routine's runs alone (the hub starts them, never a type).
 */
const TYPE_ROLES = SESSION_ROLES.filter((role) => role !== "trimmer");

const BUDGET_PERIODS = ["attempt", "task", "day", "week", "month"] as const;

/** A type's spending limit: any of cost, turns and time, per a period. */
interface DelegateBudget {
  minutes?: number;
  per?: (typeof BUDGET_PERIODS)[number];
  turns?: number;
  usd?: number;
}

/** One entry of a catalog, saying where it comes from. */
type CatalogType = DelegateType & {
  budget?: DelegateBudget;
  lands?: LandsMode;
  /** The file it was read from, inside its folder (the project's, or its area's). */
  path?: string;
  /** A project or area type that replaces a type of the same name below it. */
  shadows?: boolean;
  source: SettingSource;
};

/** A file under `delegates/` that did not make a type, or a field one ignored. */
interface TypeFileProblem {
  path: string;
  problem: string;
  /** The folder it is in: the project's, or its area's. */
  source: Exclude<SettingSource, "fleet">;
}

export interface DelegateCatalog {
  problems: TypeFileProblem[];
  types: CatalogType[];
}

const DELEGATES = "delegates";
const TYPE_FILE = /^(.+)\.md$/u;
const NUMBER = /^\d+(?:\.\d+)?$/u;
const PAIR = /^([A-Za-z_]+)\s*:\s*(.*)$/u;
const LEADING_SPACE = /^\s+/u;

const KNOWN_FIELDS = new Set([
  "harness",
  "model",
  "effort",
  "skills",
  "mcp",
  "role",
  "budget",
  "lands",
  "deny",
  "use_instead",
  "may_start",
  "account",
  "description",
  "starting_set",
  "fresh_context",
]);

/** `{ usd: 2, per: day }`, or the same pairs indented under the key. */
const budgetOf = (line: FrontMatterLine): DelegateBudget | string => {
  const flow = line.value.trim();
  const pairs = flow.startsWith("{")
    ? flow.replace(/^\{|\}$/gu, "").split(",")
    : line.under.map((under) => under.replace(LEADING_SPACE, ""));
  const budget: DelegateBudget = {};
  for (const raw of pairs.map((pair) => pair.trim()).filter(Boolean)) {
    const pair = PAIR.exec(raw);
    if (!pair) {
      return `budget: “${raw}” is not a key: value pair`;
    }
    const [, key, value] = pair;
    if (key === "per") {
      if (!isOneOf(BUDGET_PERIODS, value)) {
        return `budget: per is one of ${BUDGET_PERIODS.join(", ")}, not “${value}”`;
      }
      budget.per = value;
    } else if (key === "usd" || key === "turns" || key === "minutes") {
      if (!(NUMBER.test(value) && Number(value) > 0)) {
        return `budget: ${key} is a positive number, not “${value}”`;
      }
      budget[key] = Number(value);
    } else {
      return `budget: “${key}” is not a limit; use usd, turns, minutes and per`;
    }
  }
  return budget;
};

/**
 * `use_instead:` as `{ WebSearch: crw_search }`, or the same pairs indented
 * under the key: each denied name (Claude's, which may hold `-`, `*` and
 * `__`) and the tool to use instead, or why a pair does not read.
 */
const useInsteadOf = (
  line: FrontMatterLine
): Record<string, string> | string => {
  const flow = line.value.trim();
  const pairs = flow.startsWith("{")
    ? flow.replace(/^\{|\}$/gu, "").split(",")
    : line.under.map((under) => under.replace(LEADING_SPACE, ""));
  const instead: Record<string, string> = {};
  for (const raw of pairs.map((pair) => pair.trim()).filter(Boolean)) {
    const colon = raw.indexOf(":");
    const tool = raw.slice(0, colon).trim();
    const replacement = raw.slice(colon + 1).trim();
    if (colon < 0 || !tool || !replacement) {
      return delegateTypesWords.problemUseInsteadPair(raw);
    }
    instead[tool] = replacement;
  }
  return instead;
};

/** `deny:` and `use_instead:` as a type's `denyTools` and `useInstead`, each only where it names one, or why `use_instead` does not read. */
const denialsOf = (
  fields: ReturnType<typeof fieldsOf>
): Pick<DelegateType, "denyTools" | "useInstead"> | string => {
  const deny = fields.list("deny");
  const line = fields.line("use_instead");
  const useInstead = line ? useInsteadOf(line) : undefined;
  if (typeof useInstead === "string") {
    return useInstead;
  }
  return {
    ...(deny?.length ? { denyTools: deny } : {}),
    ...(useInstead && Object.keys(useInstead).length > 0 ? { useInstead } : {}),
  };
};

/**
 * `starting_set:` with its `skills` and `servers` lists on the lines under it,
 * read as a project's starting-set file reads them (project-starting-set.ts),
 * or why it does not read.
 */
const startingSetOf = (line: FrontMatterLine): StartingSet | string => {
  const under = line.under.filter((raw) => raw.trim() !== "");
  if (line.value.trim() !== "" || under.length === 0) {
    return delegateTypesWords.problemStartingSetForm;
  }
  const indent = Math.min(
    ...under.map((raw) => LEADING_SPACE.exec(raw)?.[0].length ?? 0)
  );
  const block = frontMatterBlock(
    `---\n${under.map((raw) => raw.slice(indent)).join("\n")}\n---\n`
  );
  const read = startingSetOfLines(block?.lines ?? [], "starting_set");
  return read.ok ? read.set : `starting_set: ${read.problems.join(" ")}`;
};

/** A type file's known fields, read as front matter writes them, and the keys it had no use for. */
const fieldsOf = (lines: FrontMatterLine[]) => {
  const fields = new Map<string, FrontMatterLine>();
  const ignored: string[] = [];
  for (const line of lines) {
    if (line.key === undefined) {
      continue;
    }
    if (KNOWN_FIELDS.has(line.key)) {
      fields.set(line.key, line);
    } else {
      ignored.push(line.key);
    }
  }
  return {
    ignored,
    line: (key: string): FrontMatterLine | undefined => fields.get(key),
    scalar: (key: string): string | undefined => {
      const line = fields.get(key);
      return line ? (scalarOf(line) ?? undefined) : undefined;
    },
    list: (key: string): string[] | undefined => {
      const line = fields.get(key);
      return line ? listOf(line) : undefined;
    },
  };
};

/** `fresh_context:` read as a flag (core `DelegateType.freshContext`), or why it does not read. */
const freshContextOf = (
  fields: ReturnType<typeof fieldsOf>
): boolean | string => {
  const fresh = fields.scalar("fresh_context");
  if (fresh === undefined || fresh === "false") {
    return false;
  }
  return fresh === "true"
    ? true
    : `fresh_context is true or false, not “${fresh}”`;
};

/** The fields only a project type has, or why one of them is wrong. */
const projectFieldsOf = (
  fields: ReturnType<typeof fieldsOf>
):
  | string
  | Pick<
      CatalogType,
      | "budget"
      | "lands"
      | "connections"
      | "role"
      | "mayStart"
      | "startingSet"
      | "freshContext"
    > => {
  const role = fields.scalar("role");
  if (role === "trimmer") {
    return delegateTypesWords.problemTrimmerRole;
  }
  if (!(role === undefined || isOneOf(TYPE_ROLES, role))) {
    return `role is one of ${TYPE_ROLES.join(", ")}, not “${role}”`;
  }
  const lands = fields.scalar("lands");
  if (!(lands === undefined || isOneOf(LANDS_MODES, lands))) {
    return `lands is one of ${LANDS_MODES.join(", ")}, not “${lands}”`;
  }
  const fresh = freshContextOf(fields);
  if (typeof fresh === "string") {
    return fresh;
  }
  // `may_start: any` reads as the list `[any]`.
  const mayStart = fields.list("may_start");
  const mayStartWrong = mayStart ? mayStartProblem(mayStart) : undefined;
  if (mayStartWrong) {
    return `may_start: ${mayStartWrong}`;
  }
  const budgetLine = fields.line("budget");
  const budget = budgetLine ? budgetOf(budgetLine) : undefined;
  if (typeof budget === "string") {
    return budget;
  }
  const setLine = fields.line("starting_set");
  const startingSet = setLine ? startingSetOf(setLine) : undefined;
  if (typeof startingSet === "string") {
    return startingSet;
  }
  // `mcp:` names connections (§5.1): the hub calls them, the session never
  // holds their keys.
  const connections = fields.list("mcp");
  return {
    ...(connections?.length ? { connections } : {}),
    ...(role ? { role } : {}),
    ...(budget && Object.keys(budget).length > 0 ? { budget } : {}),
    ...(lands ? { lands } : {}),
    ...(mayStart?.length ? { mayStart } : {}),
    ...(startingSet ? { startingSet } : {}),
    ...(fresh ? { freshContext: true } : {}),
  };
};

/** One file's type, or why it is not one; `ignored` names fields it had no use for. */
const parseTypeFile = (
  name: string,
  path: string,
  content: string
): { type?: CatalogType; problem?: string; ignored: string[] } => {
  if (!DELEGATE_TYPE_NAME.test(name)) {
    return {
      problem: `“${name}” is not a type name: lowercase letters, digits and hyphens, starting with a letter`,
      ignored: [],
    };
  }
  const block = frontMatterBlock(content);
  if (!block) {
    return {
      problem: "the file has no front matter (a --- block on top)",
      ignored: [],
    };
  }
  const fields = fieldsOf(block.lines);
  const { ignored } = fields;
  const named = fields.scalar("harness");
  if (!named) {
    return {
      problem: "the front matter names no harness: claude, opencode or pi",
      ignored,
    };
  }
  const harness = harnessNamed(named);
  if (!harness) {
    return { problem: delegateTypesWords.problemHarness(named), ignored };
  }
  const extra = projectFieldsOf(fields);
  if (typeof extra === "string") {
    return { problem: extra, ignored };
  }
  const body = block.body.trim();
  const effort = fields.scalar("effort");
  if (!(effort === undefined || isEffortLevel(effort))) {
    return { problem: `“${effort}” is not an effort level`, ignored };
  }
  const skills = fields.list("skills");
  const denials = denialsOf(fields);
  if (typeof denials === "string") {
    return { problem: denials, ignored };
  }
  const account = fields.scalar("account");
  const draft: DelegateType = {
    name,
    description: fields.scalar("description") ?? body,
    harness,
    model: fields.scalar("model") ?? "",
    ...(effort ? { effort } : {}),
    ...(skills?.length ? { skills } : {}),
    ...denials,
    ...(account ? { account } : {}),
    ...(extra.connections ? { connections: extra.connections } : {}),
    ...(extra.mayStart ? { mayStart: extra.mayStart } : {}),
    ...(extra.startingSet ? { startingSet: extra.startingSet } : {}),
  };
  const misfit = delegateTypeProblem(draft);
  if (misfit) {
    return { problem: misfit, ignored };
  }
  return {
    type: {
      ...draft,
      ...extra,
      source: "project",
      path,
    },
    ignored,
  };
};

/** The words naming the fields a type file had no use for. */
const ignoredWords = (ignored: string[]): string =>
  `ignored ${ignored.map((key) => `“${key}”`).join(", ")}: a type reads harness, model, effort, skills, mcp, role, budget, lands, deny, use_instead, may_start, account, starting_set, fresh_context and description`;

/**
 * Whether `path` in a project's or an area's folder is a type file
 * (`delegates/<name>.md`): a commit that writes or takes one moves the
 * types its folder's sessions resolve (server.ts tells the tool lists).
 */
export const isTypeFile = (path: string): boolean =>
  path.startsWith(`${DELEGATES}/`) &&
  TYPE_FILE.test(path.slice(DELEGATES.length + 1));

/**
 * Why `content` written at `path` (`delegates/<name>.md`) would not make a
 * type whole, or nothing when it would: what Caw's proposed type is checked
 * against before the person sees it (type-proposals.ts `proposeType`).
 */
export const typeFileProblem = (
  path: string,
  content: string
): string | undefined => {
  const match = TYPE_FILE.exec(path.slice(DELEGATES.length + 1));
  if (!(path.startsWith(`${DELEGATES}/`) && match)) {
    return `${path} is not a type file: write delegates/<name>.md.`;
  }
  const { problem: misfit, ignored } = parseTypeFile(match[1], path, content);
  return misfit ?? (ignored.length > 0 ? ignoredWords(ignored) : undefined);
};

/**
 * Every type the project's `delegates/` folder holds, in name order, with
 * what kept the others out. A project without a folder, or without that
 * folder, has none. Links and anything over the folder's file limit are
 * refused: the folder's files are read whole, and only its own.
 */
const readFolderTypes = (
  folder: string,
  source: Exclude<SettingSource, "fleet">
): DelegateCatalog => {
  const types: CatalogType[] = [];
  const problems: TypeFileProblem[] = [];
  let dir: string;
  const root = projectRoot(folder);
  if (root instanceof ElysiaStatus) {
    return { types, problems };
  }
  try {
    dir = join(root, DELEGATES);
    if (!lstatSync(dir).isDirectory()) {
      return { types, problems };
    }
  } catch {
    return { types, problems };
  }
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return { types, problems };
  }
  for (const file of names) {
    const match = TYPE_FILE.exec(file);
    if (!match) {
      continue;
    }
    const path = `${DELEGATES}/${file}`;
    const full = join(dir, file);
    const info = lstatSync(full);
    if (!info.isFile()) {
      problems.push({
        path,
        problem: "not a plain file (a link or a folder)",
        source,
      });
      continue;
    }
    if (info.size > FOLDER_FILE_LIMIT) {
      problems.push({ path, problem: "larger than the folder reads", source });
      continue;
    }
    const {
      type,
      problem: misfit,
      ignored,
    } = parseTypeFile(match[1], path, readFileSync(full, "utf8"));
    if (misfit) {
      problems.push({ path, problem: misfit, source });
    }
    if (ignored.length > 0) {
      problems.push({ path, problem: ignoredWords(ignored), source });
    }
    if (type) {
      types.push({ ...type, source });
    }
  }
  return { types, problems };
};

/** The catalog, resolver and route surface over the fleet's types and each project's. */
export interface ProjectDelegateTypes {
  /** The project's types, its area's they leave unshadowed, then the fleet's either leaves, with what kept files out. */
  readonly catalog: (projectId: string | null | undefined) => DelegateCatalog;
  /** One name, as a session of that project resolves it: its project's type first. */
  readonly resolveTypeFor: (
    projectId: string | null | undefined,
    name: string
  ) => CatalogType | undefined;
  /** What a session of that project may name: project types, then its area's, then the fleet's, each unshadowed. */
  readonly typesFor: (projectId: string | null | undefined) => CatalogType[];
}

export const makeProjectDelegateTypes = (
  fleet: Pick<DelegateTypesShape, "list">,
  /** The area a project sits in now; null: none. */
  areaOf: (projectId: string) => string | null
): ProjectDelegateTypes => {
  const catalog = (projectId: string | null | undefined): DelegateCatalog => {
    const fleetTypes: CatalogType[] = fleet
      .list()
      .map((type) => ({ ...type, source: "fleet" as const }));
    if (!projectId) {
      return { types: fleetTypes, problems: [] };
    }
    const areaId = areaOf(projectId);
    const layers = [
      readFolderTypes(projectId, "project"),
      ...(areaId ? [readFolderTypes(areaFolder(areaId), "area")] : []),
      { types: fleetTypes, problems: [] },
    ];
    // Each layer's types that no layer above names; each marked when it
    // replaces one below.
    const types: CatalogType[] = [];
    const named = new Set<string>();
    layers.forEach((layer, at) => {
      const below = new Set(
        layers.slice(at + 1).flatMap((one) => one.types.map((t) => t.name))
      );
      for (const type of layer.types) {
        if (named.has(type.name)) {
          continue;
        }
        types.push(below.has(type.name) ? { ...type, shadows: true } : type);
      }
      for (const type of layer.types) {
        named.add(type.name);
      }
    });
    return { types, problems: layers.flatMap((layer) => layer.problems) };
  };
  const typesFor = (projectId: string | null | undefined): CatalogType[] =>
    catalog(projectId).types;
  return {
    catalog,
    typesFor,
    resolveTypeFor: (projectId, name) =>
      typesFor(projectId).find((type) => type.name === name),
  };
};

/**
 * The catalog a session of project `id` sees, and the files under
 * `delegates/` that did not make a type; the problem when the hub keeps no
 * such project. The route answers it, and a session's tools read it directly.
 */
export const catalogOfProject =
  (
    types: Pick<ProjectDelegateTypes, "catalog">,
    projectExists: (id: string) => boolean
  ) =>
  (id: string) =>
    projectExists(id)
      ? types.catalog(id)
      : problem(404, {
          code: "no-project",
          detail: `The hub keeps no project ${id}.`,
        });

/** `GET /api/projects/:id/delegate-types`: {@link catalogOfProject}. */
export const projectDelegateTypesRoutes = (
  types: ProjectDelegateTypes,
  projectExists: (id: string) => boolean
) => {
  const catalogOf = catalogOfProject(types, projectExists);
  return new Elysia().get("/api/projects/:id/delegate-types", ({ params }) =>
    catalogOf(params.id)
  );
};
