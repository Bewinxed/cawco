/**
 * A project's design system on disk (Projects spec §5.7, "Design files, as
 * needed"): the `design/` folder a builder session makes from the project's
 * own material, and the one way it is written, the `design_write` tool.
 *
 * Where it lives (owner, 2026-10-16, Q1): at the root of the project's
 * repository, so every place and workspace has it; in the project's folder
 * on the hub when that folder is where the session works, committed there
 * as any folder write is. A session in its live workspace's clone writes
 * design/ there, and it lands with its work item; a session anywhere else
 * writes the project's landed branch on origin, never the checkout it
 * stands in ({@link landedStore}).
 *
 * The folder contract, for a system whose tokens are DTCG files:
 *   DESIGN.md              the prose guide: the visual-foundations answers, rules, recipes
 *   tokens.resolver.json   the DTCG 2025.10 resolver: the base set, then each theme as a
 *                          modifier's context (dtcg-resolver.ts)
 *   tokens.json            the base set, DTCG 2025.10 values, named for the project's own roles
 *   themes/*.tokens.json   each context's overrides (dark, a coarse pointer…)
 *   tokens.css             generated here from the resolver on every write, never by hand
 *   tokens.ts              generated with it: `TokenColor`, `TokenSize`, `TokenFont`, the
 *                          system's names, which a component's props take to be offered them
 *   manifest.json         `sources`: where each token's value came from (the builder's);
 *                          `tune`: each scale's steps Tune moves a value through, when
 *                          listed (core stage-tune.ts `TuneScales`);
 *                          `files`: the fingerprint of every file CawCo wrote (the hub's)
 *   SKILL.md               routes any harness to the system
 *   specimens/index.html   the Foundations page, on ../tokens.css
 *   fonts/ assets/ references/ explorations/   as the work needs them
 *
 * A system whose tokens are the project's Tailwind v4 theme holds no token
 * file: `manifest.json`'s `tailwind` names the stylesheet the theme is
 * declared in, where the project keeps it (a path from the root), and that
 * stylesheet stays the one place a token is declared. Its parts are
 * DESIGN.md, manifest.json (`tailwind` and `files`, no `sources`: a token's
 * declaration is its source) and SKILL.md. Nothing is generated from the
 * theme: no tokens.css, no tokens.ts. The theme is read with Tailwind's own
 * loader (design-tokens tailwind-theme.ts) only on a write that sets or
 * changes `tailwind`; a token changes in the project's own commit, never
 * through design_write or a proposal.
 *
 * Every write settles the token files (a recipe token's static `$value`
 * computed, design-tokens.ts `settle`) and checks them against the DTCG
 * schemas. Regeneration never overwrites a file the person edited: a file
 * whose bytes no longer match the fingerprint CawCo recorded when it wrote
 * it (or that CawCo never wrote) is kept as it is and listed as kept; only a
 * proposal, whose diff against their words the person approves, changes it. No
 * preset, no fixed token vocabulary, no scan of values (plan §4): the one
 * deterministic step is generating tokens.css and tokens.ts, a build, not a
 * judgment.
 *
 * Changes arrive as proposals the person approves, as delegate type proposals do
 * (spec §5.7). Only in a session's own live workspace clone is a system
 * written at once, while it is that session's build: none on the clone's
 * base branch on origin, or one its own open task landed
 * ({@link ownLandings}); the person judges it in the task's review. Every
 * other `design_write` (to the project's system in a clone, to the
 * project's folder, to the landed branch from any other checkout) writes
 * nothing, and becomes the person's ask in
 * Needs you with its diff (core permission-presentation.ts, the memory
 * proposal's card), kept in `design_proposals` and parked again when the hub
 * starts. Approve writes it through `design_write` where it was proposed and
 * commits it as the person; Deny leaves design/ as it was. One approved into
 * a clone is kept until its change is on the default branch, and the hub
 * writes it there itself when the clone's work item ends without having
 * brought it ({@link createDesignSystem}'s `bring`). The proposing
 * session is told either way. The person's own edits are theirs, never
 * proposals; Caw's folder_write refuses design/ (memory.ts `personsTier`).
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join, posix } from "node:path";
import type { CommandResult } from "@cawco/core/commands/controls";
import type { ArrivingAsk } from "@cawco/core/frames";
import { gitPathOf, TOP_ASKED } from "@cawco/core/git-paths";
import { DESIGN_PROPOSAL_TOOL } from "@cawco/core/permission-presentation";
import { TOOL_ANSWER_CHARS } from "@cawco/core/prompt-budget";
import type { InstanceRow } from "@cawco/core/protocol";
import { startedInOf } from "@cawco/core/protocol";
import {
  GIT_LOCALE,
  ORIGIN_AS_SET,
  SAFE_GIT_SHELL,
} from "@cawco/core/safe-git";
import type { PermissionResult } from "@cawco/core/session-messages";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortSha } from "@cawco/core/short-id";
import { type TuneScales, tuneScalesOf } from "@cawco/core/stage-tune";
import { unstopped } from "@cawco/core/words/ask-lines";
import { askWords } from "@cawco/core/words/asks";
import { lastLines } from "@cawco/core/words/helpers";
import { noticeWords } from "@cawco/core/words/notices";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { FOLDER_FILE_LIMIT } from "@cawco/core/workspace/controls";
import {
  type BuiltTokens,
  buildTokens,
} from "@cawco/design-tokens/design-tokens";
import { resolverFiles, tokensIn } from "@cawco/design-tokens/dtcg-resolver";
import { readTailwindTheme } from "@cawco/design-tokens/tailwind-theme";
import { namedAndMore } from "@cawco/providers/names";
import { Effect, Predicate, Semaphore } from "effect";
import { ElysiaStatus, problem } from "elysia";
import { parsers } from "prettier/plugins/babel";
import { printers } from "prettier/plugins/estree";
import { format } from "prettier/standalone";
import type { DbShape } from "./db";
import type { DesignProposalRow } from "./db/design-checks";
import type { WorkItemRow } from "./db/project-work";
import type { PlaceRow } from "./db/projects";
import { boardTitle } from "./labels";
import { LANDED_BRANCH, onlineCheckouts } from "./landed-branch";
import type { HubLifetimeShape } from "./lifetime";
import type { PullNow } from "./linked";
import { awayProblem } from "./machine-answers";
import { machineName } from "./machine-name";
import {
  folderContent,
  projectRoot,
  readFolderBytes,
  writeFolderFiles,
  YOU,
} from "./project-folder";
import { appliesNow } from "./proposal-base";
import type { AnyProblem, ProblemsOf } from "./refusal";
import type { Tasks } from "./tasks";
import { isLive } from "./work-item-state";
import { isHostFolder } from "./workspaces";

const DESIGN_DIR = "design";
const MANIFEST = "manifest.json";
const TOKENS = "tokens.json";
const RESOLVER = "tokens.resolver.json";
const STYLESHEET = "tokens.css";
const TYPES = "tokens.ts";
const THEMES = "themes";

/** The files every finished system with DTCG token files holds, relative to `design/`. */
const DTCG_PARTS = [
  "DESIGN.md",
  RESOLVER,
  TOKENS,
  STYLESHEET,
  TYPES,
  MANIFEST,
  "SKILL.md",
  "specimens/index.html",
] as const;
/** The files every finished system whose tokens are a Tailwind theme holds: no token file of its own. */
const THEME_PARTS = ["DESIGN.md", MANIFEST, "SKILL.md"] as const;

/** The files a finished system of `manifest`'s kind holds, relative to `design/`. */
const partsOf = (manifest: DesignManifest | undefined): readonly string[] =>
  manifest?.tailwind ? THEME_PARTS : DTCG_PARTS;

const TOP_FILES: ReadonlySet<string> = new Set([
  "DESIGN.md",
  RESOLVER,
  TOKENS,
  MANIFEST,
  "SKILL.md",
]);
const FOLDERS: ReadonlySet<string> = new Set([
  THEMES,
  "specimens",
  "fonts",
  "assets",
  "references",
  "explorations",
]);

/** The comment every project's tokens.css opens with. */
const HEADER = [
  "/* Generated by CawCo from design/tokens.resolver.json (DTCG 2025.10).",
  "   Do not edit: change the token files and write them again with design_write. */",
].join("\n");

/** A project's token system built: the dashboard's generator, in a `tokens` layer, the schemes it has declared. */
const buildDesignTokens = (
  read: (path: string) => Promise<unknown>
): Promise<BuiltTokens> =>
  buildTokens(RESOLVER, read, {
    header: HEADER,
    layer: "tokens",
    colorScheme: true,
    // `.js` for the `.ts`: right under TypeScript's bundler and node16
    // resolution alike.
    typesFrom: "../design/tokens.js",
    typesFromNote:
      "the path from the component's file to design/, ending in tokens.js",
  });

const isTokenFile = (path: string): boolean =>
  path === TOKENS || path === RESOLVER || path.startsWith(`${THEMES}/`);

/** What CawCo records of a file it wrote: its bytes' SHA-256. */
const fingerprint = (bytes: Uint8Array): string =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

interface DesignManifest {
  /** Each file CawCo wrote, relative to `design/`, to its fingerprint. */
  files: Record<string, string>;
  /** Each token's path (`color.ink`) to where its value came from; empty for a Tailwind theme's, whose declarations are their sources. */
  sources: Record<string, string>;
  /** The stylesheet the project's Tailwind theme is declared in, from the root: the system's one token source, when it is one. */
  tailwind?: string;
  /** Each scale's steps Tune moves a value through (core stage-tune.ts `TuneScales`), when the system lists them. */
  tune?: TuneScales;
}

/** A Tailwind theme's path as a manifest names it: from the root, inside it, a stylesheet. */
const TAILWIND_PATH = /\.css$/u;

/** A path's leading `design/` (or `./design/`), which `design_write` drops. */
const DESIGN_PREFIX = /^\.?\/?design\//u;

/**
 * A path as `design_write` takes it, relative to `design/` (a leading
 * `design/` is dropped): one of the contract's top files, or a file inside
 * one of its folders. Undefined with the reason otherwise.
 */
const designPath = (raw: string): { path: string } | { problem: string } => {
  const trimmed = raw.trim().replaceAll("\\", "/");
  const rel = posix.normalize(trimmed.replace(DESIGN_PREFIX, ""));
  if (trimmed.startsWith("/") || rel.startsWith("..") || rel === ".") {
    return {
      problem: `${raw}: name a file inside design/, like DESIGN.md. A file outside it, a Tailwind theme among them, is the project's own code: edit it where it is, in your own commit.`,
    };
  }
  if (rel === STYLESHEET || rel === TYPES) {
    return {
      problem: `${rel} is generated from tokens.json on every write; write tokens.json instead.`,
    };
  }
  const [first, ...rest] = rel.split("/");
  if (rest.length === 0 ? TOP_FILES.has(rel) : FOLDERS.has(first ?? "")) {
    return { path: rel };
  }
  return {
    problem: `${raw} is not part of a design system: write ${[...TOP_FILES].join(", ")}, or a file inside ${[...FOLDERS].map((f) => `${f}/`).join(", ")}.`,
  };
};

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/**
 * A JSON file's bytes as Prettier prints JSON at its defaults (80 columns,
 * two spaces), the shape `bun fmt`, Prettier and Biome leave it in: an
 * object stays open as given, an array that fits goes on one line. So a
 * project's format check passes what CawCo writes; `JSON.stringify` alone
 * opens every array, and failed this repository's `bun fmt --check` on the
 * next push. Bytes that are no JSON come back as they are.
 */
const jsonShaped = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const text = decoder.decode(bytes);
  try {
    JSON.parse(text);
  } catch {
    return bytes;
  }
  return encoder.encode(
    await format(text, { parser: "json", plugins: [{ parsers }, { printers }] })
  );
};

/** The manifest's JSON read: the builder's `sources` and Tune's scales (`tune`) checked, the rest dropped. */
const manifestOf = (
  bytes: Uint8Array,
  problems: string[]
): DesignManifest | undefined => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch (error) {
    problems.push(
      `manifest.json is not JSON: ${error instanceof Error ? error.message : String(error)}`
    );
    return;
  }
  const manifest = Predicate.isObject(parsed) ? parsed : {};
  const { sources, files, tailwind, tune } = manifest;
  const scales = tune === undefined ? undefined : tuneScalesOf(tune);
  if (scales && "problem" in scales) {
    problems.push(scales.problem);
    return;
  }
  const tuned = scales ? { tune: scales.scales } : {};
  if (tailwind !== undefined) {
    const theme = themeManifestOf(tailwind, sources, files, problems);
    return theme && { ...theme, ...tuned };
  }
  if (!Predicate.isObject(sources)) {
    problems.push(
      'manifest.json needs "sources": an object from each token\'s path to where its value came from.'
    );
    return;
  }
  const sourced: Record<string, string> = {};
  const blank: string[] = [];
  for (const [path, source] of Object.entries(sources)) {
    if (typeof source === "string" && source.trim()) {
      sourced[path] = source;
    } else {
      blank.push(path);
    }
  }
  if (blank.length > 0) {
    problems.push(
      `manifest.json's sources for ${blank.join(", ")} are not a sentence: give each the file:line, URL, decision page card or "the person's edit" it came from.`
    );
    return;
  }
  return {
    sources: sourced,
    files: Predicate.isObject(files) ? stringsOf(files) : {},
    ...tuned,
  };
};

/**
 * A manifest naming a Tailwind theme: `tailwind` a stylesheet's path from
 * the root, inside it, and no `sources` (the theme's declarations are its
 * tokens' sources, so a second map of them would go stale on every token
 * commit). Undefined with the problem otherwise.
 */
const themeManifestOf = (
  tailwind: unknown,
  sources: unknown,
  files: unknown,
  problems: string[]
): DesignManifest | undefined => {
  const path =
    typeof tailwind === "string"
      ? posix.normalize(tailwind.trim().replaceAll("\\", "/"))
      : "";
  if (
    !TAILWIND_PATH.test(path) ||
    path.startsWith("/") ||
    path === ".." ||
    path.startsWith("../")
  ) {
    problems.push(
      'manifest.json\'s "tailwind" is the stylesheet the project\'s Tailwind theme is declared in: a path from the root of the repository, inside it, ending .css, like "src/app.css".'
    );
    return;
  }
  if (Predicate.isObject(sources) && Object.keys(sources).length > 0) {
    problems.push(
      `manifest.json names a Tailwind theme, so it has no "sources": each token's declaration in ${path} is its source. Leave "sources" out.`
    );
    return;
  }
  return {
    tailwind: path,
    sources: {},
    files: Predicate.isObject(files) ? stringsOf(files) : {},
  };
};

/** `record`'s string values, by key; any other is left out. */
const stringsOf = (record: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(record).flatMap(([key, value]): [string, string][] =>
      typeof value === "string" ? [[key, value]] : []
    )
  );

/** The statuses a project folder's read, and its write, answer problems with (project-folder.ts), read off its functions. */
type FolderReadStatus = Extract<
  Awaited<ReturnType<typeof readFolderBytes>>,
  { readonly "~status": true }
>["status"];
type FolderWriteStatus = Extract<
  Awaited<ReturnType<typeof writeFolderFiles>>,
  { readonly "~status": true }
>["status"];

/** Where a system is written: the files it holds now, and how to write more. */
export interface DesignStore {
  /** Commits design/ as it stands, with `message`; answers the commit (the one there when nothing changed). */
  commit: (
    message: string
  ) => Promise<
    | string
    | ReturnType<
        typeof problem<502, { code: "design-not-committed"; detail: string }>
      >
  >;
  /** Each path's bytes now (relative to `design/`), or null when there is none. */
  read: (
    paths: string[]
  ) => Promise<
    | Map<string, Uint8Array | null>
    | ReturnType<
        typeof problem<502, { code: "design-not-read"; detail: string }>
      >
    | ReturnType<
        typeof problem<
          FolderReadStatus,
          { code: "design-folder-unread"; detail: string }
        >
      >
  >;
  /**
   * A file's bytes from anywhere in the place the session works (its
   * repository, or the project's folder), by a path from that root or an
   * absolute one inside it: a `design_write` file's `from`, and each
   * stylesheet a Tailwind theme loads. `design-source-missing` when there
   * is no such file.
   */
  source: (
    path: string
  ) => Promise<
    | Uint8Array
    | ReturnType<
        typeof problem<404, { code: "design-source-missing"; detail: string }>
      >
    | ReturnType<
        typeof problem<400, { code: "design-source-outside"; detail: string }>
      >
    | ReturnType<
        typeof problem<400, { code: "design-source-unread"; detail: string }>
      >
    | ReturnType<
        typeof problem<
          FolderReadStatus,
          { code: "design-source-unread"; detail: string }
        >
      >
  >;
  /** Said to the session and the person: where design/ is written. */
  where: string;
  /** Writes every file, or none. */
  write: (files: { path: string; bytes: Uint8Array }[]) => Promise<
    | undefined
    | ReturnType<
        typeof problem<
          502,
          {
            code:
              | "design-not-written"
              | "design-push-refused"
              | "design-branch-refused";
            detail: string;
          }
        >
      >
    | ReturnType<
        typeof problem<
          FolderWriteStatus,
          { code: "design-folder-unwritten"; detail: string }
        >
      >
  >;
}

export interface DesignFile {
  /**
   * A proposal's: what design/ held of the file when it was proposed, in
   * the file's own encoding ("" for a file it makes), the base the one
   * rule merges from (proposal-base.ts).
   */
  before?: string;
  content: string;
  encoding?: "utf8" | "base64";
  path: string;
}

/**
 * A file as `design_write` takes it: its `content`, or `from`, a file where
 * the session works whose bytes the hub reads ({@link DesignStore.source}),
 * so a font or a clip never passes through the model or a shell argument.
 */
export type DesignFileIn = Omit<DesignFile, "content"> & {
  content?: string;
  from?: string;
};

/** A path inside `root`, from it: relative, or absolute under it; undefined when it leaves it. */
const insideRoot = (root: string, raw: string): string | undefined => {
  const trimmed = raw.trim().replaceAll("\\", "/");
  const rel = posix.normalize(
    trimmed.startsWith(`${root}/`) ? trimmed.slice(root.length + 1) : trimmed
  );
  return rel.startsWith("/") ||
    rel === "." ||
    rel === ".." ||
    rel.startsWith("../")
    ? undefined
    : rel;
};

/**
 * The call's files with each `from` read where the session works, as base64
 * content: what is planned, what a proposal keeps and what Approve writes.
 * Answers a problem whole, every one named, when one does not hold.
 */
const withSources = async (store: DesignStore, files: DesignFileIn[]) => {
  const problems: string[] = [];
  const out: DesignFile[] = [];
  for (const file of files) {
    if ((file.content === undefined) === (file.from === undefined)) {
      problems.push(`${file.path}: give its content or from, one of the two.`);
      continue;
    }
    if (file.content !== undefined) {
      out.push({ ...file, content: file.content });
      continue;
    }
    const bytes = await store.source(file.from ?? "");
    if (bytes instanceof ElysiaStatus) {
      problems.push(`${file.path}: ${bytes.response.detail}`);
      continue;
    }
    out.push({
      path: file.path,
      content: Buffer.from(bytes).toString("base64"),
      encoding: "base64",
    });
  }
  if (problems.length > 0) {
    return problem(400, {
      code: "design-source-unfit",
      detail: `Nothing was written. ${problems.join(" ")}`,
    });
  }
  return out;
};

export interface DesignWritten {
  kept: { path: string; why: string }[];
  /** The contract's parts still missing after this write. */
  missing: string[];
  /** The Tailwind theme this write made the system's token source, as Tailwind loaded it: its path and how many theme variables it holds. */
  tokens?: { tailwind: string; count: number };
  where: string;
  written: string[];
}

const KEPT_WHY =
  "The person changed it since CawCo wrote it (or CawCo never wrote it), so it stays as they have it. Say in your hand-in what you would change in it.";

/** The call's files by their path in `design/`; a problem whole, every one named, when one does not hold. */
const incomingFiles = (files: DesignFile[]) => {
  const problems: string[] = [];
  const incoming = new Map<string, Uint8Array>();
  for (const file of files) {
    const named = designPath(file.path);
    if ("problem" in named) {
      problems.push(named.problem);
      continue;
    }
    const body = folderContent(file.content, file.encoding);
    if (body instanceof ElysiaStatus) {
      problems.push(`${named.path}: ${body.response.detail}`);
      continue;
    }
    incoming.set(
      named.path,
      typeof body === "string" ? encoder.encode(body) : body
    );
  }
  if (problems.length > 0) {
    return problem(400, {
      code: "design-path-unfit",
      detail: `Nothing was written. ${problems.join(" ")}`,
    });
  }
  return incoming;
};

/** A store's read that failed: the machine's, or the folder's. */
type Unread = Exclude<
  Awaited<ReturnType<DesignStore["read"]>>,
  Map<string, Uint8Array | null>
>;

/** The files the resolver's bytes name (dtcg-resolver.ts `resolverFiles`); none when they are no JSON, which the build then says. */
const namedBy = (resolver: Uint8Array): string[] => {
  try {
    const doc: unknown = JSON.parse(decoder.decode(resolver));
    return resolverFiles(RESOLVER, doc);
  } catch {
    return [];
  }
};

/**
 * The resolver and every file it names, as the files will hold them, each
 * that is there: what the token builder reads. A file the store could not
 * read is that problem.
 */
const tokenFilesOf = async (
  file: (path: string) => Promise<Uint8Array | null | Unread>
): Promise<Map<string, Uint8Array> | Unread> => {
  const held = new Map<string, Uint8Array>();
  const resolver = await file(RESOLVER);
  if (resolver instanceof ElysiaStatus) {
    return resolver;
  }
  if (!resolver) {
    return held;
  }
  held.set(RESOLVER, resolver);
  for (const path of namedBy(resolver)) {
    const bytes = await file(path);
    if (bytes instanceof ElysiaStatus) {
      return bytes;
    }
    if (bytes) {
      held.set(path, bytes);
    }
  }
  return held;
};

/**
 * The token system built from what the files will hold (the call's writes
 * over what is there), once every token has its source; the problems said
 * otherwise. Its files are read before it builds ({@link tokenFilesOf}),
 * so a file the store could not read is that problem, answered as it is.
 */
const systemOf = async (
  file: (path: string) => Promise<Uint8Array | null | Unread>,
  manifest: DesignManifest,
  problems: string[]
) => {
  const held = await tokenFilesOf(file);
  if (held instanceof ElysiaStatus) {
    return held;
  }
  try {
    // The builder reads what is held: a file it names that is not there stops it, in those words.
    const built = await buildDesignTokens((path) => {
      const bytes = held.get(path);
      if (!bytes) {
        throw new Error(
          `${path} is named by ${RESOLVER} but is not in design/`
        );
      }
      const doc: unknown = JSON.parse(decoder.decode(bytes));
      return Promise.resolve(doc);
    });
    const unsourced = [...built.system.files]
      .filter(([path]) => path !== RESOLVER)
      .flatMap(([, json]) => [...tokensIn(json)].map((token) => token.path))
      .filter((path, at, all) => all.indexOf(path) === at)
      .filter((path) => !manifest.sources[path]?.trim());
    if (unsourced.length > 0) {
      problems.push(
        `These tokens have no source in manifest.json: ${unsourced.join(", ")}. Every value traces to something you read, a decision page card, or the person's edit.`
      );
    }
    return built;
  } catch (error) {
    problems.push(
      `The tokens do not build: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * The token system the files will hold, built, when there is one: the
 * problem said (in `problems`) when token files come without the resolver,
 * or before any manifest.
 */
const tokensOf = async (at: {
  contentOf: (path: string) => Promise<Uint8Array | null | Unread>;
  /** Whether `path` is in `paths`' files as the write leaves them. */
  there: (path: string) => boolean;
  hasManifest: boolean;
  manifest: DesignManifest | undefined;
  paths: string[];
  problems: string[];
}) => {
  const hasTokens = at.paths.filter(isTokenFile).some(at.there);
  const resolverThere = at.there(RESOLVER);
  if (hasTokens && !resolverThere) {
    at.problems.push(
      `Write ${RESOLVER} with the token files: it names the base set and each theme's file.`
    );
  }
  if (hasTokens && at.manifest && !at.hasManifest) {
    at.problems.push(
      "Write manifest.json first, or in the same call: every token needs its source."
    );
  }
  return resolverThere && at.manifest
    ? await systemOf(at.contentOf, at.manifest, at.problems)
    : undefined;
};

/** What a write would put in design/, worked out and not yet written. */
interface DesignPlan {
  kept: Set<string>;
  /** The manifest the write leaves. */
  manifest: DesignManifest;
  out: { path: string; bytes: Uint8Array }[];
  /** Whether a path holds a file once `out` is written. */
  there: (path: string) => boolean;
  /** The Tailwind theme the write made the token source, as it loaded. */
  tokens?: DesignWritten["tokens"];
}

/** A stylesheet the store could not read, as it answered: not the theme's fault, so answered as it is. */
type SheetUnread = Exclude<
  Awaited<ReturnType<DesignStore["source"]>>,
  Uint8Array
>;

/**
 * A Tailwind theme read where the session works ({@link DesignStore.source}):
 * its count of theme variables, or the problem said in `problems` when it
 * does not load or declares none. A stylesheet the store could not read
 * (its machine, its size) is that problem, answered as it is.
 */
const themeOf = async (
  store: DesignStore,
  path: string,
  problems: string[]
): Promise<DesignWritten["tokens"] | SheetUnread> => {
  let unread: SheetUnread | undefined;
  try {
    const theme = await readTailwindTheme(path, async (sheet) => {
      const bytes = await store.source(sheet);
      if (!(bytes instanceof ElysiaStatus)) {
        return decoder.decode(bytes);
      }
      if (bytes.response.code === "design-source-missing") {
        return;
      }
      unread = bytes;
      throw SHEET_UNREAD;
    });
    if (theme.tokens.length === 0) {
      problems.push(
        `${path} declares no theme variables: name the stylesheet that holds the project's @theme or imports tailwindcss.`
      );
      return;
    }
    return { tailwind: path, count: theme.tokens.length };
  } catch (error) {
    if (unread) {
      return unread;
    }
    problems.push(
      `The Tailwind theme at ${path} does not load: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};
/** What stops Tailwind's load when the store could not read a stylesheet: {@link themeOf} answers the store's problem. */
const SHEET_UNREAD = new Error("a stylesheet could not be read");

/**
 * The problems of token files in a system whose tokens are a Tailwind theme:
 * one the call writes, or one design/ holds.
 */
const themeTokenFiles = (
  tailwind: string,
  at: { incoming: Iterable<string>; now: (path: string) => Uint8Array | null }
): string[] => {
  const files = [
    ...[...at.incoming].filter(isTokenFile),
    ...[TOKENS, RESOLVER].filter((path) => at.now(path) !== null),
  ].filter((path, index, all) => all.indexOf(path) === index);
  return files.length > 0
    ? [
        `This system's tokens are the Tailwind theme at ${tailwind}, so design/ holds no token file (${files.map((path) => `${DESIGN_DIR}/${path}`).join(", ")}). Change a token there, in your own commit.`,
      ]
    : [];
};

/**
 * What a build settled and generated, put among the writes: settled token
 * values go into the files the call wrote and into CawCo's own files it
 * left, never into the person's; each generated file is written when it
 * changed and kept when the person's.
 */
const settle = (
  built: BuiltTokens | undefined,
  at: {
    kept: Set<string>;
    now: (path: string) => Uint8Array | null;
    theirs: (path: string) => boolean;
    writes: Map<string, Uint8Array>;
  }
): void => {
  for (const [path, json] of built?.changed ?? []) {
    if (!(at.kept.has(path) || at.theirs(path))) {
      at.writes.set(path, encoder.encode(`${JSON.stringify(json, null, 2)}\n`));
    }
  }
  const generated: [string, string][] = built
    ? [
        [STYLESHEET, built.css],
        [TYPES, built.types],
      ]
    : [];
  for (const [path, text] of generated) {
    const bytes = encoder.encode(text);
    const before = at.now(path);
    if (at.theirs(path)) {
      at.kept.add(path);
    } else if (!(before && Buffer.from(before).equals(bytes))) {
      at.writes.set(path, bytes);
    }
  }
};

/**
 * The files a write puts down: each of `writes`, then the hub's ledger
 * (manifest.json), the fingerprint of every file CawCo wrote as of this
 * write, under the token source `manifest` names (a theme's path, or DTCG
 * files' `sources`). Every JSON file is shaped first ({@link jsonShaped}),
 * so each fingerprint is of the bytes written.
 */
const withLedger = async (
  given: Map<string, Uint8Array>,
  recorded: DesignManifest,
  manifest: DesignManifest
) => {
  const writes = new Map<string, Uint8Array>();
  for (const [path, bytes] of given) {
    writes.set(path, path.endsWith(".json") ? await jsonShaped(bytes) : bytes);
  }
  const fingerprints = { ...recorded.files };
  for (const [path, bytes] of writes) {
    fingerprints[path] = fingerprint(bytes);
  }
  const files = Object.fromEntries(
    Object.entries(fingerprints).sort(([a], [b]) => a.localeCompare(b))
  );
  const tuned = manifest.tune ? { tune: manifest.tune } : {};
  const ledger = manifest.tailwind
    ? { tailwind: manifest.tailwind, ...tuned, files }
    : { sources: manifest.sources, ...tuned, files };
  return [
    ...[...writes].map(([path, bytes]) => ({ path, bytes })),
    {
      path: MANIFEST,
      bytes: await jsonShaped(
        encoder.encode(`${JSON.stringify(ledger, null, 2)}\n`)
      ),
    },
  ];
};

/**
 * A file's bytes as the write leaves it: the call's, else what design/ held
 * when the write was read, else the store's own reading of it (a theme file
 * the resolver names that neither had).
 */
const contentAfter = async (
  store: DesignStore,
  files: {
    current: Map<string, Uint8Array | null>;
    writes: Map<string, Uint8Array>;
  },
  path: string
) => {
  const written = files.writes.get(path);
  if (written) {
    return written;
  }
  if (files.current.has(path)) {
    return files.current.get(path) ?? null;
  }
  const read = await store.read([path]);
  return read instanceof ElysiaStatus ? read : (read.get(path) ?? null);
};

/**
 * What writing `files` into a system would write: the person's files kept,
 * tokens.json checked against the manifest (every token has a source),
 * tokens.css generated from it, the manifest's fingerprints recorded; for a
 * system whose tokens are a Tailwind theme, no token file, and the theme
 * loaded when the write names it anew. A problem whole, with every one,
 * when a path, the manifest or the tokens do not hold.
 */
const planDesign = async (
  store: DesignStore,
  files: DesignFile[],
  /** The person reads the change before it is written (a proposal): a file they edited is changed as proposed, since its diff is against their own words. */
  reviewed = false
) => {
  const incoming = incomingFiles(files);
  if (incoming instanceof ElysiaStatus) {
    return incoming;
  }
  const problems: string[] = [];
  // Every part either kind of system holds: its kind is the manifest's, not read yet.
  const current = await store.read([
    ...new Set([...DTCG_PARTS, ...incoming.keys()]),
  ]);
  if (current instanceof ElysiaStatus) {
    return current;
  }
  const now = (path: string) => current.get(path) ?? null;
  const recordedBytes = now(MANIFEST);
  const recorded = recordedBytes
    ? (manifestOf(recordedBytes, []) ?? { sources: {}, files: {} })
    : { sources: {}, files: {} };
  /** The person's: there, and not as CawCo last wrote it; none of a proposal's own files, which they read. */
  const theirs = (path: string): boolean => {
    const bytes = now(path);
    return (
      bytes !== null &&
      recorded.files[path] !== fingerprint(bytes) &&
      !(reviewed && incoming.has(path))
    );
  };

  // The manifest is the hub's ledger, merged below; every other file is
  // written unless the person's.
  const others = [...incoming].filter(([path]) => path !== MANIFEST);
  const kept = new Set(
    others.filter(([path]) => theirs(path)).map(([path]) => path)
  );
  const writes = new Map(others.filter(([path]) => !kept.has(path)));

  const given = incoming.get(MANIFEST);
  const manifest = given ? manifestOf(given, problems) : recorded;
  const tailwind = manifest?.tailwind;
  // A theme system's tokens are its theme: no token file is built or
  // settled, and the theme is read only when this write names it anew. A
  // theme a later commit broke is the project's build's to catch, and stops
  // no change to DESIGN.md.
  if (tailwind) {
    problems.push(
      ...themeTokenFiles(tailwind, { incoming: incoming.keys(), now })
    );
  }
  const tokens =
    tailwind && !(recordedBytes && recorded.tailwind === tailwind)
      ? await themeOf(store, tailwind, problems)
      : undefined;
  if (tokens instanceof ElysiaStatus) {
    return tokens;
  }
  const built = tailwind
    ? undefined
    : await tokensOf({
        contentOf: (path) => contentAfter(store, { writes, current }, path),
        there: (path) => writes.has(path) || now(path) !== null,
        hasManifest: Boolean(given || recordedBytes),
        manifest,
        paths: [...writes.keys(), ...current.keys()],
        problems,
      });
  if (built instanceof ElysiaStatus) {
    return built;
  }
  if (problems.length > 0) {
    return problem(422, {
      code: "design-system-unfit",
      detail: `Nothing was written. ${problems.join(" ")}`,
    });
  }
  settle(built, { kept, writes, now, theirs });
  const left = manifest ?? recorded;
  const out = await withLedger(writes, recorded, left);
  return {
    out,
    kept,
    manifest: left,
    there: (path) =>
      out.some((file) => file.path === path) || now(path) !== null,
    ...(tokens ? { tokens } : {}),
  } satisfies DesignPlan;
};

/** Writes `files` into a system ({@link planDesign}), and says what it wrote and kept. */
const writeDesign = async (
  store: DesignStore,
  files: DesignFile[],
  reviewed = false
) => {
  const plan = await planDesign(store, files, reviewed);
  if (plan instanceof ElysiaStatus) {
    return plan;
  }
  const { out, kept, there, manifest, tokens } = plan;
  const written = await store.write(out);
  if (written instanceof ElysiaStatus) {
    return written;
  }
  return {
    where: store.where,
    written: out.map((file) => `${DESIGN_DIR}/${file.path}`),
    kept: [...kept].map((path) => ({
      path: `${DESIGN_DIR}/${path}`,
      why: KEPT_WHY,
    })),
    missing: partsOf(manifest)
      .filter((path) => !there(path))
      .map((path) => `${DESIGN_DIR}/${path}`),
    ...(tokens ? { tokens } : {}),
  } satisfies DesignWritten;
};

/** The longest a file's text is drawn on a proposal's card. */
const PREVIEW_CHARS = TOOL_ANSWER_CHARS;
/** Bytes that are text: UTF-8 with no NUL. */
const textOf = (bytes: Uint8Array | null): string | null => {
  if (!bytes) {
    return "";
  }
  if (bytes.includes(0)) {
    return null;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8: drawn as binary.
    return null;
  }
};
const drawn = (bytes: Uint8Array | null): string => {
  const text = textOf(bytes);
  if (text === null) {
    return `(binary, ${bytes?.length ?? 0} bytes)\n`;
  }
  return text.length > PREVIEW_CHARS
    ? `${text.slice(0, PREVIEW_CHARS)}\n… (cut here)\n`
    : text;
};

/** A file's path in design/, as a store reads it. */
const inDesign = (path: string): string => {
  const named = designPath(path);
  return "problem" in named ? path : named.path;
};

/** Bytes in the encoding a design file carries: its text, or base64; "" for no file. */
const carried = (
  bytes: Uint8Array | null | undefined,
  encoding: DesignFile["encoding"]
): string => {
  if (!bytes) {
    return "";
  }
  return encoding === "base64"
    ? Buffer.from(bytes).toString("base64")
    : decoder.decode(bytes);
};

/** Each file with what design/ holds of it now, the base it is proposed against. */
const basedOn = async (store: DesignStore, files: DesignFile[]) => {
  const now = await store.read(files.map((file) => inDesign(file.path)));
  if (now instanceof ElysiaStatus) {
    return now;
  }
  return files.map((file) => ({
    ...file,
    before: carried(now.get(inDesign(file.path)), file.encoding),
  }));
};

/**
 * Whether a proposal's files still apply to design/ in `store` (the one
 * rule, proposal-base.ts): the files to write, each its change merged into
 * the file as it is now, or the first path it no longer applies to.
 * Undefined for a proposal kept without its bases.
 */
const appliesAt = async (store: DesignStore, files: DesignFile[]) => {
  if (files.some((file) => file.before === undefined)) {
    return;
  }
  const encodings = new Map(
    files.map((file) => [inDesign(file.path), file.encoding] as const)
  );
  const applies = await appliesNow(
    files.map((file) => ({
      path: inDesign(file.path),
      before: file.before ?? "",
      content: file.content,
    })),
    async (path) => {
      const read = await store.read([path]);
      return read instanceof ElysiaStatus
        ? read
        : carried(read.get(path), encodings.get(path));
    }
  );
  if (applies instanceof ElysiaStatus || "stale" in applies) {
    return applies;
  }
  const merged = new Map(
    applies.writes.map((write) => [write.path, write.content] as const)
  );
  return {
    files: files.map((file) => ({
      ...file,
      content: merged.get(inDesign(file.path)) ?? file.content,
    })),
  };
};

/**
 * What writing `files` would change, drawn for the person: each file it
 * writes, before and after, the hub's ledger (manifest.json) left out when
 * only its fingerprints change. A problem as the write would answer it.
 */
const previewDesign = async (store: DesignStore, files: DesignFile[]) => {
  const plan = await planDesign(store, files, true);
  if (plan instanceof ElysiaStatus) {
    return plan;
  }
  const { out } = plan;
  const before = await store.read(out.map((file) => file.path));
  if (before instanceof ElysiaStatus) {
    return before;
  }
  /** What the manifest says beyond its fingerprints: its token source, a theme's path or DTCG files' sources, and the steps Tune offers. */
  const sourceOf = (bytes: Uint8Array | null | undefined): string => {
    const read = bytes ? manifestOf(bytes, []) : undefined;
    return JSON.stringify(
      read
        ? {
            tailwind: read.tailwind ?? null,
            sources: read.sources,
            tune: read.tune ?? null,
          }
        : null
    );
  };
  return out
    .filter(
      (file) =>
        file.path !== MANIFEST ||
        sourceOf(before.get(MANIFEST)) !== sourceOf(file.bytes)
    )
    .map((file) => ({
      path: `${DESIGN_DIR}/${file.path}`,
      before: drawn(before.get(file.path) ?? null),
      after: drawn(file.bytes),
    }))
    .filter((file) => file.before !== file.after);
};

/**
 * Runs a command on a machine in `cwd`: inside `workspace`'s boundary when
 * one is named (the hub's `runOnMachine`).
 */
export type Run = (
  machineId: string,
  cwd: string,
  cmd: string,
  timeoutMs: number,
  workspace?: WorkspaceRef,
  /** The commit the command moves the workspace's worktree to (hub machine-pause.ts `CommandOptions.moves`). */
  moves?: string
) => Promise<CommandResult>;

/**
 * A repository a system is in: its root on a machine, and, when the root is
 * a live workspace's clone, that workspace. Every command in a live clone
 * runs inside its boundary (core safe-git.ts: "A git call in a live
 * workspace's clone also runs inside the workspace's boundary"): one on the
 * host would write the clone under the boundary's read-only binds, and its
 * guard stops the boundary, the session in it with it.
 */
interface RepositoryAt {
  machineId: string;
  root: string;
  workspace?: WorkspaceRef;
}

/** A command in a repository, where it must run ({@link RepositoryAt}). */
const runIn =
  (run: Run, at: RepositoryAt) =>
  (cmd: string, timeoutMs = COMMAND_MS): Promise<CommandResult> =>
    run(at.machineId, at.root, cmd, timeoutMs, at.workspace);

const COMMAND_MS = 60_000;
/** The exit a repository's `source` read answers when there is no such file. */
const MISSING_EXIT = 3;
/** Base64 per command, well under one shell argument's 128 KiB. */
const CHUNK = 64 * 1024;

/** What a failed command said: `what` could not be done, then the last lines it answered. */
const failedWords = (what: string, result: CommandResult): string =>
  `${what}: ${lastLines((result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode}`).split("\n"), 4, " ")}`;

/** `bytes` at the path `temporary`, in base64 chunks one shell command each; a problem naming `target` when one fails. */
const writeTemporary = async (
  sh: ReturnType<typeof runIn>,
  bytes: Uint8Array,
  temporary: string,
  target: string
) => {
  const text = Buffer.from(bytes).toString("base64");
  const count = Math.max(1, Math.ceil(text.length / CHUNK));
  for (let part = 0; part < count; part += 1) {
    const chunk = text.slice(part * CHUNK, (part + 1) * CHUNK);
    const head =
      part === 0 ? `mkdir -p ${shellQuote(posix.dirname(temporary))} && ` : "";
    const result = await sh(
      `${head}printf %s '${chunk}' | base64 -d ${part === 0 ? ">" : ">>"} ${shellQuote(temporary)}`
    );
    if (result.exitCode !== 0) {
      return problem(502, {
        code: "design-not-written",
        detail: failedWords(`${target} could not be written`, result),
      });
    }
  }
};

/** What an attempt at a task landed on its base: `onto..sha` (work-items.ts `landed`). */
export interface OwnLanding {
  onto: string;
  sha: string;
}

/**
 * What `item`'s task landed on its base while the task is open: each of its
 * attempts' landings (`landings`, db project-work.ts `taskLandings`), every
 * one of an attempt that landed again among them. A system one of them put there is still that task's
 * build, not the project's: its builder's follow-up while the task waits in
 * review writes at once and lands as its first hand-in did, unchecked by a
 * verifier. On nightly 3944 Caw sent a landed build back over its
 * Foundations page's lint warnings, the fix became a proposal against the
 * builder's own system, and its attempt failed. Another task's system, the
 * person's, or one whose task the person closed has none here: changing it
 * stays a proposal and design work on it is verified (b613bafc8: "design_write
 * to the project's system (on the workspace's base branch, …) writes
 * nothing: it parks the person's ask").
 */
export const ownLandings = (
  landings: { onto: string | null; sha: string }[],
  taskOpen: boolean
): OwnLanding[] =>
  taskOpen
    ? landings.flatMap(({ onto, sha }) => (onto ? [{ onto, sha }] : []))
    : [];

/**
 * Whether the newest commit that added design/'s manifest on `base` (in
 * `$add`) lies inside one of `own`'s landings: on its pushed commit, not on
 * the commit it was rebased onto. A landing the clone lacks holds none of it.
 */
const ownTest = (own: OwnLanding[]): string =>
  own.length === 0
    ? "false"
    : own
        .map(
          ({ onto, sha }) =>
            `{ git cat-file -e ${shellQuote(`${sha}^{commit}`)} 2>/dev/null && git merge-base --is-ancestor "$add" ${shellQuote(sha)} && ! git merge-base --is-ancestor "$add" ${shellQuote(onto)}; }`
        )
        .join(" || ");

/**
 * Whether the clone at `at` holds the project's system: its manifest on
 * `base` (the workspace's base branch on origin), not one `own` landed
 * ({@link ownLandings}). A change to the project's system is a proposal;
 * one the session's own work made is its build.
 */
const projectHolds = async (
  run: Run,
  at: RepositoryAt,
  base: string,
  own: OwnLanding[]
) => {
  const manifest = `${DESIGN_DIR}/${MANIFEST}`;
  const result = await runIn(
    run,
    at
  )(
    `${SAFE_GIT_SHELL}git rev-parse --verify -q ${shellQuote(`${base}^{commit}`)} >/dev/null || { echo "${base} is not a commit here" >&2; exit 2; }; if git cat-file -e ${shellQuote(`${base}:${manifest}`)} 2>/dev/null; then add=$(git log -1 --diff-filter=A --format=%H ${shellQuote(base)} -- ${shellQuote(manifest)}); if [ -n "$add" ] && { ${ownTest(own)}; }; then echo own; else echo yes; fi; else echo no; fi`
  );
  if (result.exitCode !== 0) {
    return problem(502, {
      code: "design-history-unread",
      detail: failedWords("design/'s history could not be read", result),
    });
  }
  return result.stdout.trim() === "yes";
};

/**
 * A system in a live workspace's clone, read and written in its working
 * tree with its shell, inside its boundary, git run the safe way (core
 * `SAFE_GIT_SHELL`). What it writes lands with the work item.
 */
const repositoryStore = (run: Run, at: RepositoryAt): DesignStore => {
  const sh = runIn(run, at);
  return {
    where: `${at.root}/${DESIGN_DIR}`,
    commit: async (message) => {
      const result = await sh(
        `${SAFE_GIT_SHELL}git add -A -- ${DESIGN_DIR} && { git diff --cached --quiet -- ${DESIGN_DIR} || git commit -q -m ${shellQuote(message)} -- ${DESIGN_DIR}; } && git rev-parse HEAD`
      );
      if (result.exitCode !== 0) {
        return problem(502, {
          code: "design-not-committed",
          detail: failedWords("design/ could not be committed", result),
        });
      }
      return result.stdout.trim().split("\n").at(-1) ?? "";
    },
    read: async (paths) => {
      // A command a file: one command's output is held to the agent's
      // 8 MiB (hub-command.ts), and a system's assets together pass it.
      const found = new Map<string, Uint8Array | null>();
      for (const path of paths) {
        const result = await sh(
          `p=${shellQuote(`${DESIGN_DIR}/${path}`)}; if [ -f "$p" ]; then echo F; base64 < "$p" | tr -d '\\n'; fi`
        );
        if (result.exitCode !== 0) {
          return problem(502, {
            code: "design-not-read",
            detail: failedWords("design/ could not be read", result),
          });
        }
        const [mark, body] = result.stdout.split("\n");
        found.set(
          path,
          mark === "F"
            ? new Uint8Array(Buffer.from(body ?? "", "base64"))
            : null
        );
      }
      return found;
    },
    source: async (raw) => {
      const path = insideRoot(at.root, raw);
      if (!path) {
        return problem(400, {
          code: "design-source-outside",
          detail: `from ${raw} is not inside ${at.root}: name a file in the repository you work in.`,
        });
      }
      const result = await sh(
        `f=${shellQuote(path)}; [ -f "$f" ] || { echo "from $f: there is no such file in ${at.root}" >&2; exit ${MISSING_EXIT}; }; n=$(wc -c < "$f"); [ "$n" -le ${FOLDER_FILE_LIMIT} ] || { echo "from $f: it is $n bytes, past the ${FOLDER_FILE_LIMIT} one design file may weigh" >&2; exit 2; }; base64 < "$f" | tr -d '\\n'`
      );
      if (result.exitCode === MISSING_EXIT) {
        return problem(404, {
          code: "design-source-missing",
          detail: result.stderr.trim(),
        });
      }
      if (result.exitCode !== 0) {
        return problem(400, {
          code: "design-source-unread",
          detail: failedWords("it could not be read", result),
        });
      }
      return new Uint8Array(Buffer.from(result.stdout.trim(), "base64"));
    },
    write: async (files) => {
      // Each file to a temporary name first, then all moved into place.
      for (const [index, file] of files.entries()) {
        const target = `${DESIGN_DIR}/${file.path}`;
        const temporary = await writeTemporary(
          sh,
          file.bytes,
          `${target}.cawco-${index}`,
          target
        );
        if (temporary) {
          return temporary;
        }
      }
      const moved = await sh(
        files
          .map(
            (file, index) =>
              `mv -f ${shellQuote(`${DESIGN_DIR}/${file.path}.cawco-${index}`)} ${shellQuote(`${DESIGN_DIR}/${file.path}`)}`
          )
          .join(" && ")
      );
      if (moved.exitCode !== 0) {
        return problem(502, {
          code: "design-not-written",
          detail: failedWords("design/ could not be written", moved),
        });
      }
    },
  };
};

/** How many times a landed write builds on a branch that moved under its push before it says so. */
const PUSH_TRIES = 3;
/** The exit a landed write answers when design/ moved on the branch since it was read. */
const MOVED_EXIT = 6;
/** The exit a landed write answers when origin took none of its pushes. */
const PUSH_REFUSED_EXIT = 7;

/**
 * The project's system on its landed branch, written from a checkout that is
 * no live workspace of the writing session: the person's own checkout, or
 * any other a session stands in. design/ is read from the branch origin
 * names as HEAD, fetched fresh (landed-branch.ts `LANDED_BRANCH`), never from
 * the checkout's HEAD or working tree, which stay the person's: on 17 Dec a
 * write from the shared root checkout, on an old commit where design/ was
 * not tracked, read no system there and wrote into the person's dirty tree.
 * A `from` and a Tailwind theme are read from that tip too. A write is built off the working tree as a file's restore is
 * (file-history.ts): the tip's tree read into an index of its own, each
 * file's blob put at its path, committed on the tip with the checkout's own
 * identity and `message`, and pushed. A branch that moved meanwhile without
 * touching design/ is built on again; one whose design/ moved refuses.
 * With `head`, the commit goes to that branch of origin instead, the
 * hub's own for a pull request into the default branch, put there whatever
 * it held: `onto` names the branch it goes into.
 */
const landedStore = (
  run: Run,
  at: RepositoryAt,
  message = "design: write the design system",
  head?: string
): DesignStore & { onto: () => Promise<string | AnyProblem> } => {
  const sh = runIn(run, at);
  interface Tip {
    branch: string;
    sha: string;
  }
  const unread = (result: CommandResult) =>
    problem(502, {
      code: "design-not-read",
      detail: failedWords(
        `design/ could not be read on the default branch of ${at.root}'s origin`,
        result
      ),
    });
  let tip: Promise<Tip | ReturnType<typeof unread>> | undefined;
  /** The branch and its tip, fetched once for the store's reads and its write's base. */
  const fetchTip = async () => {
    const result = await sh(
      [
        `${SAFE_GIT_SHELL}set -u`,
        LANDED_BRANCH,
        `[ "$f" = 1 ] || { echo "origin could not be fetched: $e" >&2; exit 4; }`,
        `printf '%s\\n' "$b"`,
        `git rev-parse --verify "refs/remotes/origin/$b^{commit}"`,
      ].join("\n")
    );
    const [branch, sha] = result.stdout.trim().split("\n");
    return result.exitCode === 0 && branch && sha
      ? { branch, sha }
      : unread(result);
  };
  const tipOf = () => {
    tip ??= fetchTip();
    return tip;
  };
  let pushed: string | undefined;
  const push = head
    ? `git push --quiet --force origin "$c:refs/heads/"${shellQuote(head)}`
    : `git push --quiet origin "$c:refs/heads/$b"`;
  // A refusal of the hub's own branch is no review's: it is said as such.
  const refusedCode = head ? "design-branch-refused" : "design-push-refused";
  return {
    where: head
      ? `${DESIGN_DIR}/ on branch ${head} of ${at.root}'s origin`
      : `${DESIGN_DIR}/ on the default branch of ${at.root}'s origin`,
    onto: async () => {
      const read = await tipOf();
      return read instanceof ElysiaStatus ? read : read.branch;
    },
    commit: async () => {
      if (pushed) {
        return pushed;
      }
      const read = await tipOf();
      return read instanceof ElysiaStatus
        ? problem(502, {
            code: "design-not-committed",
            detail: read.response.detail,
          })
        : read.sha;
    },
    read: async (paths) => {
      const read = await tipOf();
      if (read instanceof ElysiaStatus) {
        return read;
      }
      // A command a file, as a clone's read ({@link repositoryStore}).
      const found = new Map<string, Uint8Array | null>();
      for (const path of paths) {
        const result = await sh(
          `${SAFE_GIT_SHELL}o=${shellQuote(`${read.sha}:${DESIGN_DIR}/${path}`)}; if [ "$(git cat-file -t "$o" 2>/dev/null)" = blob ]; then echo F; git cat-file blob "$o" | base64 | tr -d '\\n'; fi`
        );
        if (result.exitCode !== 0) {
          return unread(result);
        }
        const [mark, body] = result.stdout.split("\n");
        found.set(
          path,
          mark === "F"
            ? new Uint8Array(Buffer.from(body ?? "", "base64"))
            : null
        );
      }
      return found;
    },
    source: async (raw) => {
      const path = insideRoot(at.root, raw);
      if (!path) {
        return problem(400, {
          code: "design-source-outside",
          detail: `from ${raw} is not inside ${at.root}: name a file in the project's repository, by its path from the root.`,
        });
      }
      const read = await tipOf();
      if (read instanceof ElysiaStatus) {
        return problem(400, {
          code: "design-source-unread",
          detail: read.response.detail,
        });
      }
      const result = await sh(
        `${SAFE_GIT_SHELL}o=${shellQuote(`${read.sha}:${path}`)}; [ "$(git cat-file -t "$o" 2>/dev/null)" = blob ] || { echo ${shellQuote(`from ${path}: there is no such file on ${read.branch}`)} >&2; exit ${MISSING_EXIT}; }; n=$(git cat-file -s "$o"); [ "$n" -le ${FOLDER_FILE_LIMIT} ] || { echo "from ${path}: it is $n bytes, past the ${FOLDER_FILE_LIMIT} one design file may weigh" >&2; exit 2; }; git cat-file blob "$o" | base64 | tr -d '\\n'`
      );
      if (result.exitCode === MISSING_EXIT) {
        return problem(404, {
          code: "design-source-missing",
          detail: result.stderr.trim(),
        });
      }
      if (result.exitCode !== 0) {
        return problem(400, {
          code: "design-source-unread",
          detail: failedWords("it could not be read", result),
        });
      }
      return new Uint8Array(Buffer.from(result.stdout.trim(), "base64"));
    },
    write: async (files) => {
      const base = await tipOf();
      if (base instanceof ElysiaStatus) {
        return problem(502, {
          code: "design-not-written",
          detail: base.response.detail,
        });
      }
      const gitDir = await sh(
        `${SAFE_GIT_SHELL}git rev-parse --absolute-git-dir`
      );
      if (gitDir.exitCode !== 0) {
        return problem(502, {
          code: "design-not-written",
          detail: failedWords("design/ could not be written", gitDir),
        });
      }
      // Staged inside .git, where no working tree's status sees it.
      const stage = `${gitDir.stdout.trim()}/cawco-design-${crypto.randomUUID()}`;
      for (const [index, file] of files.entries()) {
        const temporary = await writeTemporary(
          sh,
          file.bytes,
          `${stage}/${index}`,
          `${DESIGN_DIR}/${file.path}`
        );
        if (temporary) {
          await sh(`rm -rf ${shellQuote(stage)}`);
          return temporary;
        }
      }
      const put = files
        .map(
          (file, index) =>
            `h=$(git hash-object -w "$d/${index}") && GIT_INDEX_FILE="$d/index" git update-index --add --cacheinfo "100644,$h,"${shellQuote(`${DESIGN_DIR}/${file.path}`)} || exit 1`
        )
        .join("\n");
      const result = await sh(
        [
          `${SAFE_GIT_SHELL}set -u`,
          `d=${shellQuote(stage)}`,
          `trap 'rm -rf "$d"' EXIT`,
          "n=0",
          "while :; do",
          LANDED_BRANCH,
          `[ "$f" = 1 ] || { echo "origin could not be fetched: $e" >&2; exit 4; }`,
          `[ "$b" = ${shellQuote(base.branch)} ] || { echo "origin's default branch is $b now, not ${base.branch}" >&2; exit ${MOVED_EXIT}; }`,
          `tip=$(git rev-parse --verify "refs/remotes/origin/$b^{commit}") || exit 3`,
          `git diff --quiet ${shellQuote(base.sha)} "$tip" -- ${DESIGN_DIR} || { echo "${DESIGN_DIR}/ changed on $b since it was read" >&2; exit ${MOVED_EXIT}; }`,
          `rm -f "$d/index"`,
          `GIT_INDEX_FILE="$d/index" git read-tree "$tip" || exit 1`,
          put,
          `tree=$(GIT_INDEX_FILE="$d/index" git write-tree) || exit 1`,
          `c=$(git commit-tree "$tree" -p "$tip" -m ${shellQuote(message)}) || exit 1`,
          `if out=$(${push} 2>&1); then printf '%s\\n' "$c"; exit 0; fi`,
          `n=$((n + 1)); [ "$n" -lt ${PUSH_TRIES} ] || { echo "$out" >&2; exit ${PUSH_REFUSED_EXIT}; }`,
          "sleep 1",
          "done",
        ].join("\n"),
        COMMAND_MS * 2
      );
      if (result.exitCode !== 0) {
        return problem(502, {
          code:
            result.exitCode === PUSH_REFUSED_EXIT
              ? refusedCode
              : "design-not-written",
          detail: failedWords(
            `design/ could not be committed to ${base.branch} on origin`,
            result
          ),
        });
      }
      pushed = result.stdout.trim().split("\n").at(-1);
    },
  };
};

/** The trailer naming the proposal a commit of design/ carries out: a landing's rebase, which makes the commit anew, keeps it. */
const PROPOSAL_TRAILER = "Proposal";

/**
 * Whether the default branch of the repository at `at`, fetched now, holds
 * the commit that carried out proposal `id`, by its trailer; a problem when
 * it could not be read. Read from the branch's own commits, as no record of
 * a landing holds every way there: an item stopped between its push and its
 * record keeps none (landing-run.ts `LANDING_ENDED`), nor does a pull
 * request merged later.
 */
const landedHolds = async (run: Run, at: RepositoryAt, id: string) => {
  const result = await runIn(
    run,
    at
  )(
    [
      `${SAFE_GIT_SHELL}set -u`,
      LANDED_BRANCH,
      `[ "$f" = 1 ] || { echo "origin could not be fetched: $e" >&2; exit 4; }`,
      `git log -1 --format=%H --fixed-strings --grep=${shellQuote(`${PROPOSAL_TRAILER}: ${id}`)} "refs/remotes/origin/$b"`,
    ].join("\n")
  );
  return result.exitCode === 0
    ? result.stdout.trim() !== ""
    : problem(502, {
        code: "design-history-unread",
        detail: failedWords(
          `the default branch of ${at.root}'s origin could not be read`,
          result
        ),
      });
};

/**
 * Whether the pull request whose head origin keeps at `ref` carried the
 * commit of proposal `id`, by its trailer; a problem when it could not be
 * read. One whose head origin keeps no more is taken as carrying it, so the
 * hub never writes over what its review may have settled.
 */
const pullCarried = async (
  run: Run,
  at: RepositoryAt,
  ref: string,
  id: string
) => {
  const result = await runIn(
    run,
    at
  )(
    [
      `${SAFE_GIT_SHELL}set -u`,
      `r=${shellQuote(ref)}`,
      // git-ls-remote(1), --exit-code: "Exit with status "2" when no matching refs are found in the remote repository."
      `h=$(git ls-remote --exit-code origin "$r"); s=$?`,
      `[ "$s" != 2 ] || { echo gone; exit 0; }`,
      `[ "$s" = 0 ] || exit 4`,
      `h=$(printf '%s\\n' "$h" | cut -f1)`,
      `git fetch --quiet origin "$r" || exit 4`,
      `git log -1 --format=%H --fixed-strings --grep=${shellQuote(`${PROPOSAL_TRAILER}: ${id}`)} "$h"`,
    ].join("\n")
  );
  return result.exitCode === 0
    ? result.stdout.trim() !== ""
    : problem(502, {
        code: "design-history-unread",
        detail: failedWords(
          `${ref} on ${at.root}'s origin could not be read`,
          result
        ),
      });
};

/** What the person reads of why a change they approved is not in, by the problem that kept it out; any other problem is tried again and said to agents alone. */
const NOT_IN_WHY: Readonly<Record<string, string>> = {
  "design-no-checkout": askWords.approvalNoCheckout,
  "design-push-refused": askWords.approvalPushRefused,
  "design-pull-refused": askWords.approvalPullRefused,
  "design-branch-refused": askWords.approvalBranchRefused,
};

/** How often a change the person approved that is not on the default branch yet is tried again. */
const BRING_EVERY_MS = 5 * 60_000;

/** The trailer naming the session whose proposal a folder commit of design/ is. */
const SESSION_TRAILER = "Session";

/**
 * A system in a project's folder on the hub, each write its own commit by
 * `author` carrying the proposing session's trailer.
 */
const folderStore = (
  projectId: string,
  author: string,
  changed: (projectId: string) => void,
  session: string,
  message = "design: write the design system"
) => {
  const root = projectRoot(projectId);
  if (root instanceof ElysiaStatus) {
    return problem(root.status, {
      code: "design-folder-unplaced",
      detail: root.response.detail,
    });
  }
  return {
    where: `${root}/${DESIGN_DIR}`,
    // Every folder write is its own commit already.
    commit: () =>
      Promise.resolve(
        Bun.spawnSync(["git", "-C", root, "rev-parse", "HEAD"], {
          env: { ...process.env, ...GIT_LOCALE },
        })
          .stdout.toString()
          .trim()
      ),
    read: async (paths) => {
      const read = await Promise.all(
        paths.map(async (path) => ({
          path,
          file: await readFolderBytes(
            projectId,
            `${DESIGN_DIR}/${path}`,
            FOLDER_FILE_LIMIT
          ),
        }))
      );
      const found = new Map<string, Uint8Array | null>();
      for (const { path, file } of read) {
        if (!(file instanceof ElysiaStatus)) {
          found.set(path, file.bytes);
        } else if (file.status === 404) {
          found.set(path, null);
        } else {
          return problem(file.status, {
            code: "design-folder-unread",
            detail: file.response.detail,
          });
        }
      }
      return found;
    },
    source: async (raw) => {
      const path = insideRoot(root, raw);
      if (!path) {
        return problem(400, {
          code: "design-source-outside",
          detail: `from ${raw} is not inside the project's folder: name a file in it.`,
        });
      }
      const file = await readFolderBytes(projectId, path, FOLDER_FILE_LIMIT);
      if (file instanceof ElysiaStatus) {
        // Held apart from the check below, so it keeps the read's whole status type.
        const status: FolderReadStatus = file.status;
        if (file.status === 404) {
          return problem(404, {
            code: "design-source-missing",
            detail: file.response.detail,
          });
        }
        return problem(status, {
          code: "design-source-unread",
          detail: file.response.detail,
        });
      }
      return file.bytes;
    },
    write: async (files) => {
      const written = await writeFolderFiles(
        projectId,
        files.map((file) => ({
          path: `${DESIGN_DIR}/${file.path}`,
          content: file.bytes,
        })),
        {
          author: { name: author },
          message: `${message}\n\n${SESSION_TRAILER}: ${session}`,
        }
      );
      if (written instanceof ElysiaStatus) {
        return problem(written.status, {
          code: "design-folder-unwritten",
          detail: written.response.detail,
        });
      }
      changed(projectId);
    },
  } satisfies DesignStore;
};

/** What `git status` says of design/ that is not committed, a path a line. */
const UNCOMMITTED = `git status --porcelain --untracked-files=all -- ${DESIGN_DIR}`;

const uncommittedLine = (
  where: string,
  porcelain: string
): string | undefined => {
  const paths = porcelain
    .split("\n")
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
  if (paths.length === 0) {
    return;
  }
  return `design/ isn't committed in ${where}: ${namedAndMore(paths)}. Send it back so the builder commits it, then approve.`;
};

/** What the project's folder on the hub holds of design/ that no commit has, said as the hold on an approval; nothing when it all is. */
const folderHold = (folder: string): string | undefined => {
  if (!existsSync(join(folder, DESIGN_DIR))) {
    return;
  }
  const read = Bun.spawnSync(
    [
      "git",
      "-C",
      folder,
      "status",
      "--porcelain",
      "--untracked-files=all",
      "--",
      DESIGN_DIR,
    ],
    { env: { ...process.env, ...GIT_LOCALE } }
  );
  return uncommittedLine("the project's folder", read.stdout.toString());
};

/** The ref a workspace's base branch is on origin as: what the project has, apart from the workspace's own commits. */
const baseRef = (base: string): string => `refs/remotes/origin/${base}`;

/**
 * Whether the workspace clone at `root` on `machineId` holds a design
 * system on its base branch (`base`): the project's, which its session
 * changes only through proposals and whose work is judged against it. One
 * the session's own commits made, or its own task landed (`own`,
 * {@link ownLandings}), is its build.
 */
export const designOnBase = (
  run: Run,
  workspace: { base: string; id: string; machineId: string; path: string },
  own: OwnLanding[]
) =>
  projectHolds(
    run,
    {
      machineId: workspace.machineId,
      root: workspace.path,
      workspace: { id: workspace.id, path: workspace.path },
    },
    baseRef(workspace.base),
    own
  );

/** A design system's usage guide: an attempt is told of the system only when its clone holds one. */
const GUIDES = ["SKILL.md", "DESIGN.md"] as const;
/** What an attempt reads first of the system, with the guide (spec §5.7, "Use"; Open Design's order). */
const FIRST = ["DESIGN.md", STYLESHEET] as const;
/** What it fetches only as the work needs it. */
const ON_DEMAND = [RESOLVER, MANIFEST] as const;
/** The line between the files design/ holds and its SKILL.md's text, in the clone's answer. */
const GUIDE_MARK = "cawco:skill-md";
/** The line between SKILL.md's text and the manifest's, in the clone's answer. */
const MANIFEST_MARK = "cawco:manifest-json";

/** Files of design/ as a sentence names them: `a`, `a` and `b`, `a`, `b` and `c`. */
const filesSaid = (files: readonly string[]): string => {
  const quoted = files.map((file) => `\`${DESIGN_DIR}/${file}\``);
  return quoted.length > 1
    ? `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`
    : (quoted[0] ?? "");
};

/** The read-first line, naming only the files design/ holds; "" when it holds none of them. A theme system's tokens are its theme: its line names it. */
const readFirst = (has: Set<string>, tailwind: string | undefined): string => {
  if (tailwind) {
    const guide = has.has("DESIGN.md")
      ? `Read ${filesSaid(["DESIGN.md"])} first. `
      : "";
    return `${guide}Its tokens are the Tailwind theme at \`${tailwind}\`: take every value from a token there, and add a token there before using a new value.`;
  }
  const first = FIRST.filter((file) => has.has(file));
  const later = ON_DEMAND.filter((file) => has.has(file));
  if (first.length === 0) {
    return later.length > 0
      ? `Read ${filesSaid(later)} only as the work needs them.`
      : "";
  }
  return later.length > 0
    ? `Read ${filesSaid(first)} first; ${filesSaid(later)} only as the work needs them.`
    : `Read ${filesSaid(first)} first.`;
};

/**
 * An attempt's brief's `## Design system` section (dispatch.ts): the
 * project's system as the attempt's clone holds it, design/ at its root,
 * read inside its boundary as every command in a live clone is. Its usage
 * guide (design/SKILL.md) whole, then what to read first, naming only the
 * files that are there; for a system whose tokens are a Tailwind theme, the
 * theme its manifest names. Empty when design/ holds no manifest (no system,
 * the one test, landed.ts) or no guide (neither SKILL.md nor DESIGN.md): a
 * design/ of tokens alone is no system to brief. A clone the machine could
 * not read is a problem.
 */
export const designSection = async (
  run: Run,
  clone: { id: string; machineId: string; path: string }
) => {
  const files = [...GUIDES, STYLESHEET, ...ON_DEMAND];
  const read = await runIn(run, {
    machineId: clone.machineId,
    root: clone.path,
    workspace: { id: clone.id, path: clone.path },
  })(
    `for f in ${files.join(" ")}; do if [ -f ${DESIGN_DIR}/$f ]; then echo "$f"; fi; done; echo ${GUIDE_MARK}; if [ -f ${DESIGN_DIR}/SKILL.md ]; then cat ${DESIGN_DIR}/SKILL.md; fi; echo; echo ${MANIFEST_MARK}; if [ -f ${DESIGN_DIR}/${MANIFEST} ]; then cat ${DESIGN_DIR}/${MANIFEST}; fi`
  );
  if (read.exitCode !== 0) {
    return problem(502, {
      code: "design-clone-unread",
      detail: failedWords(
        "design/ could not be read in the attempt's clone",
        read
      ),
    });
  }
  const lines = read.stdout.split("\n");
  const mark = lines.indexOf(GUIDE_MARK);
  const manifestAt = lines.lastIndexOf(MANIFEST_MARK);
  const has = new Set(lines.slice(0, Math.max(mark, 0)));
  if (!(has.has(MANIFEST) && GUIDES.some((file) => has.has(file)))) {
    return "";
  }
  const guide = has.has("SKILL.md")
    ? lines
        .slice(mark + 1, manifestAt)
        .join("\n")
        .trim()
    : "";
  const manifest = manifestOf(
    encoder.encode(lines.slice(manifestAt + 1).join("\n")),
    []
  );
  const first = readFirst(has, manifest?.tailwind);
  return [
    "## Design system",
    guide
      ? `This project has a design system, at \`${DESIGN_DIR}/\` in your clone. Its usage guide, \`${DESIGN_DIR}/SKILL.md\`:`
      : `This project has a design system, at \`${DESIGN_DIR}/\` in your clone.`,
    ...(guide ? [guide] : []),
    ...(first ? [first] : []),
    "Then `design_map` for the components it builds from: mount them, never redraw them (the `design-graph` skill).",
  ].join("\n\n");
};

/**
 * Where a session's design/ is: its live workspace's clone (`repo` with its
 * `workspace`), with the commit a system must be on to be the project's
 * (`base`); any other checkout (`repo` alone), whose design/ is the
 * project's landed branch ({@link landedStore}); or the project's folder
 * (`repo` null). A proposal goes back here on Approve.
 */
interface ProposalPlace {
  base?: string;
  /** What the session's own task landed on `base` ({@link ownLandings}). */
  own?: OwnLanding[];
  repo: RepositoryAt | null;
}

export const createDesignSystem = (deps: {
  run: Run;
  /** The hub's lifetime: the proposals read again at start run on it as named work let go. */
  lifetime: HubLifetimeShape;
  ownMachineId: Promise<string>;
  folderChanged: (projectId: string) => void;
  db: Pick<
    DbShape,
    | "designChecks"
    | "getInstancesByIds"
    | "machineKnown"
    | "namedMachines"
    | "project"
    | "projectAttempts"
    | "taskLandings"
    | "workItem"
    | "workspacesNamed"
  >;
  online: (machineId: string) => boolean;
  /** Whether a task is design work (design-offers.ts `designShaped`, or the build itself); the problem of a task that cannot be read. */
  designTask: (
    projectId: string,
    taskId: string
  ) => Promise<boolean | ProblemsOf<ReturnType<Tasks["get"]>>>;
  /** Whether a task is open: neither done nor dropped; the problem of a task that cannot be read. */
  taskOpen: (
    projectId: string,
    taskId: string
  ) => Promise<boolean | ProblemsOf<ReturnType<Tasks["get"]>>>;
  /**
   * The boundary a command in workspace `workspaceId` runs inside, as every
   * hub-run command's (work-items.ts `workspaceRef`): its own, or none for a
   * host-scope item's folder, whose commands run on the host.
   */
  boundary: (workspaceId: string) => WorkspaceRef | undefined;
  /** Parks an ask for the person: the pending ledger, every dashboard, push. */
  park: (envelope: ArrivingAsk) => void;
  /**
   * Takes a settled ask off the pending ledger: answered, or (`closed`, a
   * sentence with no stop) closed by the hub because it no longer applies.
   */
  settle: (requestId: string, closed?: string) => void;
  /**
   * Tells a proposal's session what became of it, as a delegate type
   * proposal's is told (server.ts `tellProposer`): under the ask's origin,
   * its transcript reading `line`, with what the person wrote of `text`
   * (`personSaid`); false when that session can never act again. One whose
   * work item is over has it as a note, and the item stays over.
   */
  tell: (
    instanceId: string,
    text: string,
    line: string,
    personSaid?: string[]
  ) => boolean;
  /** Tells the sessions above a proposal's what became of its approval (delegate-waits.ts `afterApproval`), each once. */
  tellAbove: (
    ask: { delegate: string; requestId: string; what: string },
    mark: "approval-owed" | "approval-over",
    line: string,
    how: string
  ) => void;
  /** The pull and merge requests an item's work may go through, as their forge says now (linked.ts `pulls`). */
  pulls: (
    itemId: string,
    at: { machineId: string; remote: string }
  ) => Promise<PullNow[]>;
  /** The request at `url`, as its forge says now, read with machine `machineId`'s sign-in (linked.ts `pull`). */
  pull: (url: string, machineId: string) => Promise<PullNow>;
  /**
   * A pull or merge request from `head` into `base` of the repository
   * `remote`, opened by machine `machineId` with its own sign-in, or the open
   * one found (writes.ts, `change-request.open`): its address, or why not.
   * `unsure`: the machine never said, so it may have opened it.
   */
  openPull: (ask: {
    base: string;
    body: string;
    head: string;
    machineId: string;
    projectId: string;
    remote: string;
    title: string;
  }) => Promise<{ url: string } | { refused: "no" | "unsure"; words: string }>;
  /** A change the person was told is not in is in now: what told them goes. */
  approvalIn: (proposal: string) => void;
  /** Tells the person, wherever they are, that a change they approved closed or is not in yet (push.ts `approvalNotIn`). */
  approvalNotIn: (said: {
    instanceId: string;
    line: string;
    projectId: string;
    proposal: string;
  }) => void;
}) => {
  /** Open proposals, by id. */
  const open = new Set<string>();
  /** Proposals the person's answer is being carried out for: nothing else closes them meanwhile. */
  const answering = new Set<string>();
  /**
   * Why your approval of a design task waits: its newest attempt's
   * workspace, while it stands, or the project's folder on the hub holds
   * design/ changes no commit has. A workspace retired after landing has
   * none (landing refuses uncommitted work). The problem of a task or a
   * folder that cannot be read.
   */
  const approvalHold = async (
    projectId: string,
    taskId: string
  ): Promise<string | undefined | AnyProblem> => {
    const designed = await deps.designTask(projectId, taskId);
    if (typeof designed !== "boolean") {
      return designed;
    }
    if (!designed) {
      return;
    }
    const folder = projectRoot(projectId);
    if (folder instanceof ElysiaStatus) {
      return problem(folder.status, {
        code: "design-folder-unplaced",
        detail: folder.response.detail,
      });
    }
    return folderHold(folder) ?? (await workspaceHold(projectId, taskId));
  };

  /** What the builder's workspace holds of design/ that no commit has, said as the hold on an approval; nothing when it all is, or there is no workspace to read. */
  const workspaceHold = async (projectId: string, taskId: string) => {
    const [attempt] = deps.db.projectAttempts(projectId, taskId);
    const [workspace] = attempt
      ? deps.db.workspacesNamed(attempt.workspaceId)
      : [];
    if (!workspace || workspace.state === "archived") {
      return;
    }
    if (!deps.online(workspace.machineId)) {
      return `The builder's workspace is on ${machineName(deps.db, workspace.machineId)}, which is offline, so CawCo can't read whether its design/ is committed. Approve once that machine is back.`;
    }
    // A live clone is read inside its boundary (core safe-git.ts).
    // A live attempt's clone is read inside its boundary; a finished one's,
    // whose boundary is closing with it, on the host (core safe-git.ts).
    const read = await deps.run(
      workspace.machineId,
      workspace.path,
      `${SAFE_GIT_SHELL}${UNCOMMITTED}`,
      COMMAND_MS,
      isLive(attempt?.state ?? "done") ? deps.boundary(workspace.id) : undefined
    );
    if (read.exitCode !== 0) {
      return `CawCo couldn't read the builder's workspace (${(read.stderr || read.stdout).trim().split("\n").at(-1)}), so whether its design/ is committed is unknown. Try Approve again.`;
    }
    return uncommittedLine("the builder's workspace", read.stdout);
  };

  /**
   * Where a session's design/ is ({@link ProposalPlace}): its project's
   * folder when it works there; its live workspace's clone when it works in
   * that; anywhere else, the project's repository's landed branch, never the
   * directory the session stands in.
   */
  const placeOf = async (actor: InstanceRow, projectId: string) => {
    const folder = projectRoot(projectId);
    if (folder instanceof ElysiaStatus) {
      return problem(folder.status, {
        code: "design-folder-unplaced",
        detail: folder.response.detail,
      });
    }
    if (
      actor.machineId === (await deps.ownMachineId) &&
      (actor.cwd === folder || actor.cwd.startsWith(`${folder}/`))
    ) {
      const place: ProposalPlace = { repo: null };
      return place;
    }
    return (
      (await cloneOf(actor, projectId)) ?? (await landedOf(actor, projectId))
    );
  };

  /**
   * The session's live workspace's clone when it works in it, with the
   * commit its system must be on to be the project's: what the clone's base
   * branch holds on origin, never its own commits. None for a session that
   * works anywhere else: a host-scope item's folder is the machine's own, no
   * clone.
   */
  const cloneOf = async (actor: InstanceRow, projectId: string) => {
    const mine = workspaceOfSession(actor.id);
    if (!mine || mine.ended || isHostFolder(mine.workspace)) {
      return;
    }
    const { workspace } = mine;
    const top = await deps.run(
      actor.machineId,
      actor.cwd,
      `${SAFE_GIT_SHELL}git ${TOP_ASKED.join(" ")}`,
      COMMAND_MS,
      deps.boundary(workspace.id)
    );
    if (top.exitCode !== 0 || gitPathOf(top.stdout) !== workspace.path) {
      return;
    }
    const own = await ownOf(projectId, mine.item);
    if (!Array.isArray(own)) {
      return own;
    }
    const place: ProposalPlace = {
      repo: {
        machineId: actor.machineId,
        root: workspace.path,
        workspace: { id: workspace.id, path: workspace.path },
      },
      base: baseRef(workspace.base),
      own,
    };
    return place;
  };

  /**
   * The project's repository as its landed branch ({@link landedStore}): the
   * project's checkout the session was started in, else its primary checkout
   * online, else any online. Which checkout only picks the repository and
   * its origin; its working tree is the person's and is never written.
   */
  const landedOf = async (actor: InstanceRow, projectId: string) => {
    const checkouts = (deps.db.project(projectId)?.places ?? []).filter(
      (row) => row.kind === "checkout"
    );
    const startedIn = startedInOf(actor);
    const standing = checkouts.find(
      (row) =>
        row.machineId === actor.machineId &&
        (startedIn === row.path || startedIn.startsWith(`${row.path}/`))
    );
    const [checkout] = standing
      ? [standing]
      : checkouts
          .filter((row) => deps.online(row.machineId))
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    if (!checkout) {
      return problem(409, {
        code: "design-no-checkout",
        detail: checkouts.length
          ? "Nothing was written: every checkout of this project is on a machine that is offline, and design/ is written on the project's repository. Try again once one is back."
          : "Nothing was written: this project has no repository checked out, so design/ has nowhere to go. Work from the project's folder.",
      });
    }
    if (!deps.online(checkout.machineId)) {
      return awayProblem(
        checkout.machineId,
        `The project's checkout is on ${machineName(deps.db, checkout.machineId)}, which is offline. Try again once it is back.`
      );
    }
    const repo = await repositoryOf(checkout);
    if (repo instanceof ElysiaStatus) {
      return repo;
    }
    const place: ProposalPlace = { repo };
    return place;
  };

  /** The repository a checkout of the project is in, by its top. */
  const repositoryOf = async ({
    machineId,
    path,
  }: Pick<PlaceRow, "machineId" | "path">) => {
    const top = await deps.run(
      machineId,
      path,
      `${SAFE_GIT_SHELL}git ${TOP_ASKED.join(" ")}`,
      COMMAND_MS
    );
    const root = gitPathOf(top.stdout);
    if (top.exitCode !== 0 || !root) {
      return problem(409, {
        code: "design-no-repository",
        detail: `The project's checkout ${path} is not a repository, so design/ has no root to go at. Work from the project's folder.`,
      });
    }
    const repo: RepositoryAt = { machineId, root };
    return repo;
  };

  /** What `item`'s own task landed while it is open ({@link ownLandings}). */
  const ownOf = async (
    projectId: string,
    item: WorkItemRow
  ): Promise<OwnLanding[] | AnyProblem> => {
    if (!item.taskId) {
      return [];
    }
    const taskOpen = await deps.taskOpen(projectId, item.taskId);
    return typeof taskOpen === "boolean"
      ? ownLandings(deps.db.taskLandings(projectId, item.taskId), taskOpen)
      : taskOpen;
  };

  /**
   * The workspace a session's work item runs in, while that item is live:
   * its boundary stands, and every command in its clone runs inside it.
   * `ended` when the item has finished (its boundary closing with it); none
   * for a session that runs no item.
   */
  const workspaceOfSession = (instanceId: string) => {
    const [row] = deps.db.getInstancesByIds([instanceId]);
    const item = row?.workItemId ? deps.db.workItem(row.workItemId) : undefined;
    const [workspace] = item ? deps.db.workspacesNamed(item.workspaceId) : [];
    return workspace && item
      ? { workspace, item, ended: !isLive(item.state) }
      : undefined;
  };

  /** A repository's store: its live workspace's clone, else its landed branch ({@link ProposalPlace}). */
  const storeIn = (repo: RepositoryAt, message?: string) =>
    repo.workspace
      ? repositoryStore(deps.run, repo)
      : landedStore(deps.run, repo, message);

  /**
   * The store at a place, written for `session`: the folder's and the
   * landed branch's writes committed with `message`, the folder's by
   * `author`; the problem of a project folder that has no place.
   */
  const storeAt = (
    projectId: string,
    place: ProposalPlace,
    session: string,
    author: string,
    message?: string
  ) =>
    place.repo
      ? storeIn(place.repo, message)
      : folderStore(projectId, author, deps.folderChanged, session, message);

  /** The proposal as the person's ask: drawn as its diff, answered by Approve or Deny, where it was made too. */
  const envelopeOf = (
    row: DesignProposalRow,
    project: string
  ): ArrivingAsk => ({
    verb: "frames",
    machineId: "hub",
    instanceId: row.id,
    requestId: row.id,
    payload: {
      kind: "permission_request",
      instanceId: row.id,
      requestId: row.id,
      harness: "claude",
      requestKind: "tool",
      toolName: DESIGN_PROPOSAL_TOOL,
      input: { files: row.preview, why: row.why, project },
      designProposal: row.id,
      projectId: row.projectId,
      proposer: `Design system for ${project}`,
      raisedAt: row.createdAt.getTime(),
      originInstanceId: row.instanceId,
      ...(row.toolUseId ? { toolUseId: row.toolUseId } : {}),
    },
  });

  const park = (row: DesignProposalRow): void => {
    const project = deps.db.project(row.projectId);
    if (!project) {
      return;
    }
    open.add(row.id);
    deps.park(envelopeOf(row, project.name));
  };

  /**
   * An agent's change to a system its project already had: kept, and parked
   * for the person with its diff. design/ stays as it is until they approve.
   */
  const propose = async (
    actor: InstanceRow,
    projectId: string,
    place: ProposalPlace,
    store: DesignStore,
    files: DesignFile[],
    rawWhy: string | undefined,
    toolUseId: string | undefined
  ) => {
    const why = rawWhy?.trim() ?? "";
    if (!why) {
      return problem(400, {
        code: "design-why-missing",
        detail:
          "Nothing was written. This changes the project's design system, which goes to the person as a proposal: say why, in one line (why).",
      });
    }
    const preview = await previewDesign(store, files);
    if (preview instanceof ElysiaStatus) {
      return preview;
    }
    if (preview.length === 0) {
      return problem(409, {
        code: "design-unchanged",
        detail: "Nothing was written: design/ already holds exactly that.",
      });
    }
    const based = await basedOn(store, files);
    if (based instanceof ElysiaStatus) {
      return based;
    }
    const row: DesignProposalRow = {
      id: `dp-${crypto.randomUUID()}`,
      projectId,
      instanceId: actor.id,
      machineId: place.repo?.machineId ?? null,
      root: place.repo?.root ?? null,
      why,
      files: based,
      preview,
      toolUseId: toolUseId ?? null,
      approvedAt: null,
      approvedIn: null,
      approvedRepository: null,
      refusedAt: null,
      pullUrl: null,
      pushed: null,
      endedAt: null,
      createdAt: new Date(),
    };
    deps.db.designChecks.propose(row);
    park(row);
    console.log(
      `[design] ${projectId}: ${row.id} proposes ${preview.map((file) => file.path).join(", ")}`
    );
    return {
      proposal: row.id,
      files: preview.map((file) => file.path),
      waiting: `design/ is unchanged: the person sees this in Needs you with its diff, and you're told their answer. Approved, it is written and committed: ${store.where}.`,
    };
  };

  /**
   * Where an approved proposal is written: its repository, inside its
   * proposing session's workspace's boundary when that clone is the
   * repository, or the project's folder. A problem, saying so, when its
   * machine is offline.
   */
  const placeOfProposal = (row: DesignProposalRow) => {
    if (!(row.machineId && row.root)) {
      return { repo: null } satisfies ProposalPlace;
    }
    if (!deps.online(row.machineId)) {
      return awayProblem(
        row.machineId,
        `The proposal's repository is on ${machineName(deps.db, row.machineId)}, which is offline. Approve once it is back.`
      );
    }
    const own = workspaceOfSession(row.instanceId);
    const boundary =
      own?.workspace.path === row.root
        ? deps.boundary(own.workspace.id)
        : undefined;
    return {
      repo: {
        machineId: row.machineId,
        root: row.root,
        ...(boundary ? { workspace: boundary } : {}),
      },
    } satisfies ProposalPlace;
  };

  /** Why a proposal no longer applies: the reason kept, what its session reads, its transcript's line. */
  interface Closing {
    line: string;
    told: string;
    why: string;
  }

  /** Closing for a proposal whose change no longer merges into `path` (in design/). */
  const staleAt = (row: DesignProposalRow, path: string): Closing => {
    const at = `${DESIGN_DIR}/${path}`;
    return {
      why: askWords.proposalClosed(at),
      told: askWords.proposalClosedTold(row.id, at),
      line: askWords.proposalClosedLine(at),
    };
  };

  /** Closing for a proposal kept before bases were, which can't be read. */
  const unbased = (row: DesignProposalRow): Closing => ({
    why: askWords.proposalUnbased,
    told: askWords.proposalUnbasedTold(row.id),
    line: askWords.proposalUnbasedLine,
  });

  /**
   * The repository's own checkout, for a proposal made in its work item's
   * clone once that item has ended: nothing lands a commit from the clone any
   * more, so the change goes to the default branch instead. Undefined while
   * the proposal is written where it was made.
   */
  const leftClone = (row: DesignProposalRow): string | undefined => {
    const own = workspaceOfSession(row.instanceId);
    // A host-scope item's folder is the machine's own, not a clone: an
    // approval writes there whether or not the item still runs.
    return own?.ended &&
      !isHostFolder(own.workspace) &&
      own.workspace.machineId === row.machineId &&
      own.workspace.path === row.root
      ? own.workspace.repoRoot
      : undefined;
  };

  /**
   * `row` where it can still be written: one whose clone's item ended
   * ({@link leftClone}) moves to the default branch ({@link landedStore}) and
   * stays there. It keeps the base it was made against, and the one rule
   * (proposal-base.ts) carries over only what the proposal itself changes, so
   * a commit of the clone that never landed is not brought along, and a
   * change that builds on one no longer applies.
   */
  const settled = (row: DesignProposalRow): DesignProposalRow => {
    const root = leftClone(row);
    if (root === undefined) {
      return row;
    }
    deps.db.designChecks.moveProposal(row.id, root);
    console.log(
      `[design] ${row.projectId}: ${row.id} goes to the default branch of ${root}'s origin, its work item over`
    );
    return { ...row, root };
  };

  /**
   * A proposal that no longer applies, closed by the hub: it leaves the
   * record and every screen with why (a delegate's parent hears it then,
   * delegate-waits.ts), and its session is told so it can propose again
   * from where things stand now. Answers whether its session was told.
   */
  const closeStale = (row: DesignProposalRow, closing: Closing): boolean => {
    const { why } = closing;
    deps.db.designChecks.dropProposal(row.id);
    open.delete(row.id);
    deps.settle(row.id, why);
    const told = deps.tell(row.instanceId, closing.told, closing.line);
    console.log(
      `[design] ${row.projectId}: ${row.id} closed, ${why}; ${told ? `${row.instanceId} told` : "no session to tell"}`
    );
    return told;
  };

  /**
   * The open proposals `which` names, read again against design/ where
   * each is written ({@link settled}): one that no longer applies closes
   * ({@link closeStale}). One whose place can't be read now (its machine
   * offline) is read at its Approve; one being answered is the answer's.
   */
  const recheck = async (
    which: (row: DesignProposalRow) => boolean
  ): Promise<void> => {
    const rows = deps.db.designChecks
      .proposals()
      .filter(
        (row) => open.has(row.id) && !answering.has(row.id) && which(row)
      );
    for (const listed of rows) {
      const row = settled(listed);
      // One whose place or files cannot be read now is read at its Approve.
      const place = placeOfProposal(row);
      if (place instanceof ElysiaStatus) {
        continue;
      }
      const store = storeAt(row.projectId, place, row.instanceId, YOU.name);
      if (store instanceof ElysiaStatus) {
        continue;
      }
      // The hub's command runner throws when a machine does not answer.
      const applies = await appliesAt(store, row.files).catch(
        (): "unanswered" => "unanswered"
      );
      if (applies === "unanswered") {
        continue;
      }
      if (
        applies &&
        !(applies instanceof ElysiaStatus) &&
        "stale" in applies &&
        open.has(row.id) &&
        !answering.has(row.id)
      ) {
        closeStale(row, staleAt(row, applies.stale));
      }
    }
  };

  /** The open proposals at a repository's root, read again after the hub wrote design/ there. */
  const recheckAt = (place: ProposalPlace): Promise<void> => {
    const { repo } = place;
    return repo
      ? recheck(
          (row) => row.machineId === repo.machineId && row.root === repo.root
        )
      : Promise.resolve();
  };

  /** What the commit that carries out `row` says. */
  const messageOf = (row: DesignProposalRow): string =>
    `design: ${row.why}\n\n${PROPOSAL_TRAILER}: ${row.id}`;

  /** The store at `place` that carries out `row`: read to judge it and written once it applies, so nothing is written over a change it did not read. */
  const storeFor = (row: DesignProposalRow, place: ProposalPlace) =>
    storeAt(row.projectId, place, row.instanceId, YOU.name, messageOf(row));

  /** `files`, the changes of `row` that apply to `store`, written through design_write and committed. Answers the commit and where it is. */
  const apply = async (
    row: DesignProposalRow,
    store: DesignStore,
    files: DesignFile[]
  ) => {
    const written = await writeDesign(store, files, true);
    if (written instanceof ElysiaStatus) {
      return written;
    }
    const sha = await store.commit(messageOf(row));
    return sha instanceof ElysiaStatus ? sha : { sha, where: store.where };
  };

  /** A proposal an Approve found no longer applying, closed ({@link closeStale}): `closed`, and that its proposer was told when they were. */
  const closedWords = (
    row: DesignProposalRow,
    closing: Closing,
    closed: string
  ): string => {
    const told = closeStale(row, closing);
    const [proposer] = deps.db.getInstancesByIds([row.instanceId]);
    return told && proposer
      ? `${closed} ${askWords.proposerTold(boardTitle(proposer))}`
      : closed;
  };

  /**
   * The person's Approve, carried out: the proposal read against design/
   * as it is now (the one rule); still applying, it is written there, its
   * changes merged into the files; no longer applying (a change no commit
   * carried, or one landing with the press), it closes then and the answer
   * is a problem saying so.
   */
  const approve = async (kept: DesignProposalRow) => {
    const row = settled(kept);
    const place = placeOfProposal(row);
    if (place instanceof ElysiaStatus) {
      return place;
    }
    const store = storeFor(row, place);
    if (store instanceof ElysiaStatus) {
      return store;
    }
    const applies = await appliesAt(store, row.files);
    if (applies instanceof ElysiaStatus) {
      return applies;
    }
    if (!applies) {
      return problem(409, {
        code: "design-proposal-unbased",
        detail: closedWords(row, unbased(row), `${askWords.proposalUnbased}.`),
      });
    }
    if ("stale" in applies) {
      return problem(409, {
        code: "design-proposal-stale",
        detail: closedWords(
          row,
          staleAt(row, applies.stale),
          askWords.proposalClosedOnAnswer(`${DESIGN_DIR}/${applies.stale}`)
        ),
      });
    }
    // Where the project takes changes by pull request alone, one that would
    // go straight onto the default branch goes through one the hub opens.
    if (place.repo && !place.repo.workspace && throughReview(row)) {
      deps.db.designChecks.approveProposal(row.id, {
        at: new Date(),
        itemId: null,
        repository: rootCommitOf(row.projectId, {
          machineId: place.repo.machineId,
          repoRoot: place.repo.root,
        }),
      });
      bringOwed();
      return "through review" as const;
    }
    const committed = await apply(row, store, applies.files);
    if (committed instanceof ElysiaStatus) {
      return committed;
    }
    const own = place.repo?.workspace && workspaceOfSession(row.instanceId);
    if (own) {
      deps.db.designChecks.approveProposal(row.id, {
        at: new Date(),
        itemId: own.item.id,
        repository: rootCommitOf(row.projectId, own.workspace),
      });
      // The item may have ended while this was being committed.
      bringOwed();
    } else {
      deps.db.designChecks.dropProposal(row.id);
    }
    await recheckAt(place);
    return committed;
  };

  /** The root commit of the project's checkout `workspace` was cut from; null when it is none of the project's, or was not read. */
  const rootCommitOf = (
    projectId: string,
    { machineId, repoRoot }: { machineId: string; repoRoot: string }
  ): string | null =>
    deps.db
      .project(projectId)
      ?.places.find(
        (place) => place.machineId === machineId && place.path === repoRoot
      )?.root ?? null;

  /** What a proposal's session and those above it read of the commit that carried it out. */
  const writtenWords = ({ sha, where }: { sha: string; where: string }) =>
    `it is written and committed as ${shortSha(sha)}: ${where}.`;

  /** `row`'s ask, as the sessions above its proposer are told of it. */
  const askOf = (row: DesignProposalRow) => ({
    delegate: row.instanceId,
    requestId: row.id,
    what: row.why,
  });

  /**
   * Where an approval goes once its clone's item is over: the repository the
   * clone was cut from, or for one approved in no clone the repository it
   * was approved for; with that machine away or removed, another checkout
   * of the same repository. "waits" while the item may still land it, or
   * while every machine that can write it is away; a problem when none can.
   */
  /** The repository `row` was approved for: its clone's checkout, else where it was proposed; with its item, the item too. */
  const approvedFor = (row: DesignProposalRow) => {
    if (!row.approvedIn) {
      const at: RepositoryAt | undefined =
        row.machineId && row.root
          ? { machineId: row.machineId, root: row.root }
          : undefined;
      return { at, item: undefined };
    }
    const item = deps.db.workItem(row.approvedIn);
    const [workspace] = item ? deps.db.workspacesNamed(item.workspaceId) : [];
    const at: RepositoryAt | undefined = workspace && {
      machineId: workspace.machineId,
      root: workspace.repoRoot,
    };
    return { at, item };
  };

  const placeOfApproval = async (row: DesignProposalRow) => {
    const { at, item } = approvedFor(row);
    const known = at && deps.db.machineKnown(at.machineId);
    if (known && item && isLive(item.state)) {
      return "waits" as const;
    }
    if (known && deps.online(at.machineId)) {
      return at;
    }
    const project = deps.db.project(row.projectId);
    // Forgotten with its project, which the trash can bring back.
    if (!project) {
      return "waits" as const;
    }
    const same = project.places.filter(
      (place) =>
        place.kind === "checkout" &&
        row.approvedRepository !== null &&
        place.root === row.approvedRepository
    );
    const [checkout] = onlineCheckouts({ places: same }, deps.online);
    if (checkout) {
      return await repositoryOf(checkout);
    }
    return known || same.length > 0
      ? ("waits" as const)
      : problem(409, {
          code: "design-no-checkout",
          detail:
            "the checkout its clone was cut from is gone, and the project has no other of that repository.",
        });
  };

  /**
   * An approval that no longer applies on the default branch: the person
   * answered it already, so each who counts on it is told here that it closed,
   * the person by `notice`, which names the change since their notification
   * is all they see of it. Only an approval has one: a {@link Closing} also
   * closes proposals nobody approved, so it carries none.
   */
  const closeApproved = (
    row: DesignProposalRow,
    closing: Closing,
    notice: (what: string) => string
  ): void => {
    deps.tell(row.instanceId, closing.told, closing.line);
    deps.tellAbove(
      askOf(row),
      "approval-over",
      closing.line,
      `${closing.why}.`
    );
    deps.approvalNotIn({
      instanceId: row.instanceId,
      line: notice(unstopped(row.why)),
      projectId: row.projectId,
      proposal: row.id,
    });
    ended(row);
    console.log(
      `[design] ${row.projectId}: ${row.id} was approved and closed, ${closing.why}`
    );
  };

  /** Closing for an approved change whose pull request was merged with `path` (in design/) saying something else. */
  const mergedWithout = (row: DesignProposalRow, path: string): Closing => {
    const at = `${DESIGN_DIR}/${path}`;
    return {
      why: askWords.approvalMergedWithout(at),
      told: askWords.approvalMergedWithoutTold(row.id, at),
      line: askWords.approvalMergedWithoutLine,
    };
  };

  /** What a request nothing could say the state of leaves its change to: a wait where nothing answered, a problem where the read was refused. */
  const unreadPull = ({ problem: why, url }: PullNow) =>
    why === null
      ? ("waits" as const)
      : problem(502, {
          code: "design-pull-unread",
          detail: `whether ${url} was merged could not be read: ${why}`,
        });

  /** The pull requests of `row`'s item's work, as their forge says now. */
  const itemPulls = async (row: DesignProposalRow, repo: RepositoryAt) => {
    if (!row.approvedIn) {
      return [];
    }
    const remote = await runIn(
      deps.run,
      repo
    )(`git ${ORIGIN_AS_SET.join(" ")}`);
    return deps.pulls(row.approvedIn, {
      machineId: repo.machineId,
      remote: remote.stdout.trim(),
    });
  };

  /**
   * What the review of `row` says of it, by the pull requests of its item's
   * work and the one the hub opened for it: "waits" while one is open, or
   * none can say; "merged" once one that carried the change was; "declined"
   * once the hub's own was closed unmerged; "none" where no review has it:
   * closed unmerged, a branch with no pull request, or a request that never
   * carried it.
   */
  const reviewOf = async (row: DesignProposalRow, repo: RepositoryAt) => {
    const own = row.pullUrl
      ? await deps.pull(row.pullUrl, repo.machineId)
      : undefined;
    const pulls = [...(await itemPulls(row, repo)), ...(own ? [own] : [])];
    if (pulls.some((pull) => pull.state === "open")) {
      return "waits" as const;
    }
    const unread = pulls.find((pull) => pull.state === null);
    if (unread) {
      return unreadPull(unread);
    }
    const merged = await mergedOf(row, repo, pulls);
    if (merged !== false) {
      return merged;
    }
    return own?.state === "closed" ? ("declined" as const) : ("none" as const);
  };

  /** Whether one of `pulls` was merged carrying `row`'s change: "merged", false, or a problem where its head could not be read. */
  const mergedOf = async (
    row: DesignProposalRow,
    repo: RepositoryAt,
    pulls: readonly PullNow[]
  ) => {
    for (const { head, state } of pulls) {
      const brought =
        state === "merged" &&
        (head === null || (await pullCarried(deps.run, repo, head, row.id)));
      if (brought !== false) {
        return brought === true ? ("merged" as const) : brought;
      }
    }
    return false as const;
  };

  /**
   * Whether `row`'s change reaches the default branch only through a pull
   * request: its project lands work by one (`projects.lands`), or the item
   * it was approved in did (its task's `lands:`).
   */
  const throughReview = (row: DesignProposalRow): boolean => {
    const item = row.approvedIn ? deps.db.workItem(row.approvedIn) : undefined;
    return (
      deps.db.project(row.projectId)?.lands === "pr" || item?.lands === "pr"
    );
  };

  /** The branch of origin the hub carries `row` on to its pull request: named by the proposal, as no item's `cawco/<task or item>` is. */
  const pullBranch = (row: DesignProposalRow): string => `cawco/${row.id}`;

  /** Closing for an approved change whose pull request the hub opened was closed unmerged. */
  const pullClosed = (row: DesignProposalRow): Closing => ({
    why: askWords.approvalPullClosed(row.pullUrl ?? ""),
    told: askWords.approvalPullClosedTold(row.id, row.pullUrl ?? ""),
    line: askWords.approvalPullClosedLine,
  });

  /**
   * The pull request that carries `row`'s change, committed on
   * {@link pullBranch} as `committed`, opened into `onto` by the first
   * machine whose sign-in can: the one at `repo`, then any other online
   * checkout of the same repository. Recorded on the row, so it is opened
   * once; a problem where none could, said to the person once.
   */
  const openPullFor = async (
    row: DesignProposalRow,
    repo: RepositoryAt,
    onto: string,
    committed: { sha: string; where: string }
  ) => {
    const remote = (
      await runIn(deps.run, repo)(`git ${ORIGIN_AS_SET.join(" ")}`)
    ).stdout.trim();
    const others = (deps.db.project(row.projectId)?.places ?? []).flatMap(
      (place) =>
        place.kind === "checkout" &&
        row.approvedRepository !== null &&
        place.root === row.approvedRepository &&
        deps.online(place.machineId)
          ? [place.machineId]
          : []
    );
    const what = unstopped(row.why);
    const refusals: string[] = [];
    for (const machineId of new Set([repo.machineId, ...others])) {
      const opened = await deps.openPull({
        base: onto,
        body: askWords.approvalPullBody(
          what,
          row.preview.map((file) => file.path)
        ),
        head: pullBranch(row),
        machineId,
        projectId: row.projectId,
        remote,
        title: askWords.approvalPullTitle(what),
      });
      if ("url" in opened) {
        deps.db.designChecks.pullOpened(row.id, opened.url);
        if (row.refusedAt) {
          deps.approvalIn(row.id);
        }
        console.log(
          `[design] ${row.projectId}: ${row.id} goes into ${onto} through ${opened.url}, committed as ${shortSha(committed.sha)}`
        );
        deps.tell(
          row.instanceId,
          `The change the person approved in your design proposal ${row.id} goes into ${onto} through ${opened.url}, which CawCo opened: the project takes changes by pull request. It is in once that is merged.`,
          noticeWords.askAnswered.ran
        );
        return;
      }
      const said = `${machineName(deps.db, machineId)}: ${unstopped(opened.words)}`;
      // It may be open: the next try finds it rather than opening another.
      if (opened.refused === "unsure") {
        return problem(502, {
          code: "design-pull-unsure",
          detail: `${committed.where}, but whether its pull request opened is not known. ${said}.`,
        });
      }
      refusals.push(said);
    }
    return problem(502, {
      code: "design-pull-refused",
      detail: `${committed.where}, but no machine could open its pull request into ${onto}. ${refusals.join("; ")}.`,
    });
  };

  /** `row`'s approved change is on the default branch: it is owed no more, and what told the person it wasn't in goes. */
  const delivered = (row: DesignProposalRow): void => {
    ended(row);
    if (row.refusedAt) {
      deps.approvalIn(row.id);
    }
  };

  /** An approved `row` delivered or closed: gone, or kept until the branch the hub pushed for it is deleted ({@link removeBranch}). */
  const ended = (row: DesignProposalRow): void => {
    if (row.pushed) {
      deps.db.designChecks.endProposal(row.id, new Date());
    } else {
      deps.db.designChecks.dropProposal(row.id);
    }
  };

  /**
   * The branch the hub pushed for an ended `row` ({@link DesignProposalRow}
   * `pushed`, written only by {@link proposeOnto} for that row's own
   * {@link pullBranch}) deleted on origin from the checkout that pushed it,
   * and the row with it. Already gone, it is done; refused, or its machine
   * away, it is tried again with the rest; its machine removed, no sign-in
   * that pushed it is left and the row goes. Nobody is told of a branch.
   */
  const removeBranch = async (row: DesignProposalRow): Promise<void> => {
    const { pushed } = row;
    if (!(pushed && deps.db.machineKnown(pushed.machineId))) {
      deps.db.designChecks.dropProposal(row.id);
      return;
    }
    if (!deps.online(pushed.machineId)) {
      return;
    }
    const branch = shellQuote(`refs/heads/${pushed.branch}`);
    const result = await runIn(deps.run, {
      machineId: pushed.machineId,
      root: pushed.root,
    })(
      [
        `${SAFE_GIT_SHELL}set -u`,
        // git-ls-remote(1), --exit-code: status 2 when no ref matches.
        `git ls-remote --exit-code origin ${branch} >/dev/null; s=$?`,
        `[ "$s" != 2 ] || exit 0`,
        `[ "$s" = 0 ] || exit 4`,
        `git push --quiet origin --delete ${branch}`,
      ].join("\n")
    ).catch((): undefined => undefined);
    if (result?.exitCode === 0) {
      deps.db.designChecks.dropProposal(row.id);
      console.log(
        `[design] ${row.projectId}: ${row.id}'s branch ${pushed.branch} is gone from origin`
      );
      return;
    }
    console.warn(
      `[design] ${row.projectId}: ${row.id}'s branch ${pushed.branch} is not deleted yet: ${result ? failedWords("origin refused", result) : "its machine did not answer"}`
    );
  };

  /**
   * How an approved change stands on the default branch of `repo`, design/
   * read from it by `store`: "there" already, by its commit
   * ({@link landedHolds}) or by what design/ says; "unbased"; or the first
   * file (in design/) that says something else, with what to write where
   * the change still applies.
   */
  const standsAt = async (
    repo: RepositoryAt,
    store: DesignStore,
    row: DesignProposalRow
  ) => {
    const held = await landedHolds(deps.run, repo, row.id);
    if (held !== false) {
      return held === true ? ("there" as const) : held;
    }
    const applies = await appliesAt(store, row.files);
    if (applies instanceof ElysiaStatus) {
      return applies;
    }
    if (!applies) {
      return "unbased" as const;
    }
    if ("stale" in applies) {
      return { files: undefined, path: applies.stale };
    }
    const left = await previewDesign(store, applies.files);
    if (left instanceof ElysiaStatus) {
      return left;
    }
    const [differs] = left;
    return differs
      ? { files: applies.files, path: posix.relative(DESIGN_DIR, differs.path) }
      : ("there" as const);
  };

  /**
   * A CHANGE THE PERSON APPROVED REACHES THE DEFAULT BRANCH, AND NEVER PAST
   * A REVIEW: an approval committed in a clone, once the clone's item is
   * over, or one approved where a pull request must carry it. On the branch
   * already ({@link standsAt}), it is done. While a pull request of the
   * item's work or the hub's own for it is open it waits with it; merged
   * with design/ saying something else, what the review merged stands and
   * it closes ({@link reviewOf}); the hub's own closed unmerged, the review
   * turned it down and it closes. With no review to bring it, by the one
   * rule an unanswered proposal is held to, the hub opens a pull request for
   * it where the project takes changes by one ({@link throughReview}), and
   * writes it there anywhere else; no longer applying, it closes and is said
   * so. Safe to run twice: a run cut off after its push finds its own
   * commit, and one cut off before its pull request was recorded finds it
   * open. A problem leaves it owed.
   */
  const bring = async (row: DesignProposalRow) => {
    const repo = await placeOfApproval(row);
    if (repo === "waits" || repo instanceof ElysiaStatus) {
      return repo;
    }
    // Read before the branch is, so a merge heard of is on the branch as read.
    const review = await reviewOf(row, repo);
    const reviewed = throughReview(row);
    const store = landedStore(
      deps.run,
      repo,
      messageOf(row),
      reviewed ? pullBranch(row) : undefined
    );
    const stands = await standsAt(repo, store, row);
    if (stands === "there") {
      return delivered(row);
    }
    if (review === "waits" || review instanceof ElysiaStatus) {
      return review;
    }
    if (stands instanceof ElysiaStatus) {
      return stands;
    }
    const closing = closingOf(row, stands, review);
    if (closing) {
      return closeApproved(row, closing.closing, closing.notice);
    }
    if (stands === "unbased" || !stands.files) {
      return;
    }
    return reviewed
      ? await proposeOnto(row, repo, store, stands.files)
      : await writeOnto(row, repo, store, stands.files);
  };

  /** `row`'s change committed on its own branch ({@link pullBranch}) and carried into the default branch by a pull request ({@link openPullFor}). */
  const proposeOnto = async (
    row: DesignProposalRow,
    repo: RepositoryAt,
    store: ReturnType<typeof landedStore>,
    files: DesignFile[]
  ) => {
    // Kept before the push, so no branch it makes goes unrecorded.
    deps.db.designChecks.pushing(row.id, {
      branch: pullBranch(row),
      machineId: repo.machineId,
      root: repo.root,
    });
    const committed = await apply(row, store, files);
    if (committed instanceof ElysiaStatus) {
      return committed;
    }
    const onto = await store.onto();
    return typeof onto === "string"
      ? await openPullFor(row, repo, onto, committed)
      : onto;
  };

  /** `row`'s change committed on the default branch itself, and each who counts on it told. */
  const writeOnto = async (
    row: DesignProposalRow,
    repo: RepositoryAt,
    store: ReturnType<typeof landedStore>,
    files: DesignFile[]
  ) => {
    const committed = await apply(row, store, files);
    if (committed instanceof ElysiaStatus) {
      return committed;
    }
    console.log(
      `[design] ${row.projectId}: ${row.id} was approved in a clone that never landed it, committed as ${shortSha(committed.sha)}: ${committed.where}`
    );
    tellWritten(row, committed);
    deps.tellAbove(
      askOf(row),
      "approval-over",
      noticeWords.askAnswered.ran,
      writtenWords(committed)
    );
    delivered(row);
    await recheckAt({ repo });
  };

  /**
   * Why an approved change no longer to be written closes, with what the
   * person reads of it: no base to judge it by, a review that merged
   * something else or turned the hub's own pull request down, or design/ no
   * longer fitting it. Undefined: it is still to be written.
   */
  const closingOf = (
    row: DesignProposalRow,
    stands: "unbased" | { files: DesignFile[] | undefined; path: string },
    review: "merged" | "declined" | "none"
  ): { closing: Closing; notice: (what: string) => string } | undefined => {
    if (stands === "unbased") {
      return {
        closing: unbased(row),
        notice: askWords.approvalUnbasedNotice,
      };
    }
    if (review === "merged") {
      return {
        closing: mergedWithout(row, stands.path),
        notice: askWords.approvalMergedWithoutNotice,
      };
    }
    if (review === "declined") {
      return {
        closing: pullClosed(row),
        notice: askWords.approvalPullClosedNotice,
      };
    }
    if (!stands.files) {
      return {
        closing: staleAt(row, stands.path),
        notice: (what) =>
          askWords.approvalStaleNotice(what, `${DESIGN_DIR}/${stands.path}`),
      };
    }
    return undefined;
  };

  /** One run of {@link bring} at a time, so no approval is written twice. */
  const bringing = Semaphore.makeUnsafe(1);

  /** Each approval still owed to the default branch brought there ({@link bring}); one that can't be now stays owed, and is tried again. */
  const bringOwed = (): void => {
    if (deps.db.designChecks.approvals().length === 0) {
      return;
    }
    const each = Effect.fn("design.bring")(function* (row: DesignProposalRow) {
      if (row.endedAt) {
        return yield* Effect.promise(() => removeBranch(row));
      }
      const refused = yield* Effect.tryPromise(() => bring(row)).pipe(
        Effect.map((came) =>
          came instanceof ElysiaStatus ? came.response : undefined
        ),
        // The hub's command runner throws when a machine does not answer.
        Effect.catch(({ cause }) =>
          Effect.succeed({
            code: "design-machine-unanswered",
            detail: `${cause instanceof Error ? cause.message : String(cause)}.`,
          })
        )
      );
      const after = deps.db.designChecks.proposal(row.id);
      if (after?.endedAt) {
        return yield* Effect.promise(() => removeBranch(after));
      }
      if (refused !== undefined) {
        console.warn(
          `[design] ${row.projectId}: ${row.id} was approved and is not on the default branch yet: ${refused.detail}`
        );
        deps.tellAbove(
          askOf(row),
          "approval-owed",
          askWords.proposalOwedLine,
          askWords.proposalOwed(`${unstopped(refused.detail)}.`)
        );
        const why = NOT_IN_WHY[refused.code];
        if (why !== undefined && !row.refusedAt) {
          deps.db.designChecks.markRefused(row.id, new Date());
          deps.approvalNotIn({
            instanceId: row.instanceId,
            line: askWords.approvalNotIn(unstopped(row.why), why),
            projectId: row.projectId,
            proposal: row.id,
          });
        }
      }
    });
    deps.lifetime.fork(
      "approved design changes brought to the default branch",
      bringing.withPermits(1)(
        Effect.suspend(() =>
          Effect.forEach(deps.db.designChecks.approvals(), each, {
            discard: true,
          })
        )
      )
    );
  };

  /** Its session told that `row`, which the person approved, is committed. */
  const tellWritten = (
    row: DesignProposalRow,
    committed: { sha: string; where: string }
  ): void => {
    const files = row.preview.map((file) => file.path).join(", ");
    deps.tell(
      row.instanceId,
      `The person approved your design proposal ${row.id} (${files}): ${writtenWords(committed)}`,
      noticeWords.askAnswered.ran
    );
  };

  /** Its session told how the person answered `row`: denied, or approved and committed as `sha` at `where`. */
  const answered = (
    row: DesignProposalRow,
    answer:
      | { denied: Extract<PermissionResult, { behavior: "deny" }> }
      | { sha: string; where: string }
  ): void => {
    if ("denied" in answer) {
      const files = row.preview.map((file) => file.path).join(", ");
      const { denied } = answer;
      const reason = denied.message.trim();
      deps.tell(
        row.instanceId,
        `The person declined your design proposal ${row.id} (${files})${reason ? `: “${reason}”` : ""}. design/ is as it was; nothing was written.`,
        noticeWords.askAnswered.declined,
        reason ? [`: “${reason}”`] : undefined
      );
      deps.db.designChecks.dropProposal(row.id);
    } else {
      console.log(
        `[design] ${row.projectId}: ${row.id} approved, committed as ${shortSha(answer.sha)}`
      );
      tellWritten(row, answer);
    }
  };

  return {
    approvalHold,

    /**
     * `design_write`: a system the session is building in its own clone is
     * written at once; any other write is a proposal the person approves.
     */
    write: async (
      actor: InstanceRow,
      given: DesignFileIn[],
      why: string | undefined,
      toolUseId: string | undefined
    ) => {
      const { projectId } = actor;
      if (!projectId) {
        return problem(409, {
          code: "design-no-project",
          detail:
            "A design system belongs to a project; this session is in none.",
        });
      }
      const place = await placeOf(actor, projectId);
      // A problem has no `repo`: the task read's, across the dep, is Any.
      if (!("repo" in place)) {
        return place;
      }
      const store = storeAt(projectId, place, actor.id, actor.title ?? "CawCo");
      if (store instanceof ElysiaStatus) {
        return store;
      }
      const files = await withSources(store, given);
      if (files instanceof ElysiaStatus) {
        return files;
      }
      // Written at once only in the session's own clone, while the system
      // there is its build and not the project's: it lands with its work
      // item, judged in its task's review. Anywhere else, design/ is the
      // project's own place, and the person approves each change.
      const holds =
        place.repo?.workspace && place.base !== undefined
          ? await projectHolds(
              deps.run,
              place.repo,
              place.base,
              place.own ?? []
            )
          : true;
      if (holds instanceof ElysiaStatus) {
        return holds;
      }
      if (holds) {
        return propose(actor, projectId, place, store, files, why, toolUseId);
      }
      const written = await writeDesign(store, files);
      if (written instanceof ElysiaStatus) {
        return written;
      }
      await recheckAt(place);
      return written;
    },

    /**
     * A work item ended: each open proposal made in its own clone goes on
     * waiting on the person, for the default branch ({@link settled}), and
     * each approved in it is brought there ({@link bring}).
     */
    itemEnded: (): Promise<void> => {
      bringOwed();
      return recheck((row) => leftClone(row) !== undefined);
    },

    /** A machine registered, or a pull request moved: what is approved and owed may go now ({@link bring}). */
    bringOwed,

    /**
     * A session folded into `to`, the one it went on in (db `foldContinued`
     * moved its rows): each of `to`'s open proposals is parked again, so
     * its card is drawn under `to`.
     */
    folded: (to: string): void => {
      for (const row of deps.db.designChecks.proposals()) {
        if (row.instanceId === to && open.has(row.id)) {
          park(row);
        }
      }
    },

    /**
     * A commit changed `paths` in `projectId`'s folder: its open proposals
     * on design/ there that it left no longer applying close.
     */
    folderCommitted: (
      projectId: string,
      paths: ReadonlySet<string>
    ): Promise<void> =>
      recheck(
        (row) =>
          row.projectId === projectId &&
          !row.machineId &&
          row.files.some((file) =>
            paths.has(`${DESIGN_DIR}/${inDesign(file.path)}`)
          )
      ),

    /** Whether `requestId` is a design proposal waiting on the person. */
    owns: (requestId: string): boolean => open.has(requestId),

    /**
     * The person's answer: approved, it is written and committed, if it
     * still applies ({@link approve}); denied, design/ stays as it was.
     * Either way its session is told and the ask leaves the ledger; a write
     * that fails is answered as its problem, and its ask stays.
     */
    async answer(requestId: string, result: PermissionResult) {
      const row = deps.db.designChecks.proposal(requestId);
      // Approved already: what is owed of it is brought by itself.
      if (row && !row.approvedAt) {
        if (answering.has(row.id)) {
          return problem(409, {
            code: "design-proposal-answering",
            detail: "That proposal is being answered already.",
          });
        }
        answering.add(row.id);
        try {
          if (result.behavior === "allow") {
            // A write that fails leaves the ask parked; its reason is said
            // here and to the person's answer.
            const committed = await approve(row);
            if (committed instanceof ElysiaStatus) {
              console.warn(
                `[design] ${row.projectId}: ${row.id} was approved and not written: ${committed.response.detail}`
              );
              return committed;
            }
            if (committed === "through review") {
              deps.tell(
                row.instanceId,
                `The person approved your design proposal ${row.id} (${row.preview.map((file) => file.path).join(", ")}). The project takes changes by pull request, so CawCo opens one that carries it; you're told its address once it is open.`,
                noticeWords.askAnswered.ran
              );
            } else {
              answered(row, committed);
            }
          } else {
            answered(row, { denied: result });
          }
        } finally {
          answering.delete(row.id);
        }
      }
      open.delete(requestId);
      deps.settle(requestId);
    },

    /** Every open proposal, parked again as the hub starts: the person's asks outlive it. */
    start: (): void => {
      for (const row of deps.db.designChecks.proposals()) {
        if (row.files.some((file) => file.before === undefined)) {
          closeStale(row, unbased(row));
        } else {
          park(row);
        }
      }
      // design/ may have changed while no hub watched it.
      deps.lifetime.fork(
        "design proposals read again as the hub starts",
        Effect.tryPromise(() => recheck(() => true))
      );
      bringOwed();
      deps.lifetime.every(
        "approved design changes owed to the default branch",
        BRING_EVERY_MS,
        bringOwed
      );
    },
  };
};
