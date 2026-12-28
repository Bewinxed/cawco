/**
 * Judges whether a workspace's harness may read or write a path, by the
 * workspace's policy (`workspace-policy.ts` builds it; the agent writes it
 * into the workspace's state dir as `policy.json`). One judge for every
 * harness: Claude Code's PreToolUse hook (through the workspace's judge,
 * `boundary-judge.ts`), CawCo's OpenCode plugin and pi's file tools all hand
 * it the call as the harness sees it, and it answers with the first path the
 * call may not touch.
 *
 * It imports only node's built-ins (and types, which Bun erases): the judge
 * runs it as a plain Bun script from the workspace's state dir, and
 * OpenCode's server, a Bun binary, imports that same copy
 * (scripts/lint/standalone-scripts.grit).
 *
 * The policy has @anthropic-ai/sandbox-runtime's filesystem shape and
 * semantics (its README, "Filesystem Isolation"): reads are allowed unless
 * denied, and the most specific of a `denyRead` and an `allowRead` entry over
 * a path decides ("`allowRead` takes precedence over `denyRead`… A `denyRead`
 * entry that is more specific than the `allowRead` region it falls inside…
 * still stays denied"); writes are allowed only inside `allowWrite`, and a
 * `denyWrite` entry wins inside it. Every entry is a real path, but the
 * user-layer links in an account's config dir, which srt must bind at their
 * names (`accountLayers` in workspace-policy.ts). A path is judged at its
 * real path, so a link is judged where it points: through one of those
 * links, at the user layer's own entry.
 *
 * Anything the judge cannot decide is refused: a path it cannot resolve, a
 * call whose input is not an object, a policy file it cannot read.
 */

import {
  type Dirent,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  type Stats,
  statfsSync,
  statSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { HarnessKind } from "./harness/kinds";

type Access = "read" | "write";

/**
 * Whether `value` is a JSON object (not null, not an array). Core's
 * `is-record.ts` says the same; this script keeps its own copy, since it
 * runs alone from a workspace's state dir.
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The errno code a failed file call carries (`ENOENT`, `EACCES`, ...), if it carries one: core's `absent.ts` `errnoCode`, kept here for the same reason. */
const errnoCode = (error: unknown): string | undefined =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof error.code === "string"
    ? error.code
    : undefined;

/**
 * How a folder workspace holds what its delegate wrote apart from the
 * person's own files, its folder being theirs (agent layer.ts):
 *
 * - `overlay` (Linux): each filesystem its view lays an overlay over, at
 *   `at`, with the dir that holds all the delegate wrote there. This judge
 *   runs on the host, where the folder shows none of it, so every path is
 *   read through these ({@link heldAt}).
 * - `copy` (macOS): the folder as it was when the workspace's copy was made.
 */
export type FolderLayer =
  | {
      readonly form: "overlay";
      readonly mounts: readonly {
        readonly at: string;
        readonly upper: string;
      }[];
    }
  | { readonly base: string; readonly form: "copy" };

/** A workspace's policy, every path a real path but an account's user-layer links. */
export interface Policy {
  readonly allowRead: readonly string[];
  readonly allowWrite: readonly string[];
  /** The workspace's clone: where a relative path an MCP server is handed may resolve, and where a refusal says to write. */
  readonly clone: string;
  readonly denyRead: readonly string[];
  readonly denyWrite: readonly string[];
  /** A folder workspace's layer; none for a repository's clone, all of which is judged as the delegate's. */
  readonly folder?: FolderLayer;
  /** The user's home dir: what `~` names in a path a tool is handed. */
  readonly home: string;
  /**
   * A place, a person's own folder (core workspace-id.ts `place`): the
   * config a host program loads from a folder, by path from the dir it is
   * found in (clone-denies.ts `PROTECTED_CONFIG`), each refused for writing
   * at any depth, whether it exists or not ({@link protectedConfig}). Its
   * boundary stands nothing in for one that is absent (never write into a
   * person's own folder), so this judge, and the place's guard after each
   * command, keep it. Handed in the policy, as this judge imports nothing.
   */
  readonly protectConfig?: readonly string[];
  /** The workspace's scratch dir: where a refusal also says to write. */
  readonly scratch: string;
}

/**
 * The protected entry a path relative to a place lies at or in, as a
 * relative path: the first of its leading paths that ends in one of
 * `protect` (the policy's `protectConfig`); none when it lies in none.
 */
const protectedConfig = (
  relative: string,
  protect: readonly string[]
): string | undefined => {
  const parts = relative.split("/").filter((part) => part && part !== ".");
  for (const index of parts.keys()) {
    const lead = parts.slice(0, index + 1);
    if (
      protect.some((path) => {
        const names = path.split("/");
        return (
          names.length <= lead.length &&
          lead.slice(lead.length - names.length).join("/") === path
        );
      })
    ) {
      return lead.join("/");
    }
  }
};

export type Verdict =
  { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** One tool call as a harness hands it over. */
export interface Call {
  /** The directory the harness resolves a relative path against. */
  readonly cwd: string;
  readonly harness: HarnessKind;
  readonly input: unknown;
  /**
   * agy: the dirs of its home it tells the model to read, which are this
   * session's: its conversation's (`<app-data>/brain/<id>`), where it saves a
   * command's output too large for the model and each background command's
   * log; each of its MCP servers' (`<app-data>/mcp/<server>`), where it
   * writes the schema of every tool it doesn't declare ("Read the tool's
   * schema file", its `call_mcp_tool`); and agy's own skills
   * (`<app-data>/builtin/skills`), each named in its prompt by its file. Named by the session's host from the
   * conversation agy opened and the servers it handed agy, never by the
   * model.
   */
  readonly ownReads?: readonly string[];
  readonly tool: string;
  /**
   * OpenCode: the dir its server saves a truncated tool output to
   * (`<data>/opencode/tool-output`, observed on 2.0.28). It holds every
   * session's on that server, named by tool-call id alone, so the session
   * reads none of it: the plugin copies each output into the session's own
   * folder, which the policy reads, and names the copy (opencode-plugin.ts
   * `spilled`).
   */
  readonly toolOutput?: string;
  /** Claude Code: the session's transcript, which says which `projects/<slug>/` dir is the session's own. */
  readonly transcript?: string;
}

const ALLOWED: Verdict = { ok: true };

/** The policy's {@link FolderLayer}, read from its record; throws when it is not one. */
const folderLayer = (value: unknown, file: string): FolderLayer => {
  if (isRecord(value)) {
    const { base, form, mounts } = value;
    if (form === "copy" && typeof base === "string") {
      return { form, base };
    }
    if (form === "overlay" && Array.isArray(mounts)) {
      return {
        form,
        mounts: mounts.map((mount: unknown) => {
          if (
            isRecord(mount) &&
            typeof mount.at === "string" &&
            typeof mount.upper === "string"
          ) {
            return { at: mount.at, upper: mount.upper };
          }
          throw new Error(`${file}'s folder names a mount that is not one`);
        }),
      };
    }
  }
  throw new Error(`${file}'s folder is no layer`);
};

/** Reads the policy the agent wrote; throws when it is not there or not one. */
export const readPolicy = (file: string): Policy => {
  // A plain Bun script beside the policy (agent boundary/hook-judge.ts `JUDGE_SCRIPT`):
  // node's built-ins alone, so the record is narrowed here, not by a schema.
  const policy: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (typeof policy !== "object" || policy === null) {
    throw new Error(`${file} is not a policy`);
  }
  const lists = (key: string): readonly string[] => {
    const list: unknown = Reflect.get(policy, key);
    if (!(
      Array.isArray(list) && list.every((one) => typeof one === "string")
    )) {
      throw new Error(`${file} has no ${key} list`);
    }
    return list;
  };
  const named = (key: string): string => {
    const value: unknown = Reflect.get(policy, key);
    if (typeof value !== "string") {
      throw new Error(`${file} names no ${key}`);
    }
    return value;
  };
  const protectConfig: unknown = Reflect.get(policy, "protectConfig");
  if (
    protectConfig !== undefined &&
    !(
      Array.isArray(protectConfig) &&
      protectConfig.every((path) => typeof path === "string")
    )
  ) {
    throw new Error(`${file}'s protectConfig is no list of paths`);
  }
  const folder: unknown = Reflect.get(policy, "folder");
  return {
    allowRead: lists("allowRead"),
    allowWrite: lists("allowWrite"),
    clone: named("clone"),
    denyRead: lists("denyRead"),
    denyWrite: lists("denyWrite"),
    ...(folder === undefined ? {} : { folder: folderLayer(folder, file) }),
    home: named("home"),
    ...(protectConfig === undefined ? {} : { protectConfig }),
    scratch: named("scratch"),
  };
};

/**
 * `path` as the kernel resolves it: each component that exists is followed
 * to its real path, in order, so `..` after a link climbs from where the link
 * points. Past the first component that does not exist the rest is appended
 * as written; a `..` there is refused, because what it names depends on what
 * gets created first.
 */
export const resolveReal = (path: string): string => realOr(path, MISSING);

/**
 * {@link resolveReal} for a path that only ever goes into a deny rule. A
 * component this process may not look up (EPERM, EACCES) is treated like one
 * that does not exist: the path from it on is kept as written, and a `..`
 * after it is refused all the same. macOS's privacy protection answers EPERM
 * for another app's data (`~/Library/Application Support/Google/Chrome`, …)
 * to an agent launchd runs without Full Disk Access.
 *
 * Denying the path as written can only deny more, never open anything: every
 * component before it is still its real path, so the entry names the
 * directory this process would reach by that name, and a deny entry never
 * widens what the policy allows. A path an allow rule takes keeps
 * {@link resolveReal}'s strictness: one it cannot resolve throws.
 */
export const resolveDenied = (path: string): string => realOr(path, UNREADABLE);

/** A component that does not exist: the rest of the path is appended as written. */
const MISSING = new Set(["ENOENT", "ENOTDIR"]);

/** For a deny entry, also a component this process may not look up. */
const UNREADABLE = new Set([...MISSING, "EPERM", "EACCES"]);

/** A path with a `..` of its own. */
const CLIMBS = /(?:^|\/)\.\.(?:\/|$)/u;

/**
 * `path` as one lookup, which follows each link in order as {@link realOr}'s
 * walk does a component at a time; undefined for one that climbs, whose `..`
 * `realpathSync` takes off the text before it looks (Bun 1.4.5), and when a
 * component does not resolve, for the walk to find which and why. A policy resolves a hundred-odd paths for each
 * workspace each look (agent boundary/looks.ts), and walking every one took
 * three system calls a component.
 */
const resolvedWhole = (path: string): string | undefined => {
  if (CLIMBS.test(path)) {
    return;
  }
  try {
    return realpathSync(path);
  } catch (error) {
    // Anything but a lookup that failed is no answer of the file system's.
    if (!errnoCode(error)) {
      throw error;
    }
  }
};

const realOr = (path: string, asWritten: ReadonlySet<string>): string => {
  if (!isAbsolute(path)) {
    throw new Error(`${path} is not an absolute path`);
  }
  return (
    resolvedWhole(path) ??
    follow(path, asWritten, (next) => ({ real: realpathSync(next) })).real
  );
};

/** What stands at one component of a path: its real path, or the link to follow from it. */
type Step =
  | { readonly real: string }
  | { readonly link: string; readonly written: boolean };

/** What `look` says stands at `next`, or why nothing does, where it fails with a code of `asWritten`. */
const lookedUp = (
  look: (next: string) => Step,
  next: string,
  asWritten: ReadonlySet<string>
): Step | { readonly missing: unknown } => {
  try {
    return look(next);
  } catch (error) {
    if (asWritten.has(errnoCode(error) ?? "")) {
      return { missing: error };
    }
    throw error;
  }
};

/** The components of `path`; throws for one that is not absolute. */
const componentsOf = (path: string): string[] => {
  if (!isAbsolute(path)) {
    throw new Error(`${path} is not an absolute path`);
  }
  return path.split("/").filter(Boolean);
};

/** How many links the kernel follows for one path before it answers ELOOP (path_resolution(7)). */
const LINKS_FOLLOWED = 40;

/** How {@link follow} takes a path that climbs out of a folder that does not exist: refused, or by its text, as the folder would stand once made. */
type PastMissing = "byText" | "refused";

/** Where a path leads. */
interface Led {
  /** The links on the way whose own target does not exist, each at its place: opening the path to write makes what they name. */
  readonly dangling: readonly string[];
  /** Why the path does not wholly exist, when it does not: what the first look at nothing failed with. */
  readonly missing?: unknown;
  readonly real: string;
  /** Whether any link followed is one the workspace's delegate wrote. */
  readonly written: boolean;
}

/**
 * `path` a component at a time, as the kernel resolves it: `look` says what
 * stands at each, and throws as the kernel does when nothing is there. Past
 * the first that fails with a code of `asWritten`, the rest is appended as
 * written ({@link pastLookup}).
 */
const follow = (
  path: string,
  asWritten: ReadonlySet<string>,
  look: (next: string) => Step,
  pastMissing: PastMissing = "refused"
): Led => {
  let parts = componentsOf(path);
  /** Each link whose target the walk may still be in: its place, and how many components were left to walk after it. */
  let links: { at: string; left: number }[] = [];
  let followed = 0;
  let current = "/";
  let written = false;
  for (let part = parts.shift(); part !== undefined; part = parts.shift()) {
    if (part === ".") {
      continue;
    }
    if (part === "..") {
      current = dirname(current);
      continue;
    }
    const next = join(current, part);
    const step = lookedUp(look, next, asWritten);
    if ("real" in step) {
      current = step.real;
      continue;
    }
    if ("missing" in step) {
      const { length } = parts;
      // The links whose own target `next` is part of, not those the walk is past.
      links = links.filter(({ left }) => length >= left);
      if (pastMissing === "byText" && parts.includes("..")) {
        parts = componentsOf(join(next, ...parts));
        links = links.map(({ at }) => ({ at, left: 0 }));
        current = "/";
        continue;
      }
      return {
        dangling: links.map(({ at }) => at),
        missing: step.missing,
        real: pastLookup(path, next, parts, step.missing),
        written,
      };
    }
    links.push({ at: next, left: parts.length });
    followed += 1;
    if (followed > LINKS_FOLLOWED) {
      throw new Error(
        `${path} leads through more than ${LINKS_FOLLOWED} links`
      );
    }
    written ||= step.written;
    current = isAbsolute(step.link) ? "/" : current;
    parts.unshift(...step.link.split("/").filter(Boolean));
  }
  return { dangling: [], real: current, written };
};

/** `path` past `next`, a component that could not be looked up (`cause`): `rest` appended as written, refused when it climbs. */
const pastLookup = (
  path: string,
  next: string,
  rest: readonly string[],
  cause: unknown
): string => {
  if (rest.includes("..")) {
    throw new Error(
      `${path} climbs out of ${next}, which ${MISSING.has(errnoCode(cause) ?? "") ? "does not exist" : "cannot be looked up"}`,
      { cause }
    );
  }
  return join(next, ...rest);
};

const within = (path: string, root: string): boolean =>
  root === "/" || path === root || path.startsWith(`${root}/`);

/** The longest entry of `roots` that `path` lies in, if any. */
const deepest = (roots: readonly string[], path: string): string | undefined =>
  roots
    .filter((root) => within(path, root))
    .reduce<string | undefined>(
      (found, root) => (found && found.length >= root.length ? found : root),
      undefined
    );

/** What {@link heldAt} reads of a policy. */
type Layered = Pick<Policy, "allowWrite" | "clone" | "folder">;

/** Whether files `a` and `b` are one: the same link, or the same bytes; false when either can't be read. */
const sameFile = (a: string, b: string): boolean => {
  try {
    return lstatSync(a).isSymbolicLink()
      ? readlinkSync(a) === readlinkSync(b)
      : readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
};

/**
 * Where this process reads `path`, whose parent is a real path, as the
 * workspace sees it, and whether its delegate wrote it rather than the
 * person whose folder it is. In a Linux view what the delegate wrote is in
 * the upper of the overlay over it; in a copy, whatever differs from its
 * base. Whatever else the workspace writes (its scratch dir), and all of a
 * repository's clone, is the delegate's.
 */
const heldAt = (
  { allowWrite, clone, folder }: Layered,
  path: string
): { at: string; written: boolean } => {
  if (folder?.form === "overlay") {
    const over = deepest(
      folder.mounts.map(({ at }) => at),
      path
    );
    const mount = folder.mounts.find((each) => each.at === over);
    const upper = mount && join(mount.upper, path.slice(mount.at.length));
    if (upper !== undefined && present(upper)) {
      return { at: upper, written: true };
    }
  }
  const root = deepest(allowWrite, path);
  if (folder && root === clone) {
    return {
      at: path,
      written:
        folder.form === "copy" &&
        !sameFile(path, join(folder.base, path.slice(clone.length))),
    };
  }
  return { at: path, written: root !== undefined };
};

/** How a view's upper marks a file the delegate removed: a character device numbered 0/0 (overlayfs.rst, "Whiteouts and opaque directories"). */
const isWhiteout = (stat: Stats): boolean =>
  stat.isCharacterDevice() && stat.rdev === 0;

/** What the workspace's `path` links to, read where it is held (`at`); undefined for what is no link. Throws as the kernel does when nothing is there, a file its view shows removed among them. */
const linkAt = (at: string, path: string): string | undefined => {
  const stat = lstatSync(at);
  if (at !== path && isWhiteout(stat)) {
    throw Object.assign(new Error(`${path} was removed`), { code: "ENOENT" });
  }
  return stat.isSymbolicLink() ? readlinkSync(at) : undefined;
};

/**
 * `path` as the workspace resolves it, each component where it holds it
 * ({@link heldAt}), as {@link resolveReal} resolves the host's own; and
 * whether any link on the way is one its delegate wrote.
 */
const resolveHeld = (
  policy: Layered,
  path: string,
  pastMissing?: PastMissing
): Led =>
  follow(
    path,
    MISSING,
    (next) => {
      const held = heldAt(policy, next);
      const link = linkAt(held.at, next);
      return link === undefined
        ? { real: next }
        : { link, written: held.written };
    },
    pastMissing
  );

/** What stands at `next` on the host, a link that leads nowhere yet as the link it is. */
const lookOnHost = (next: string): Step => {
  try {
    return { real: realpathSync(next) };
  } catch (error) {
    if (!MISSING.has(errnoCode(error) ?? "")) {
      throw error;
    }
    const link = linkAt(next, next);
    if (link === undefined) {
      throw error;
    }
    return { link, written: false };
  }
};

/**
 * Every place a tool that opens `path` touches: where it leads, and each link
 * on the way whose target does not exist yet, at its own place. A write
 * through such a link makes the file it names, so where it leads is judged;
 * a deny entry names one by its own place ({@link resolveDenied}), so that is
 * judged too.
 */
const touchedIn = (policy: Layered, path: string): string[] => {
  const { dangling, real } =
    policy.folder?.form === "overlay"
      ? resolveHeld(policy, path, "byText")
      : follow(path, MISSING, lookOnHost, "byText");
  return [...new Set([...dangling, real])];
};

/** `path`'s real path as the workspace sees it: through its view's layers on Linux, the host's own otherwise. */
const realIn = (policy: Layered, path: string): string =>
  policy.folder?.form === "overlay"
    ? resolveHeld(policy, path).real
    : resolveReal(path);

const refused = (reason: string): Verdict => ({ ok: false, reason });

const elsewhere = (policy: Policy): string =>
  `Write in the workspace's clone (${policy.clone}) or its scratch dir (${policy.scratch}) instead.`;

/** Why a write in `denied` is refused, and where it is made instead. A workspace over the person's home, or over a copy of a folder of theirs, already writes in its clone: what is closed in it is changed from outside. */
const neverWritten = (policy: Policy, denied: string): string =>
  within(policy.home, policy.clone) || policy.folder?.form === "copy"
    ? `${denied}, which is closed to work in a workspace because this computer runs from it: change it with CawCo's admin tools, or in a terminal on this computer.`
    : `${denied}, which this workspace never writes: the host reads it outside any boundary. ${elsewhere(policy)}`;

/**
 * Whether `policy` lets a harness `access` `path`, an absolute path: every
 * place it touches ({@link touchedIn}).
 */
const judge = (policy: Policy, path: string, access: Access): Verdict => {
  let touched: string[];
  try {
    touched = touchedIn(policy, path);
  } catch (error) {
    return refused(
      `${path} could not be resolved (${error instanceof Error ? error.message : String(error)}), so it is not ${access === "read" ? "read" : "written"}.`
    );
  }
  return (
    touched
      .map((real) => judgeReal(policy, path, real, access))
      .find((verdict) => !verdict.ok) ?? ALLOWED
  );
};

/**
 * Whether `policy` lets a harness `access` `real`, a real path that `path`
 * names. Reads: the deeper of the deepest `denyRead` and `allowRead` entry
 * over it decides, a tie denies. Writes: a `denyWrite` entry over it refuses,
 * and so does no `allowWrite` entry over it, or a deeper `denyRead` one: what
 * is hidden in a folder that is written is not written.
 */
const judgeReal = (
  policy: Policy,
  path: string,
  real: string,
  access: Access
): Verdict => {
  const named = real === path ? path : `${path} (${real})`;
  if (access === "read") {
    const denied = deepest(policy.denyRead, real);
    const allowed = deepest(policy.allowRead, real);
    if (
      denied !== undefined &&
      (allowed === undefined || allowed.length <= denied.length)
    ) {
      return refused(
        `${named} lies in ${denied}, which this workspace does not read. It reads its clone (${policy.clone}), its scratch dir (${policy.scratch}), toolchains, the user's Claude Code layer and, on the hub's machine, its own project's folder.`
      );
    }
    return ALLOWED;
  }
  const config =
    policy.protectConfig && within(real, policy.clone)
      ? protectedConfig(real.slice(policy.clone.length), policy.protectConfig)
      : undefined;
  if (config !== undefined) {
    return refused(
      `${named} is protected config (${config}): a host session would load it from this folder outside any boundary, so it is never written from inside it.`
    );
  }
  const denied = deepest(policy.denyWrite, real);
  if (denied !== undefined) {
    return refused(`${named} lies in ${neverWritten(policy, denied)}`);
  }
  const written = deepest(policy.allowWrite, real);
  const hidden = deepest(policy.denyRead, real);
  if (
    written !== undefined &&
    hidden !== undefined &&
    hidden.length > written.length
  ) {
    return refused(`${named} lies in ${neverWritten(policy, hidden)}`);
  }
  if (written === undefined) {
    return refused(
      `${named} is outside what this workspace writes. ${elsewhere(policy)}`
    );
  }
  return ALLOWED;
};

/**
 * The policy a Claude session judges by: the workspace's, with the session's
 * own `projects/<slug>/` dir (its transcripts and tool results) readable. The
 * transcript is named by the CLI, never by the model. A transcript in no
 * `projects/<slug>/` adds nothing.
 */
const claudeSession = (
  policy: Policy,
  transcript: string | undefined
): Policy => {
  if (!(transcript && isAbsolute(transcript))) {
    return policy;
  }
  const project = dirname(transcript);
  if (basename(dirname(project)) !== "projects") {
    return policy;
  }
  return {
    ...policy,
    allowRead: [...policy.allowRead, resolveReal(project)],
  };
};

/**
 * The policy an OpenCode session judges by: the workspace's, with its
 * server's saved-output dir denied ({@link Call.toolOutput}), every session's
 * on that server.
 */
const opencodeSession = (policy: Policy, call: Call): Policy => ({
  ...policy,
  denyRead: call.toolOutput
    ? [...policy.denyRead, resolveDenied(call.toolOutput)]
    : policy.denyRead,
});

/**
 * The policy an agy session judges by: the workspace's, with its own
 * conversation's dir, its MCP servers' and agy's own skills in its home readable
 * ({@link Call.ownReads}), and nothing else of the home: no other
 * conversation's, and not its settings, sign-in or hook.
 */
const agySession = (policy: Policy, call: Call): Policy => ({
  ...policy,
  allowRead: [
    ...policy.allowRead,
    ...(call.ownReads ?? []).filter(isAbsolute).map(resolveReal),
  ],
});

/** What each harness adds to the policy for its own sessions; see {@link sessionPolicy}. */
const SESSION_POLICY: Record<
  HarnessKind,
  ((policy: Policy, call: Call) => Policy) | undefined
> = {
  claude: (policy, call) => claudeSession(policy, call.transcript),
  opencode: opencodeSession,
  pi: undefined,
  codex: undefined,
  agy: agySession,
};

/**
 * The policy a call is judged by: the workspace's, with what the harness
 * itself keeps for the session to read back. Claude: {@link claudeSession}.
 * OpenCode: {@link opencodeSession}. pi keeps its saved outputs in the
 * session's own folder, which the policy already reads. Codex saves none
 * (it keeps a large output's head and tail). agy: {@link agySession}; its
 * commands, which run in the boundary, read none of the home.
 */
const sessionPolicy = (policy: Policy, call: Call): Policy => {
  const session = SESSION_POLICY[call.harness];
  return session ? session(policy, call) : policy;
};

/** A path field of a built-in tool, and what reading or writing it is. */
interface Field {
  readonly access: Access;
  /** Where the tool searches when the field is left out: the call's cwd. */
  readonly defaultsToCwd?: boolean;
  /** The tool looks for an entry already there, by other spellings of its name too ({@link LOOKS}). */
  readonly finds?: boolean;
  /** A glob pattern: its part before the first wildcard is the path. */
  readonly glob?: boolean;
  readonly key: string;
  /** One source or several, each a file's path or an http(s) URL, which is no file. */
  readonly media?: boolean;
  /** OpenCode's and Codex's patch: the paths its patch text names. */
  readonly patch?: boolean;
  /**
   * The tool always names this path: a call without it is refused, so a
   * field the table misnames refuses the tool rather than lets it pass
   * unjudged. agy's, whose schemas the binary does not publish.
   */
  readonly required?: boolean;
  /** The harness hands its hook this path as the model wrote it, and the tool drops the space around it. */
  readonly trims?: boolean;
}

const read = (key: string, extra: Partial<Field> = {}): Field => ({
  key,
  access: "read",
  ...extra,
});
const write = (key: string, extra: Partial<Field> = {}): Field => ({
  key,
  access: "write",
  ...extra,
});

/**
 * Each harness's built-in file tools, by the path fields their schemas
 * document. Claude Code: code.claude.com/docs/en/tools-reference. OpenCode
 * 2.6.7: the input schemas its server sends the model (`patch` replaces
 * `edit` and `write` for `gpt-` models; `generate_image` and
 * `generate_video` are offered while a provider has a model for them). pi
 * 1.11.0: dist/core/tools/*.d.ts.
 * agy 1.5.18: the arguments its `PreToolUse` hook is handed (`Path`,
 * absolute), each required (core harness/agy.ts `AGY_TOOLS` holds every
 * tool and its class).
 * A shell tool is judged by the boundary its command runs in, never here.
 * Every tool not in its harness's table is judged by {@link argumentPaths}.
 */
const BUILT_INS: Record<HarnessKind, Record<string, readonly Field[]>> = {
  claude: {
    Bash: [],
    Monitor: [],
    Read: [read("file_path", { finds: true })],
    Write: [write("file_path")],
    Edit: [write("file_path", { finds: true })],
    MultiEdit: [write("file_path", { finds: true })],
    NotebookEdit: [write("notebook_path", { finds: true })],
    NotebookRead: [read("notebook_path", { finds: true })],
    Glob: [
      read("path", { defaultsToCwd: true, trims: true }),
      read("pattern", { glob: true, trims: true }),
    ],
    Grep: [read("path", { defaultsToCwd: true, trims: true })],
    LS: [read("path", { trims: true })],
    // Names a skill, not a path: what it loads is judged by {@link InstructionFiles.loader}.
    Skill: [],
  },
  opencode: {
    shell: [],
    read: [read("path")],
    write: [write("path")],
    edit: [write("path")],
    glob: [
      read("path", { defaultsToCwd: true }),
      read("pattern", { glob: true }),
    ],
    grep: [read("path", { defaultsToCwd: true })],
    patch: [write("patchText", { patch: true })],
    // Its server reads each source and saves the result, on the host.
    generate_image: [read("images", { media: true }), write("path")],
    generate_video: [
      read("start", { media: true }),
      read("end", { media: true }),
      read("references", { media: true }),
      write("path"),
    ],
  },
  pi: {
    bash: [],
    read: [read("path", { finds: true })],
    write: [write("path")],
    edit: [write("path", { finds: true })],
    ls: [read("path", { defaultsToCwd: true, finds: true })],
    find: [
      read("path", { defaultsToCwd: true, finds: true }),
      read("pattern", { glob: true }),
    ],
    grep: [read("path", { defaultsToCwd: true, finds: true })],
  },
  // Codex 0.169.0's hook payloads: `exec_command` as `Bash` with its
  // `command`, `apply_patch` with its patch text as `command`, in the patch
  // format OpenCode's is (Codex audit 2026-11-17, probe C-a). Its workspace
  // sessions run every tool in the boundary's execution environment, which
  // judges a file by the file system; this table judges the hook route.
  codex: {
    Bash: [],
    apply_patch: [write("command", { patch: true })],
    view_image: [read("path")],
  },
  agy: {
    run_command: [],
    read_file: [read("Path", { required: true })],
    write_file: [write("Path", { required: true })],
    edit_file: [write("Path", { required: true })],
  },
};

/**
 * CawCo's own MCP server: the arguments of each of its tools that name a
 * file on the machine, from the input schemas the hub serves
 * (packages/hub/src: artifacts/tools.ts, delegation-tools.ts), each with
 * what the hub does to the file on the session's behalf. Read: the hub
 * reads it and hands it to the person or a service, never back to the
 * session — `show_image`'s `path` (the dashboard renders it from disk),
 * `artifact_create`'s `dir` (a preview's folder served, or a page's
 * page.html read) and
 * `generate_image`'s `reference_images` (uploaded with the prompt). Write:
 * `generate_image`'s `output_path`, the new PNG. Each is judged against the
 * workspace's own policy, its read set like its write set: the hub reads
 * outside any boundary, so a file the session may not read is not shown,
 * sent or uploaded for it either. Shown (`show`): a read that may also lie in
 * another workspace's scratch dir or clone, for the hub to decide
 * ({@link handedToHub}): a session shows the person its delegates'
 * screenshots, and only the hub knows its delegates (hub shown-files.ts).
 * Every other argument of a cawco
 * tool names no file, whatever its name: `artifact_create`'s `path` is a
 * preview's URL path, `artifact_update`'s `patch[].path` a JSON Pointer, `folder_*`
 * and `memory_*`'s `path` a file in the project's folder on the hub,
 * `admin_memory_write`'s `path` a document under the fleet's memories, a
 * connector's or relay's `*_path` a dot path into what it is answered,
 * `delegate`'s and `task_*`'s `outputs` files in the delegate's own
 * workspace. A cawco tool missing here names no file. The `mcp-file-args`
 * probe holds this table to the hub's schemas.
 */
const CAWCO_FILE_ARGS: Readonly<
  Record<string, Readonly<Record<string, Access | "show">>>
> = {
  artifact_create: { dir: "read" },
  generate_image: { output_path: "write", reference_images: "read" },
  show_image: { path: "show" },
};

/** Where on its machine a workspace keeps its files, named by its id's first 8 characters. */
export interface WorkspaceArea {
  readonly id8: string;
  readonly kind: "clone" | "scratch";
}

/** Its scratch dir `.cawco/tmp/<id8>` (paths/workspace.ts `workspaceScratchDir`) and its clone `.worktrees/<repo>-<id8>` (agent workspace.ts), under home. */
const AREA =
  /^(?:\.cawco\/tmp\/([0-9a-f]{8})|\.worktrees\/[^/]+-([0-9a-f]{8}))(?:\/|$)/u;

/**
 * The workspace area `path` lies in, read from the path as written under
 * `home`; none when it lies in none. The judge and the hub read a shown
 * path by this one rule.
 */
export const workspaceArea = (
  path: string,
  home: string
): WorkspaceArea | undefined => {
  if (!path.startsWith(`${home}/`)) {
    return;
  }
  const match = AREA.exec(path.slice(home.length + 1));
  if (!match) {
    return;
  }
  return match[1]
    ? { kind: "scratch", id8: match[1] }
    : { kind: "clone", id8: match[2] };
};

/**
 * Whether a shown path the policy does not read is the hub's to decide: it
 * is absolute, names no `.` or `..`, lies in a workspace area as written and
 * at its real path both (so the hub, which reads only the words, judges the
 * file itself), and nothing but the home dir's deny refuses it (a credential
 * store stays refused).
 */
const handedToHub = (policy: Policy, path: string): boolean => {
  const written = workspaceArea(path, policy.home);
  if (
    !written ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    return false;
  }
  try {
    const real = resolveReal(path);
    const home = resolveReal(policy.home);
    const actual = workspaceArea(real, home);
    return (
      actual?.kind === written.kind &&
      actual.id8 === written.id8 &&
      deepest(policy.denyRead, real) === home
    );
  } catch {
    return false;
  }
};

/** The cawco tool a harness's tool name is: Claude Code's and Codex's `mcp__cawco__<tool>`, OpenCode's `cawco_<tool>`, agy's `mcp_cawco_<tool>`; none for pi's bare names. Its own copy of core cawco-tools.ts `cawcoToolPrefix`, as this file runs alone; scripts/judge-copies-check.ts holds the two alike. */
export const CAWCO_PREFIX: Record<HarnessKind, string | undefined> = {
  claude: "mcp__cawco__",
  opencode: "cawco_",
  pi: undefined,
  codex: "mcp__cawco__",
  agy: "mcp_cawco_",
};

const cawcoTool = (call: Call): string | undefined => {
  const prefix = CAWCO_PREFIX[call.harness];
  return prefix && call.tool.startsWith(prefix)
    ? call.tool.slice(prefix.length)
    : undefined;
};

/**
 * The path parameters of the fleet's other MCP servers whose names the
 * suffix rule ({@link PATH_KEY}) misses: chrome-devtools `upload_file`
 * `filePaths`. Every other path parameter of chrome-devtools (`filePath`,
 * `baseFilePath`, `currentFilePath`, `outputDirPath`) ends in a suffix the
 * rule covers. backlot, Exa, Firecrawl and mobbins take no local path; a
 * `file://` URL any of them is handed is judged by {@link URL_KEY}.
 */
const PATH_PARAMS = new Set(["filePaths"]);

/** A parameter named as a path: one ending in path, file, dir, directory or filename. */
const PATH_KEY = /(path|file|dir|directory|filename)$/iu;

/** A parameter named as a URL, which a `file://` value makes a path. */
const URL_KEY = /(url|urls|uri)$/iu;

/** A source OpenCode downloads rather than reads from disk (its image tool's own `/^https?:\/\//i`). */
const WEB_URL = /^https?:\/\//iu;

const strings = (value: unknown): string[] => {
  if (typeof value === "string") {
    return value ? [value] : [];
  }
  return Array.isArray(value)
    ? value.filter(
        (item): item is string => typeof item === "string" && item !== ""
      )
    : [];
};

/** What a browser shows a page's source by, before the page's own URL. */
const VIEW_SOURCE = /^\s*view-source:/iu;

/** The file `url` names, as a browser reads it (its scheme in any case, space around it dropped); none for a URL of anything else. */
const fileOfUrl = (url: string): string[] => {
  const parsed = URL.parse(url.replace(VIEW_SOURCE, ""));
  return parsed?.protocol === "file:" ? [fileURLToPath(parsed)] : [];
};

/**
 * Every path an argument of a tool in no table names, at any depth: each
 * value of a parameter named as a path ({@link PATH_KEY}, {@link
 * PATH_PARAMS}), and each `file:` value of one named as a URL. A server
 * whose schemas are not known here is judged by its arguments' names, so a
 * path it is handed never escapes the policy.
 */
const argumentPaths = (input: unknown): string[] => {
  const found: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item);
      }
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }
    for (const [key, field] of Object.entries(value)) {
      if (PATH_KEY.test(key) || PATH_PARAMS.has(key)) {
        found.push(...strings(field));
      } else if (URL_KEY.test(key)) {
        found.push(...strings(field).flatMap(fileOfUrl));
      }
      walk(field);
    }
  };
  walk(input);
  return found;
};

/** A patch's file headers, as OpenCode 2.6.7 (its util/src/patch.ts) and Codex 0.180.0 (its apply-patch/src/streaming_parser.rs) read them: each file it adds, deletes, updates or moves to. */
const PATCH_HEADER =
  /^\*\*\* (?:Add File|Delete File|Update File|Move to):(.*)$/su;
const UPDATE_HEADER = "*** Update File:";
const MOVE_HEADER = "*** Move to:";
/** What JavaScript's `trim` and Rust's take off a line's start, together. */
const LEADING_SPACE = /^[\s\u0085]+/u;
const TRAILING_SPACE = /[\s\u0085]+$/u;

/**
 * The files a patch names. Both agents split it at `\n` alone, so any other
 * line break is part of a name, and take a header with space before it, but
 * for one in an update's body, where a line that starts with a space is the
 * file's own text. OpenCode trims the name; Codex keeps the space before it,
 * which makes `  /a` a path relative to its folder. Both are named.
 */
const patchPaths = (text: string): string[] => {
  let updating = false;
  return text
    .trim()
    .split("\n")
    .flatMap((line) => {
      const ended = line.replace(TRAILING_SPACE, "");
      const header = updating ? ended : ended.replace(LEADING_SPACE, "");
      const named = PATCH_HEADER.exec(header)?.[1];
      if (named === undefined) {
        return [];
      }
      // A move is part of its update, whose body goes on after it.
      updating =
        header.startsWith(UPDATE_HEADER) ||
        (updating && header.startsWith(MOVE_HEADER));
      const written = named.startsWith(" ") ? named.slice(1) : named;
      return written.trim() === ""
        ? []
        : [...new Set([written, written.trim()])];
    });
};

/** A glob pattern's part before its first wildcard, as a path; `.` when it starts with one. */
const globRoot = (pattern: string): string => {
  const parts = pattern.split("/");
  const fixed: string[] = [];
  for (const part of parts) {
    if (WILDCARD.test(part)) {
      break;
    }
    fixed.push(part);
  }
  const root = fixed.join("/");
  if (root !== "") {
    return root;
  }
  return pattern.startsWith("/") ? "/" : ".";
};

const WILDCARD = /[*?[\]{}]/u;

/**
 * `~` and `~/…` name the home dir, as several tools expand them. Joined as
 * written, never normalised.
 */
const expandHome = (path: string, home: string): string => {
  if (path === "~") {
    return home;
  }
  return path.startsWith("~/") ? `${home}/${path.slice(2)}` : path;
};

/** `path` against each base it may be resolved from, `~` as the home dir and as a name of its own. */
const against = (
  path: string,
  bases: readonly string[],
  home: string
): string[] => {
  const expanded = expandHome(path, home);
  return [
    ...(isAbsolute(expanded) ? [expanded] : []),
    ...(isAbsolute(path) ? [] : bases.map((base) => `${base}/${path}`)),
  ];
};

/** The spaces pi takes for a plain one (its tools/path-utils.js `UNICODE_SPACES`). */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu;
/** The space before AM or PM in a screenshot's name, which macOS writes as U+202F. */
const BEFORE_MERIDIEM = /[ \u202F](AM|PM)\./giu;
/** A path written as a file's URL, in any case and with one slash or more. */
const FILE_URL = /^file:(?:\/\/)?(?=\/)/iu;
const URL_START = /^file:\/\//iu;

/** `path` and the other spellings pi tries (1.11.0's dist/core/tools/path-utils.js `forms`). */
const piForms = (path: string): string[] =>
  [path, path.replace(UNICODE_SPACES, " ")].flatMap((one) => {
    const decomposed = one.normalize("NFD");
    return [
      one,
      one.replace(/ (AM|PM)\./giu, "\u202F$1."),
      decomposed,
      one.replaceAll("'", "\u2019"),
      decomposed.replaceAll("'", "\u2019"),
    ];
  });

/** A `file://` URL's other spellings, as pi makes them: each name of its path varied alike (`urlForms` there); none for a URL that does not read. */
const piUrlForms = (href: string): string[] => {
  const url = URL.parse(href);
  if (!url) {
    return [];
  }
  let names: string[][];
  try {
    names = url.pathname
      .split("/")
      .map((name) => piForms(decodeURIComponent(name)));
  } catch {
    return [];
  }
  return [...names[0].keys()].slice(1).map((form) => {
    const varied = new URL(url);
    varied.pathname = names
      .map((name) => encodeURIComponent(name[form]).replaceAll(/%3A/giu, ":"))
      .join("/");
    return varied.href;
  });
};

/** What pi reads as a URL: this alone, in lower case. */
const PI_URL = "file://";

/** Every place pi's `read`, `edit`, `ls`, `find` and `grep` look for `path` (`readCandidates` there, placed by dist/utils/paths.js `resolvePath`). */
const piLooks = (path: string, cwd: string, home: string): string[] =>
  (path.startsWith(PI_URL) ? [path, ...piUrlForms(path)] : piForms(path)).map(
    (form) =>
      resolve(
        cwd,
        form.startsWith(PI_URL) ? fileURLToPath(form) : expandHome(form, home)
      )
  );

/** A screenshot's name with either space before its AM or PM, in the whole of `path` and in its last name alone. */
const meridiemForms = (path: string): string[] =>
  ["\u202F", " "].flatMap((space) => {
    const spaced = (text: string): string =>
      text.replace(BEFORE_MERIDIEM, `${space}$1.`);
    return [spaced(path), join(dirname(path), spaced(basename(path)))];
  });

/**
 * Every place a harness's tools may look for an entry that must be there: pi's
 * ({@link piLooks}), and Claude Code's of a screenshot's name. OpenCode's
 * `read` tries the folder's files whose plain spelling is the same, and no
 * link (2.6.7's tool/plugin/read.ts `alternatePath`: an entry whose type is
 * `file`), so none that leads elsewhere. Codex tries none, nor does
 * Antigravity (measured on 1.6.4).
 */
const LOOKS: Partial<
  Record<
    HarnessKind,
    (path: string, cwd: string, home: string) => readonly string[]
  >
> = {
  claude: (path, cwd) => meridiemForms(resolve(cwd, path)),
  pi: piLooks,
};

/** What a path a tool is handed may name. */
interface Reading {
  /** Where a relative one starts. */
  readonly bases: readonly string[];
  readonly home: string;
  /** The tool drops the space around it ({@link Field.trims}). */
  readonly trims?: boolean;
  /** Nobody has read how the tool opens it: an MCP server's. */
  readonly unknown?: boolean;
}

/**
 * Every path a tool may open for `path` as written. Read from each agent's
 * own source, on 2026-12-25: Claude Code 2.1.358, which hands its hook the
 * path a file tool opens; OpenCode 2.6.7 (file-access.ts `resolvePath`), pi
 * 1.11.0 (utils/paths.js `resolvePath`) and Codex 0.180.0
 * (utils/path-uri `join`). Antigravity's is closed, and was measured on
 * 1.6.4, as Claude Code's `Grep` and `Glob` were on 2.1.358.
 *
 * Each of them resolves it as text: `link/../a` is `a`, where the system
 * climbs from where the link leads, and a slash at the end goes. So it is
 * judged resolved. Where that is not known it is judged as written too, and
 * with the space around it dropped. A `file:` URL, which pi (in lower case)
 * and Antigravity read as the file it names, is judged as that and as a name,
 * and where it is not known as the path after its start, undecoded, too; `~`,
 * which some take for the home dir, as that and as a name. Each reading is
 * one more place to judge, and none stands in for another.
 */
export const opened = (
  path: string,
  { bases, home, trims, unknown }: Reading
): string[] => {
  const texts = (trims || unknown ? [path, path.trim()] : [path]).flatMap(
    (one) => [
      one,
      ...(FILE_URL.test(one) || URL_START.test(one)
        ? [fileURLToPath(one), ...(unknown ? [one.replace(FILE_URL, "")] : [])]
        : []),
    ]
  );
  return [
    ...new Set(
      texts
        .flatMap((one) => against(one, bases, home))
        .flatMap((one) => (unknown ? [one, resolve(one)] : [resolve(one)]))
    ),
  ];
};

/**
 * The places of {@link LOOKS} with something at them. The tool takes the first
 * of them, and the judge every one: which is first is never asked, as what a
 * session puts at one place would hide the next. So a file beside a link out
 * whose name is another spelling of its own is refused too.
 */
const looked = (
  policy: Policy,
  harness: HarnessKind,
  path: string,
  cwd: string
): string[] =>
  [...new Set(LOOKS[harness]?.(path, cwd, policy.home))].filter((place) =>
    mayStand(policy, place)
  );

interface Target {
  readonly access: Access;
  readonly path: string;
  /** A shown path named absolute: the hub decides it when the policy does not read it ({@link handedToHub}). */
  readonly shown?: boolean;
}

/** Every path a call names, with the access it asks. */
const targets = (policy: Policy, call: Call): Target[] => {
  const { input } = call;
  if (!isRecord(input)) {
    throw new Error("its input is not an object");
  }
  const fields = BUILT_INS[call.harness][call.tool];
  if (!fields) {
    // An MCP tool: every path it names is judged against the call's
    // directory and the clone, where an MCP server may resolve it. A cawco
    // tool names the files its table says, with the access it gives each;
    // any other tool, those its arguments' names say, each judged as a
    // write, the strictest case.
    const cawco = cawcoTool(call);
    const paths: { access: Access | "show"; path: string }[] =
      cawco === undefined
        ? argumentPaths(input).map((path) => ({ path, access: "write" }))
        : Object.entries(CAWCO_FILE_ARGS[cawco] ?? {}).flatMap(
            ([key, access]) =>
              strings(input[key]).map((path) => ({ path, access }))
          );
    return paths.flatMap(({ path, access }) =>
      opened(path, {
        bases: [...new Set([call.cwd, policy.clone])],
        home: policy.home,
        unknown: true,
      }).map((resolved): Target =>
        access === "show"
          ? { path: resolved, access: "read", shown: isAbsolute(path) }
          : { path: resolved, access }
      )
    );
  }
  const from = (
    path: string,
    { finds, trims }: Pick<Field, "finds" | "trims">,
    bases: readonly string[] = [call.cwd]
  ): string[] => [
    ...opened(path, { bases, home: policy.home, trims }),
    ...(finds ? looked(policy, call.harness, path, call.cwd) : []),
  ];
  const searched = (field: Field): string[] =>
    typeof input.path === "string" && input.path !== ""
      ? from(input.path, field)
      : [call.cwd];
  return fields.flatMap((field) => {
    const value = input[field.key];
    if (field.media) {
      return strings(value)
        .filter((source) => !WEB_URL.test(source))
        .flatMap((source) => from(source, field))
        .map((resolved) => ({ path: resolved, access: field.access }));
    }
    if (value !== undefined && value !== null && typeof value !== "string") {
      throw new Error(`its ${field.key} is not text`);
    }
    if (!value) {
      if (field.required) {
        throw new Error(`it names no ${field.key}`);
      }
      return field.defaultsToCwd
        ? [{ path: call.cwd, access: field.access }]
        : [];
    }
    if (field.patch) {
      return patchPaths(value).flatMap((path) =>
        from(path, field).map((resolved) => ({
          path: resolved,
          access: field.access,
        }))
      );
    }
    if (field.glob) {
      return from(globRoot(value), field, searched(field)).map((resolved) => ({
        path: resolved,
        access: field.access,
      }));
    }
    return from(value, field).map((resolved) => ({
      path: resolved,
      access: field.access,
    }));
  });
};

/**
 * Whether a harness may make `call`: the first path it names that the policy
 * refuses, said for the model with what was refused and why; allowed when
 * every path is. A call the judge cannot read is refused. `trees` is what
 * the caller's earlier calls keep, as {@link judgeInstructions}' is.
 */
export const judgeCall = (
  policy: Policy,
  call: Call,
  trees?: SeenTrees
): Verdict => {
  let session: Policy;
  let named: Target[];
  try {
    session = sessionPolicy(policy, call);
    named = targets(policy, call);
  } catch (error) {
    return refused(
      `cawco: ${call.tool} was refused: the workspace's file policy could not judge it (${error instanceof Error ? error.message : String(error)}).`
    );
  }
  for (const target of named) {
    const verdict = judge(session, target.path, target.access);
    if (!(verdict.ok || (target.shown && handedToHub(session, target.path)))) {
      return refused(
        `cawco: ${call.tool} was refused: ${target.access === "read" ? "reading" : "writing"} ${verdict.reason}`
      );
    }
  }
  // A nested harness reads the instruction files of each folder down to a
  // file it reads, edits or writes, and finds the skills there, as the call
  // runs: a link made since the turn began is judged before the call reads
  // through it. A call that loads a skill names none of its files, wherever
  // it was found, so every one is judged, as before a turn.
  return judgeInstructions(
    session,
    {
      harness: call.harness,
      cwd: call.cwd,
      ...(INSTRUCTIONS[call.harness].loader === call.tool
        ? {}
        : { reading: named.map((target) => target.path) }),
      refusing: call.tool,
    },
    trees
  );
};

/**
 * Where a harness reads its instruction files from a folder: on the host,
 * outside any boundary, and through any link they are (an include-time
 * realpath is the harness's own business; the file's own read follows the
 * link). Each instruction file the harness would read from inside the
 * workspace's clone is judged as a read of the session's own
 * ({@link judgeInstructions}), so a link a command makes, or one the
 * repository arrives with, never takes a file the workspace does not read
 * into the model's context. Host probe 2026-11-26 (Claude Code 2.1.326,
 * OpenCode 2.3.0, pi 1.5.2, Codex 0.169.0; the project's
 * `assets/tsk-528/`): each read an instruction file that is a link to a
 * file outside the clone, and none expanded an include out of it: Claude
 * Code refuses an `@path` import whose real path is outside the project
 * until the person approves external imports there, which no workspace's
 * clone has; the others take none.
 */
interface InstructionFiles {
  /**
   * Its instruction files at the clone's root, and every file of the
   * workspace's they include, are held read-only in a workspace one of its
   * sessions ran in ({@link heldInstructions}): it builds a prompt from them
   * on turns it starts itself (agy: when a background command ends, at a
   * one-time wake-up), which no check of CawCo's comes before, so what they
   * name is fixed from the launch's check on.
   */
  readonly held: boolean;
  /**
   * The include it expands while it reads one, the included path in group
   * 1: agy's `@[label](path)` (the project's `assets/cc1d4173/REPORT.md`),
   * each included file judged as the instruction file is, and read for its
   * own includes.
   */
  readonly includes?: RegExp;
  /** The tool its model loads a skill with, by its name. */
  readonly loader?: string;
  /** What else of a folder it puts in front of the model by itself. */
  readonly loads: readonly Loaded[];
  /** Each name it reads from a folder, as a path from that folder. */
  readonly names: readonly string[];
  /**
   * It also reads them from each folder below the clone's root that a file
   * it reads lies under, mid-turn: Claude Code's nested `CLAUDE.md`, loaded
   * when a tool reads, edits or writes a file there; OpenCode's read tool,
   * which hands back each `AGENTS.md` or `CLAUDE.md` from the clone's root
   * down to the file it read.
   */
  readonly nested: boolean;
}

/** Which files of a folder a harness loads. */
interface Files {
  /** How many folders down it looks: 0, the folder's own files; absent, all the way. */
  readonly depth?: number;
  /** Whether it loads the file at this path from the folder. */
  readonly loads: (path: string) => boolean;
  /** Whether it stays out of a folder that is a link: a glob that is `**` and a file's name alone does (OpenCode's glob 13, run). */
  readonly ownFolders?: boolean;
  /** Whether it looks in a `node_modules` too, as OpenCode does for its commands and what a glob matches, and no other harness for anything. */
  readonly packages?: boolean;
  /** Each folder in it with a `SKILL.md` is one skill: that file alone is loaded, and nothing below it is looked at. */
  readonly skills?: boolean;
}

/**
 * A file or folder a harness loads by itself and puts, whole or in part, in
 * front of the model: listed as it starts (a skill's name and description),
 * or loaded once it is used (its body). Like an instruction file it is read
 * on the host, through any link, and no tool call names it.
 */
interface Loaded {
  /**
   * By path from the folder it is looked for in. Every one lies in what the
   * harnesses' descriptors protect in a clone (clone-denies.ts
   * `HARNESS_CONFIG`), which `scripts/judge-copies-check.ts` holds it to:
   * this file runs alone and can't import them.
   */
  readonly at: string;
  /** Which of a folder's files it loads; none for a file. */
  readonly files?: Files;
  /**
   * From which folders: the session's alone (`folder`), each from there up
   * to the clone's root (`up`), or each below them too that a file it reads
   * lies under (`tree`, as {@link InstructionFiles.nested}).
   */
  readonly from: "folder" | "tree" | "up";
  /** What else it loads that a config file names, link or not. */
  readonly names?: (config: Config) => Iterable<InstructionFile>;
}

/** A config file as {@link Loaded.names} reads it. */
interface Config {
  /** The session's folder. */
  readonly cwd: string;
  /** The config file's own folder. */
  readonly dir: string;
  /** The folders from the clone's root down to the session's. */
  readonly folders: readonly string[];
  readonly home: string;
  /** `path`, named by the config, as a file or folder of its harness's. */
  readonly named: (path: string, files?: Files) => InstructionFile;
  /** The text of the file at `path` as the workspace holds it; empty for one that can't be read. */
  readonly read: (path: string) => string;
  readonly text: string;
}

/** A Markdown file by its name, as each harness tells one: in small letters. */
const MARKDOWN = /\.md$/u;
const markdown: Files = { loads: (path) => MARKDOWN.test(path) };
const markdownHere: Files = { ...markdown, depth: 0 };
/** pi's and OpenCode's skills: a folder's `SKILL.md`, at any depth, and Markdown files beside such folders. */
const skillsBelow: Files = { ...markdown, skills: true };

/** A {@link Loaded} of the same `files` for each folder of `paths`. */
const loadsIn = (
  from: Loaded["from"],
  files: Files,
  ...paths: readonly string[]
): Loaded[] => paths.map((at) => ({ at, files, from }));

/** A web address, which a config may name in place of a file. */
const namesWeb = (source: string): boolean =>
  WEB_URL.test(source) && URL.canParse(source);

/** An `{env:NAME}` in OpenCode's config: that variable of its server's, which has the agent's environment. */
const OPENCODE_ENV = /\{env:([^}]+)\}/gu;
/** A `{file:path}` in OpenCode's config, whose text takes its place. */
const OPENCODE_FILE = /\{file:([^}]+)\}/gu;

/**
 * What an `opencode.json` names, as OpenCode 2.6.7 reads it
 * (packages/core/src/config/variable.ts, config/plugin/instruction.ts and
 * skill.ts, config/normalize.ts): each `{file:path}` from the config's
 * folder, but one on a line commented out with `//`; each of its
 * `instructions`, a path or a glob looked for from the session's folder up;
 * and each folder of its `skills`, from the session's folder. OpenCode drops
 * a config that does not parse whole, so such a one names nothing. Bun's
 * reader takes every text OpenCode's does (compared on 2026-12-27, 31 broken
 * and odd ones), and a few more.
 */
const opencodeNames = function* ({
  cwd,
  dir,
  folders,
  home,
  named,
  read: textAt,
  text,
}: Config): Generator<InstructionFile> {
  const quoted = (value: string): string => JSON.stringify(value).slice(1, -1);
  const source = text.replaceAll(OPENCODE_ENV, (_, name: string) =>
    quoted(process.env[name] ?? "")
  );
  const files: InstructionFile[] = [];
  let config = "";
  let taken = 0;
  for (const { 0: token, 1: path, index } of source.matchAll(OPENCODE_FILE)) {
    const line = source.slice(source.lastIndexOf("\n", index - 1) + 1, index);
    if (line.trimStart().startsWith("//")) {
      continue;
    }
    const file = resolve(dir, expandHome(path, home));
    files.push(named(file));
    config += `${source.slice(taken, index)}${quoted(textAt(file).trim())}`;
    taken = index + token.length;
  }
  let parsed: unknown;
  try {
    parsed = Bun.JSONC.parse(`${config}${source.slice(taken)}`);
  } catch {
    return;
  }
  yield* files;
  const { instructions, skills } = isRecord(parsed) ? parsed : {};
  for (const path of strings(instructions).filter((one) => !namesWeb(one))) {
    const expanded = expandHome(path, home);
    for (const base of isAbsolute(expanded) ? ["/"] : folders) {
      yield* globbed(base, expanded, named);
    }
  }
  for (const path of strings(isRecord(skills) ? skills.paths : skills).filter(
    (one) => !namesWeb(one)
  )) {
    yield named(resolve(cwd, expandHome(path, home)), skillsBelow);
  }
};

/** A glob's part from its first wildcard, an alternative in parentheses among them. */
const WILD = /[*?[{(]/u;
/** One `{a,b}` with none inside it. */
const ALTERNATIVES = /\{([^{}]*,[^{}]*)\}/u;
/** What a glob may say that Bun's matcher reads otherwise than OpenCode's (minimatch): `+(a|b)`, `[[:alpha:]]`, `{1..3}`. */
const OTHER_DIALECT = /\(|\[:|\.\./u;

/** `pattern`, each of its `{a,b}` written out. */
const alternatives = (pattern: string): string[] => {
  const found = ALTERNATIVES.exec(pattern);
  return found
    ? found[1]
        .split(",")
        .flatMap((one) =>
          alternatives(
            `${pattern.slice(0, found.index)}${one}${pattern.slice(found.index + found[0].length)}`
          )
        )
    : [pattern];
};

/** What `pattern` names from folder `base`: a path, or each file a glob matches, in the folder before its first wildcard. A glob in another dialect than Bun's is taken to match every file there. */
const globbed = function* (
  base: string,
  pattern: string,
  named: Config["named"]
): Generator<InstructionFile> {
  for (const one of alternatives(pattern)) {
    const parts = resolve(base, one).split("/");
    const wild = parts.findIndex((part) => WILD.test(part));
    if (wild < 0) {
      yield named(parts.join("/"));
      continue;
    }
    const below = parts.slice(wild);
    const glob = new Bun.Glob(below.join("/"));
    const any = OTHER_DIALECT.test(one);
    const [first, last, ...more] = one.split("/");
    yield named(parts.slice(0, wild).join("/") || "/", {
      loads: (path) => any || glob.match(path),
      packages: true,
      ownFolders:
        !any && first === "**" && last !== undefined && more.length === 0,
      ...(any || below.includes("**") ? {} : { depth: below.length - 1 }),
    });
  }
};

/** How pi's settings begin a package's source that is no local path (1.11.0's utils/paths.js `isLocalPath`). */
const REMOTE_SOURCE = /^\s*(?:npm|git|github|https?|ssh|builtin):/u;
/** What a file may begin with that is no part of its JSON, and pi takes off. */
const BYTE_ORDER_MARK = /^\uFEFF/u;
/** An entry of pi's settings that turns others on or off, and names no path (its package-manager.js `isPattern`). */
const PI_PATTERN = /^[!+-]|[*?]/u;

/**
 * What a `.pi/settings.json` names, as pi 1.11.0 reads it (its
 * settings-manager.js, package-manager.js `resolve`): each path of its
 * `skills` and `prompts`, a file or a folder of them, and the same two
 * folders of each local package, all from `.pi`. pi reads plain JSON, and
 * takes a file that does not parse as one that sets nothing.
 */
const piNames = function* ({
  dir,
  home,
  named,
  text,
}: Config): Generator<InstructionFile> {
  let settings: unknown;
  try {
    settings = JSON.parse(text.replace(BYTE_ORDER_MARK, ""));
  } catch {
    return;
  }
  if (!isRecord(settings)) {
    return;
  }
  const { packages, prompts, skills } = settings;
  const places = (path: string): string[] =>
    opened(path, { bases: [dir], home, trims: true });
  const listed = (value: unknown): string[] =>
    strings(value).filter((path) => !PI_PATTERN.test(path));
  for (const path of listed(
    isRecord(skills) ? skills.customDirectories : skills
  ).flatMap(places)) {
    yield named(path, skillsBelow);
  }
  for (const path of listed(prompts).flatMap(places)) {
    yield named(path, markdown);
  }
  const sources = (Array.isArray(packages) ? packages : []).flatMap(
    (one: unknown) => strings(isRecord(one) ? one.source : one)
  );
  for (const path of sources
    .filter((source) => !REMOTE_SOURCE.test(source))
    .flatMap(places)) {
    yield named(join(path, "skills"), skillsBelow);
    yield named(join(path, "prompts"), markdown);
  }
};

/**
 * Each harness's instruction files, and what else it loads by itself. The
 * second was probed on 2026-12-27 (the project's `assets/c78a0f74/probe`):
 * each kind as a plain file, and by a link at the file and at each folder
 * above it, one turn of the real CLI against a stand-in model. Every kind
 * below reached the model through a link out of the clone.
 *
 * Claude Code 2.1.358 (run, and code.claude.com/docs/en/memory, /skills,
 * /sub-agents, /output-styles): `CLAUDE.md`, `CLAUDE.local.md` and
 * `.claude/CLAUDE.md`, and by default `AGENTS.md` and `.claude/AGENTS.md`
 * where a folder has none of those. A link out at one is followed unless its
 * own read limits (agent claude-reads.ts) stop it. It loads
 * `.claude/skills/<name>/SKILL.md`, from a folder below once a file there is
 * read, edited or written; `.claude/commands` and `.claude/agents` with
 * their subfolders, the agents while its own subagents are on;
 * `.claude/output-styles`, the one its settings pick; and
 * `.claude/workflows/*.js`. A name in capitals (`X.MD`) or in `node_modules`
 * it does not load. Its `.claude/rules` keeps a linked rule from outside the
 * project out on its own (every form probed, with and without its read
 * limits), as it does an import.
 *
 * OpenCode 2.6.7: `AGENTS.md`, and `CLAUDE.md` in a folder that has no
 * `AGENTS.md` (packages/core/src/instruction-discovery.ts `filenames`),
 * reread when one changes, mid-turn (the probe's `oc-midturn-watch`). Both
 * are judged wherever they stand: a command may remove the `AGENTS.md` that
 * kept a linked `CLAUDE.md` unread. It loads (2.6.7, run, and its
 * packages/core/src/config) from the session's folder up: the skills of
 * `.opencode`, `.claude` and `.agents`; `.opencode`'s agents, modes and
 * commands; and its config, with the files that names ({@link
 * opencodeNames}).
 *
 * pi 1.11.0: the first of its candidates in each folder (resource-loader.js
 * `loadContextFileFromDir`). It loads (1.11.0, run, and its
 * package-manager.js) the skills of `.agents` from the session's folder up,
 * and from that folder's `.pi` its skills, prompts, `SYSTEM.md`,
 * `APPEND_SYSTEM.md` and what its settings name ({@link piNames}).
 *
 * Codex 0.180.0: `AGENTS.override.md`, then `AGENTS.md`, from the
 * repository's root down to its folder. Its skills (`.agents/skills`,
 * `.codex/skills`; 0.180.0, run) it reads through the session's execution
 * environment, inside the boundary, which refuses a link out.
 *
 * agy 1.5.18: `AGENTS.md` and `GEMINI.md`, each with its includes, from the
 * session's folder up to the repository's root alone (the project's
 * `assets/cc1d4173/REPORT.md` and its include-controls probe), read as each
 * prompt is built, its own turns' included. Its skills, rules, agents and
 * plugins, in `.agents` and the names it takes for it, and the paths their
 * JSON files name, it takes from inside its folder alone (1.6.4, run: none
 * came through a link out).
 */
const INSTRUCTIONS: Record<HarnessKind, InstructionFiles> = {
  claude: {
    names: [
      "CLAUDE.md",
      "CLAUDE.local.md",
      ".claude/CLAUDE.md",
      "AGENTS.md",
      ".claude/AGENTS.md",
    ],
    nested: true,
    held: false,
    loader: "Skill",
    loads: [
      ...loadsIn(
        "tree",
        { loads: () => false, skills: true, depth: 1 },
        ".claude/skills"
      ),
      ...loadsIn(
        "up",
        markdown,
        ".claude/commands",
        ".claude/agents",
        ".claude/output-styles"
      ),
      ...loadsIn(
        "up",
        { loads: (path) => path.endsWith(".js"), depth: 0 },
        ".claude/workflows"
      ),
    ],
  },
  opencode: {
    names: ["AGENTS.md", "CLAUDE.md"],
    nested: true,
    held: false,
    loads: [
      ...loadsIn(
        "up",
        skillsBelow,
        ".opencode/skills",
        ".opencode/skill",
        ".claude/skills",
        ".agents/skills"
      ),
      ...loadsIn("up", markdown, ".opencode/agents", ".opencode/agent"),
      ...loadsIn(
        "up",
        { ...markdown, packages: true },
        ".opencode/commands",
        ".opencode/command"
      ),
      ...loadsIn("up", markdownHere, ".opencode/modes", ".opencode/mode"),
      ...[
        "opencode.json",
        "opencode.jsonc",
        ".opencode/opencode.json",
        ".opencode/opencode.jsonc",
      ].map((at): Loaded => ({ at, from: "up", names: opencodeNames })),
    ],
  },
  pi: {
    names: [
      "AGENTS.override.md",
      "AGENTS.md",
      "AGENTS.MD",
      "CLAUDE.md",
      "CLAUDE.MD",
    ],
    nested: false,
    held: false,
    loads: [
      ...loadsIn("up", skillsBelow, ".agents/skills"),
      ...loadsIn("folder", skillsBelow, ".pi/skills"),
      ...loadsIn("folder", markdown, ".pi/prompts"),
      { at: ".pi/SYSTEM.md", from: "folder" },
      { at: ".pi/APPEND_SYSTEM.md", from: "folder" },
      { at: ".pi/settings.json", from: "folder", names: piNames },
    ],
  },
  codex: {
    names: ["AGENTS.override.md", "AGENTS.md"],
    nested: false,
    held: false,
    loads: [],
  },
  agy: {
    names: ["AGENTS.md", "GEMINI.md"],
    nested: false,
    includes: /@\[[^\]\n]*\]\(([^)\n]+)\)/gu,
    held: true,
    loads: [],
  },
};

/** Each harness's instruction files in {@link INSTRUCTIONS}: `scripts/judge-copies-check.ts` holds each list to its descriptor's `instructions.files`. */
export const INSTRUCTION_NAMES: Readonly<
  Record<HarnessKind, readonly string[]>
> = {
  claude: INSTRUCTIONS.claude.names,
  opencode: INSTRUCTIONS.opencode.names,
  pi: INSTRUCTIONS.pi.names,
  codex: INSTRUCTIONS.codex.names,
  agy: INSTRUCTIONS.agy.names,
};

/** What {@link INSTRUCTIONS} loads besides instruction files, by its paths: `scripts/judge-copies-check.ts` holds each to what a clone protects. */
export const LOADED_PATHS: readonly string[] = [
  ...new Set(
    Object.values(INSTRUCTIONS).flatMap(({ loads }) =>
      loads.map(({ at }) => at)
    )
  ),
];

/** Whether `harness`'s instruction files are held read-only where its sessions run ({@link InstructionFiles.held}). */
export const instructionsHeld = (harness: HarnessKind): boolean =>
  INSTRUCTIONS[harness].held;

/** The instruction files held so for any harness, by name at a clone's root. */
export const HELD_INSTRUCTIONS: readonly string[] = Object.values(INSTRUCTIONS)
  .filter(({ held }) => held)
  .flatMap(({ names }) => names);

/** `path` without `.` or `..` parts, as written: the folders a harness names on its way to it. */
const lexical = (path: string): string => {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part && part !== ".") {
      parts.push(part);
    }
  }
  return `/${parts.join("/")}`;
};

/** The folders from the clone's root down to `dir`, as written; none when `dir` lies outside the clone. */
const foldersDownTo = (clone: string, dir: string): string[] => {
  const at = lexical(dir);
  if (!within(at, clone)) {
    return [];
  }
  const below = at.slice(clone.length).split("/").filter(Boolean);
  return [
    clone,
    ...below.map((_, index) => join(clone, ...below.slice(0, index + 1))),
  ];
};

/** The folders a harness may read instructions from on its way to `path`: down to it as written, and down to where it really is. */
const foldersRead = (policy: Policy, path: string): string[] => {
  const named = foldersDownTo(policy.clone, path);
  try {
    return [...named, ...foldersDownTo(policy.clone, realIn(policy, path))];
  } catch {
    // Resolves nowhere: the call that names it is refused for that.
    return named;
  }
};

/** The first folder or file on the way to instruction file `name`, as a file system that folds case may hold it. */
const topOf = (name: string): string => name.split("/", 1)[0].toLowerCase();

/** What stands first on the way to each nested harness's instruction files ({@link topOf}). */
const NESTED_TOPS: readonly string[] = [
  ...new Set(
    Object.values(INSTRUCTIONS)
      .flatMap(({ loads, names, nested }) => [
        ...(nested ? names : []),
        ...loads.filter(({ from }) => from === "tree").map(({ at }) => at),
      ])
      .map(topOf)
  ),
];

/** A name with a character past printable ASCII: which plain name a file system also finds it by is its own table's word (APFS folds case and accents). */
const FOLDED = /[^ -~]/u;

/**
 * How old a folder's last change must be for the next look to keep what this one read of it.
 * A change made just after a read may carry the same time as the one before
 * it, and is told from it once the clock that dates both has moved on.
 */
// @limit external: 1 s, the coarsest time one of DATES_CHANGES keeps (ext3's, and ext4's with 128-byte inodes), and a second beside it
const SETTLED_MS = 2000;

/** How many folders {@link SeenTrees} keeps, over all its trees. */
// @limit measured: 388 bytes of heap a folder (this repository's clone, installed: 4,264 folders, 2026-12-26), so some 100 MB at most
const FOLDERS_KEPT = 250_000;

/**
 * Linux's file systems that date a folder's changes themselves, as statfs(2)
 * numbers them (`linux/magic.h`; ZFS's as coreutils' stat.c has it): ext2 to
 * ext4, btrfs, XFS, F2FS, tmpfs, bcachefs, ZFS, and overlayfs, which shows
 * the date of the one below it.
 */
const DATES_CHANGES: ReadonlySet<number> = new Set([
  0xef_53, 0x91_23_68_3e, 0x58_46_53_42, 0xf2_f5_20_10, 0x01_02_19_94,
  0xca_45_1a_4e, 0x2f_c1_2f_c1, 0x79_4c_76_30,
]);

/** The kind of file system `dir` is on, as statfs(2) numbers it. */
const kindAt = (dir: string): number => statfsSync(dir).type;

/**
 * Whether the file system `dir` is on dates a folder's changes itself: one
 * of {@link DATES_CHANGES}, or on macOS, which numbers a kind as it loads it
 * (xnu's `vfs_fsadd`), the kind of the system's own disk, APFS. Any other is
 * taken not to: one kept by a program (FUSE) or a server says what that says.
 */
const datesChanges = (dir: string): boolean => {
  try {
    return process.platform === "darwin"
      ? kindAt(dir) === kindAt("/")
      : DATES_CHANGES.has(kindAt(dir));
  } catch {
    return false;
  }
};

/**
 * One folder of a tree, as it was last read. What is in a folder changes only
 * with the folder's change time, which no call sets (`utimensat(2)` sets the
 * other two, and moves this one), so a folder at the same path with the same
 * device, inode and change time holds what it held, where the file system
 * dates it ({@link datesChanges}).
 */
interface SeenFolder {
  /** The folders in it by name, links not followed. */
  readonly folders: Map<string, SeenFolder>;
  /** It as it was when it was read, and whether that tells it from any later change ({@link datesChanges}, {@link SETTLED_MS}); none for one to read again. */
  read?: Pick<Stats, "ctimeMs" | "dev" | "ino"> & { readonly settled: boolean };
  /** Which of {@link NESTED_TOPS} may stand in it: every one that does, and at times one that does not. */
  tops: readonly string[];
}

/** A folder of a workspace, and which of {@link NESTED_TOPS} may stand in it. */
interface LookedAt {
  readonly dir: string;
  readonly tops: readonly string[];
}

const NO_TOPS: readonly string[] = [];

const unreadFolder = (): SeenFolder => ({ folders: new Map(), tops: NO_TOPS });

/** Reads what is in `folder`, at `dir`, and says whether it could; the folders in it that were there before keep what was read of them. */
const readFolder = (folder: SeenFolder, dir: string): boolean => {
  const before = new Map(folder.folders);
  folder.folders.clear();
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    // A folder that can't be listed may still open a file by its name.
    folder.tops = NESTED_TOPS;
    return false;
  }
  const names = new Set(entries.map(({ name }) => name.toLowerCase()));
  folder.tops = entries.some(({ name }) => FOLDED.test(name))
    ? NESTED_TOPS
    : NESTED_TOPS.filter((top) => names.has(top));
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== ".git") {
      folder.folders.set(entry.name, before.get(entry.name) ?? unreadFolder());
    }
  }
  return true;
};

/** The folder that stands at `dir`, a link followed for a tree's root alone; none when it is gone, is no folder, or is closed to this process. */
const folderAt = (dir: string, root: boolean): Stats | undefined => {
  try {
    const stat = root ? statSync(dir) : lstatSync(dir);
    return stat.isDirectory() ? stat : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Brings what is known of `tree`, the folder at `root`, up to what is there
 * now: every folder is looked at, and read again where it may have changed.
 * Answers each of them, and whether any was read, or gone. The `last` pass of
 * a look reads only what changed since the one before it, and every name is
 * looked for in a folder whose change time can't tell.
 */
const passOver = (
  tree: SeenFolder,
  root: string,
  last: boolean
): { folders: LookedAt[]; moved: boolean } => {
  const folders: LookedAt[] = [];
  let moved = false;
  /** Each file system met on the way down, by its device: whether it dates changes. */
  const dates = new Map<number, boolean>();
  const reached = [{ dir: root, folder: tree }];
  // A for-of over an array reaches what is pushed onto it as it runs.
  for (const { dir, folder } of reached) {
    const now = Date.now();
    const stat = folderAt(dir, dir === root);
    if (!stat) {
      folder.folders.clear();
      folder.read = undefined;
      moved = true;
      continue;
    }
    const { ctimeMs, dev, ino } = stat;
    const dated = dates.get(dev) ?? datesChanges(dir);
    dates.set(dev, dated);
    const was = folder.read;
    const same = was?.ctimeMs === ctimeMs && was.ino === ino && was.dev === dev;
    if (!(same && ((dated && was.settled) || last))) {
      const settled = dated && ctimeMs < now - SETTLED_MS;
      folder.read = readFolder(folder, dir)
        ? { ctimeMs, dev, ino, settled }
        : undefined;
      moved = true;
    }
    folders.push({
      dir,
      tops: folder.read?.settled ? folder.tops : NESTED_TOPS,
    });
    for (const [name, below] of folder.folders) {
      reached.push({ dir: join(dir, name), folder: below });
    }
  }
  return { folders, moved };
};

/**
 * The trees looked at for instruction files, each kept so its next look reads
 * again only the folders that changed since: a look at one that did not
 * change is one `lstat` a folder. Whoever judges the same workspace again and
 * again holds one of these (agent instruction-looks-worker.ts).
 */
export class SeenTrees {
  /** Each tree by its root's path, the one looked at last at the end, with how many folders it has. */
  readonly #trees = new Map<string, { size: number; tree: SeenFolder }>();

  /**
   * Every folder in `root` as it is now, links to folders not followed (each
   * is judged where a harness reads through it, {@link foldersDownTo}),
   * `.git` left out. A look that read anything may have taken long, so all
   * of it is looked at once more: what was put in meanwhile is seen.
   */
  look(root: string): readonly LookedAt[] {
    const tree = this.#trees.get(root)?.tree ?? unreadFolder();
    const first = passOver(tree, root, false);
    const { folders } = first.moved ? passOver(tree, root, true) : first;
    this.#trees.delete(root);
    this.#trees.set(root, { size: folders.length, tree });
    this.#letGo();
    return folders;
  }

  /** Lets go of each tree that is gone, as a closed workspace's is, and of those looked at longest ago past {@link FOLDERS_KEPT}. */
  #letGo(): void {
    let kept = 0;
    for (const [root, { size }] of [...this.#trees].reverse()) {
      kept += size;
      if (kept > FOLDERS_KEPT || !present(root)) {
        this.#trees.delete(root);
      }
    }
  }
}

/**
 * Every folder of the workspace its delegate may have put a link in: a
 * folder's, those its layers and its scratch dir hold, so a person's home is
 * never walked; a repository's clone or a copy's, all of them, since either
 * is a tree of the workspace's own.
 */
const foldersWritten = (
  policy: Policy,
  trees: SeenTrees
): readonly LookedAt[] => {
  const { allowWrite, clone, folder } = policy;
  if (folder?.form !== "overlay") {
    return trees.look(clone);
  }
  return [
    ...folder.mounts.flatMap(({ at, upper }) =>
      within(at, clone)
        ? trees.look(upper).map(({ dir, tops }) => {
            const shown = join(at, dir.slice(upper.length));
            // The person's own folder there shows its files beside these.
            return { dir: shown, tops: present(shown) ? NESTED_TOPS : tops };
          })
        : []
    ),
    ...allowWrite.flatMap((root) =>
      root !== clone && within(root, clone) ? trees.look(root) : []
    ),
  ];
};

/** Whether anything is at `path`, a link that leads nowhere included. */
const present = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

/** `path`'s real path, or how it fails to resolve. */
const realOrWhy = (policy: Policy, path: string): string => {
  try {
    return realIn(policy, path);
  } catch (error) {
    return `nowhere it can be resolved (${error instanceof Error ? error.message : String(error)})`;
  }
};

/** A file a harness loads by itself, or a folder it loads files from. */
interface InstructionFile {
  readonly file: string;
  /** The file that led to it: itself, or the one that names it. */
  readonly from: string;
  /** The files it leads to in turn, each looked for as it is asked for: those it names, or those a folder holds. */
  readonly leadsTo?: () => Iterable<InstructionFile>;
  /** Its real path, where the folder it was found in tells it: it is there, and no link. */
  readonly real?: string;
  /** Whether the person's own files name it: one in their folder, or what one of theirs that the delegate never wrote includes. */
  readonly theirs: boolean;
}

/**
 * Whether the person whose folder this is leads `file` where it goes: they
 * name it, and no link on the way to it is one the delegate wrote. Never in
 * a repository's clone, whose files are no one's word for it.
 */
const personLeads = (
  policy: Policy,
  { file, theirs }: Pick<InstructionFile, "file" | "theirs">
): boolean => {
  if (!(policy.folder && theirs)) {
    return false;
  }
  try {
    return !resolveHeld(policy, file).written;
  } catch {
    return false;
  }
};

/** The text of `path`, read as the workspace holds it, and whether its delegate wrote it; none when it can't be read. */
const heldText = (
  policy: Policy,
  path: string
): { text: string; written: boolean } | undefined => {
  try {
    const { at, written } = heldAt(policy, realIn(policy, path));
    return { text: readFileSync(at, "utf8"), written };
  } catch {
    // Not there, or closed to this process, as it is to the harness.
  }
};

/** Whether what `one` names, in its `text` as the workspace holds it, is named by the person whose folder this is. */
const namedByPerson = (
  policy: Policy,
  one: Pick<InstructionFile, "file" | "theirs">,
  written: boolean
): boolean => personLeads(policy, one) && !written;

/** An instruction file `file` of `harness`, with the files it includes, each read for its own includes. */
const instructionFile = (
  policy: Policy,
  { includes }: Pick<InstructionFiles, "includes">,
  one: Pick<InstructionFile, "file" | "from" | "theirs">
): InstructionFile =>
  includes
    ? {
        ...one,
        leadsTo: () => {
          const held = heldText(policy, one.file);
          if (!held) {
            return [];
          }
          const theirs = namedByPerson(policy, one, held.written);
          return [...held.text.matchAll(includes)].flatMap((match) =>
            against(match[1].trim(), [dirname(one.file)], policy.home).map(
              (file) =>
                instructionFile(
                  policy,
                  { includes },
                  { file, from: one.from, theirs }
                )
            )
          );
        },
      }
    : one;

/** What is in folder `dir` as the workspace sees it, by name: the person's own beside what a view's delegate wrote over them. */
const entriesIn = (policy: Policy, dir: string): Dirent[] => {
  const found = new Map<string, Dirent>();
  try {
    const real = realIn(policy, dir);
    for (const at of new Set([real, heldAt(policy, real).at])) {
      try {
        for (const entry of readdirSync(at, { withFileTypes: true })) {
          found.set(entry.name, entry);
        }
      } catch {
        // No folder there: one of the two alone holds it, or a file stands there.
      }
    }
  } catch {
    // Leads nowhere.
  }
  return [...found.values()];
};

/** Whether `path`, a link, leads to a folder. */
const leadsToFolder = (policy: Policy, path: string): boolean => {
  try {
    return statSync(heldAt(policy, realIn(policy, path)).at).isDirectory();
  } catch {
    return false;
  }
};

/** A skill's own file, in the folder that is the skill. */
const SKILL = "SKILL.md";

/** The skill that `folder`, a real path, is, and whether its file is a link; none for a folder with no {@link SKILL}. */
const skillIn = (
  policy: Policy,
  folder: string
): { linked: boolean } | undefined => {
  const file = join(folder, SKILL);
  try {
    return { linked: linkAt(heldAt(policy, file).at, file) !== undefined };
  } catch {
    // No skill of its own: a folder of them, or of something else.
  }
};

/**
 * What a harness loads from the folder `one`, each entry as it is come to:
 * a file it loads, and each folder it looks in, a link to one among them,
 * which is judged before it is looked in. `at` is the folder's path from the
 * one the harness names, and `seen` holds the folders looked in, so links in
 * a circle end.
 */
const loadedFrom = function* (
  policy: Policy,
  files: Files,
  one: Pick<InstructionFile, "file" | "from" | "real" | "theirs">,
  at: readonly string[] = [],
  seen = new Set<string>()
): Generator<InstructionFile> {
  const folder = one.real ?? realOrWhy(policy, one.file);
  if (seen.has(folder)) {
    return;
  }
  seen.add(folder);
  /** The entry `name`, whose real path is told by the folder's own unless it is a link. */
  const inIt = (name: string, linked: boolean) => {
    const file = join(one.file, name);
    return {
      file,
      from: one.from === one.file ? file : one.from,
      theirs: one.theirs,
      ...(linked ? {} : { real: join(folder, name) }),
    };
  };
  const skill = files.skills ? skillIn(policy, folder) : undefined;
  if (skill) {
    yield inIt(SKILL, skill.linked);
    return;
  }
  for (const entry of entriesIn(policy, one.file)) {
    const linked = entry.isSymbolicLink();
    const next = inIt(entry.name, linked);
    const path = [...at, entry.name];
    if (entry.isDirectory() || (linked && leadsToFolder(policy, next.file))) {
      const looksIn =
        (files.packages || entry.name !== "node_modules") &&
        !(files.ownFolders && linked);
      if (looksIn && at.length < (files.depth ?? Number.POSITIVE_INFINITY)) {
        yield {
          ...next,
          leadsTo: () => loadedFrom(policy, files, next, path, seen),
        };
      }
    } else if (files.loads(path.join("/"))) {
      yield next;
    }
  }
};

/** What `loaded` names in folder `dir`, with all it leads to. */
const loadedIn = (
  policy: Policy,
  { at, files, names }: Loaded,
  dir: string,
  session: Pick<Config, "cwd" | "folders">
): InstructionFile => {
  const file = join(dir, at);
  const one = { file, from: file, theirs: true };
  if (files) {
    return { ...one, leadsTo: () => loadedFrom(policy, files, one) };
  }
  if (!names) {
    return one;
  }
  return {
    ...one,
    leadsTo: () => {
      const held = heldText(policy, file);
      if (!held) {
        return [];
      }
      const theirs = namedByPerson(policy, one, held.written);
      return names({
        ...session,
        dir: dirname(file),
        home: policy.home,
        text: held.text,
        read: (path) => heldText(policy, path)?.text ?? "",
        named: (path, below) => {
          const other = { file: path, from: file, theirs };
          return below
            ? { ...other, leadsTo: () => loadedFrom(policy, below, other) }
            : other;
        },
      });
    },
  };
};

/**
 * Whether a harness may load `file`, whose real path is `real` where that is
 * known, into a session's context by itself: one `policy` lets the session
 * read, in the workspace's clone or in a place the policy names to be read
 * (`allowRead`). A tool may read what no entry of the policy is over, as the
 * session's own commands do; what is loaded unasked is the workspace's own.
 */
const judgeLoaded = (policy: Policy, file: string, real?: string): Verdict => {
  const verdict =
    real === undefined
      ? judge(policy, file, "read")
      : judgeReal(policy, file, real, "read");
  if (!verdict.ok) {
    return verdict;
  }
  const at = real ?? realOrWhy(policy, file);
  return deepest([policy.clone, ...policy.allowRead], at) === undefined
    ? refused(`${file} (${at}) lies outside what a session here loads from.`)
    : ALLOWED;
};

/**
 * The first of `files` that the harness may not put in the model's context:
 * one that is not a session's to load ({@link judgeLoaded}), unless the person leads it
 * there themselves ({@link personLeads}). What each it may leads to comes
 * next. None is there when nothing is at its path, as each is reached
 * through its own folder.
 */
const firstUnread = (
  policy: Policy,
  files: Iterable<InstructionFile>,
  seen: Set<string>
): (InstructionFile & { real: string }) | undefined => {
  for (const one of files) {
    const { file, real } = one;
    if (seen.has(file) || !(real ?? presentIn(policy, file))) {
      continue;
    }
    seen.add(file);
    if (!(judgeLoaded(policy, file, real).ok || personLeads(policy, one))) {
      return { ...one, real: real ?? realOrWhy(policy, file) };
    }
    const unread = one.leadsTo && firstUnread(policy, one.leadsTo(), seen);
    if (unread) {
      return unread;
    }
  }
};

/** The link in the workspace's clone by which `file` leads to a place the workspace does not read: the first on the way to it. None for one that is outside as it is named. */
const linkOut = (policy: Policy, file: string): string | undefined =>
  foldersDownTo(policy.clone, file).find((path) => {
    try {
      const { at } = heldAt(
        policy,
        join(realIn(policy, dirname(path)), basename(path))
      );
      return lstatSync(at).isSymbolicLink() && !judgeLoaded(policy, path).ok;
    } catch {
      return false;
    }
  });

/** The longest name a file can have, in bytes (`NAME_MAX`, on Linux and macOS alike). */
const NAME_MAX = 255;

/**
 * Whether `error`, of a look at `path`, says that nothing is there: no entry
 * (`ENOENT`), or a name in `path` longer than one can be, which no call opens
 * by that path, whatever the session puts beside it or links to. A path too
 * long as a whole (`ENAMETOOLONG` too) says nothing of the kind: the place it
 * leads to may have a shorter one.
 */
export const namesNothing = (error: unknown, path: string): boolean => {
  const code = errnoCode(error);
  return (
    code === "ENOENT" ||
    (code === "ENAMETOOLONG" &&
      path.split("/").some((name) => Buffer.byteLength(name) > NAME_MAX))
  );
};

/**
 * Whether anything may stand at `path` as the workspace sees it, a link itself
 * and not where it leads (`lstat`): everything but {@link namesNothing} says
 * so, as a tool stops at any other failure as it does at an entry (pi's
 * `isAbsence`; it stops at a name too long as well, and opens nothing). In a
 * view, an entry of the person's folder counts though the delegate may have
 * removed its folder and made it again, which hides it: the upper marks that
 * by an attribute Node does not read (overlayfs.rst, "Whiteouts and opaque
 * directories").
 */
const mayStand = (policy: Layered, path: string): boolean => {
  try {
    if (policy.folder?.form !== "overlay") {
      lstatSync(path);
      return true;
    }
    const { missing, real } = resolveHeld(policy, dirname(path));
    if (missing !== undefined) {
      return !namesNothing(missing, path);
    }
    const next = join(real, basename(path));
    linkAt(heldAt(policy, next).at, next);
    return true;
  } catch (error) {
    return !namesNothing(error, path);
  }
};

/** Whether anything is at `path` as the workspace sees it, a link that leads nowhere included. */
const presentIn = (policy: Policy, path: string): boolean => {
  if (policy.folder?.form !== "overlay") {
    return present(path);
  }
  try {
    const { at } = heldAt(
      policy,
      join(realIn(policy, dirname(path)), basename(path))
    );
    return !isWhiteout(lstatSync(at));
  } catch {
    return false;
  }
};

/** Whether `file` is in the workspace's clone, by its path as written or by where the folder it is in really is; one whose folder leads nowhere is taken to be. */
const isInClone = (policy: Policy, file: string): boolean => {
  if (within(lexical(file), policy.clone)) {
    return true;
  }
  try {
    return within(realIn(policy, dirname(file)), policy.clone);
  } catch {
    return true;
  }
};

/**
 * Whether a harness may put instruction file `file`, which it found, in the
 * model's context: one outside the workspace's clone (a folder above it) is
 * the host's own, and one inside it must be a file the workspace reads, or
 * one the person whose folder it is leads there ({@link personLeads}). A
 * place's folder is its person's own.
 */
export const instructionRead = (policy: Policy, file: string): boolean =>
  policy.protectConfig !== undefined ||
  !isInClone(policy, file) ||
  judgeLoaded(policy, file).ok ||
  personLeads(policy, { file, theirs: true });

/**
 * What to do about `link`, a link on the way to an instruction file that is
 * held ({@link HeldInstructions.links}). One to a file beside it is turned
 * around, so every name still leads to the one text: the harnesses that hold
 * nothing read theirs through a link.
 */
const unlinked = (link: string): string => {
  const to = resolveReal(link);
  return to !== link && dirname(to) === dirname(link)
    ? `Make ${basename(link)} the file, and ${basename(to)} a link to it.`
    : "Put the file or folder itself there.";
};

/** What {@link judgeInstructions} judges. */
export interface InstructionsAt {
  /** The session's folder: its harness reads instruction files from the clone's root down to it. */
  readonly cwd: string;
  readonly harness: HarnessKind;
  /**
   * The paths a tool call names: a nested harness reads the instruction
   * files of each folder down to each as the call runs
   * ({@link InstructionFiles.nested}). Absent at a launch, a turn and a
   * compaction, when every folder the delegate may have put a link in is
   * judged for a nested harness ({@link foldersWritten}).
   */
  readonly reading?: readonly string[];
  /** What is refused, as the refusal begins: `this turn`, a tool's name. */
  readonly refusing: string;
}

/**
 * Whether the instruction files `at.harness` reads from the workspace's
 * clone, and all else it loads from it by itself ({@link Loaded}), are files
 * the workspace reads: each, and each file it includes or names, at its real
 * path, by {@link judgeLoaded}. The first that is not refuses, in words that name
 * it, where it leads, and the link to mend. In a folder workspace the folder is
 * a person's, whose own instruction files go where they lead them, as in a
 * place: only what the delegate wrote, a link anywhere on the way included,
 * must stay in what the workspace reads ({@link personLeads}). Judged at a session's launch and
 * before each of its turns (agent session.ts), and for a nested harness
 * before each file call ({@link judgeCall}) and, on OpenCode, before each
 * model request (opencode-plugin-module.ts), so no read of the harness's
 * own takes a file the workspace does not read into the model's context.
 * A place's own folder is its person's, whose instruction files are theirs
 * to link anywhere: a place's policy alone has `protectConfig`
 * (workspace-policy.ts), and nothing is judged for it. `trees` is what the
 * caller's looks before this one keep ({@link SeenTrees}); none, and every
 * folder is read.
 */
export const judgeInstructions = (
  policy: Policy,
  at: InstructionsAt,
  trees = new SeenTrees()
): Verdict => {
  if (policy.protectConfig !== undefined) {
    return ALLOWED;
  }
  const harness = INSTRUCTIONS[at.harness];
  /** The folders the harness reads on its way down to the session's, the last of them the session's own. */
  const folders = foldersRead(policy, at.cwd);
  /** Those it reads besides, below them. */
  let below: readonly LookedAt[] = [];
  if (harness.nested) {
    below = at.reading
      ? at.reading
          .flatMap((path) => foldersRead(policy, path))
          .map((dir) => ({ dir, tops: NESTED_TOPS }))
      : foldersWritten(policy, trees);
  }
  /** The folders `path` is looked for in. */
  const placesOf = (path: string, reach: Loaded["from"]): Iterable<string> => {
    if (reach === "folder") {
      return folders.slice(-1);
    }
    const top = topOf(path);
    return new Set([
      ...folders,
      ...(reach === "tree"
        ? below.filter(({ tops }) => tops.includes(top)).map(({ dir }) => dir)
        : []),
    ]);
  };
  const files = function* (): Generator<InstructionFile> {
    for (const name of harness.names) {
      for (const dir of placesOf(name, harness.nested ? "tree" : "up")) {
        const file = join(dir, name);
        yield instructionFile(policy, harness, {
          file,
          from: file,
          theirs: true,
        });
      }
    }
    for (const loaded of harness.loads) {
      for (const dir of placesOf(loaded.at, loaded.from)) {
        yield loadedIn(policy, loaded, dir, {
          cwd: folders.at(-1) ?? at.cwd,
          folders,
        });
      }
    }
  };
  const unread = firstUnread(policy, files(), new Set());
  if (!unread) {
    const [link] = heldInstructions(policy, at.harness).links;
    return link === undefined
      ? ALLOWED
      : refused(
          `cawco: ${at.refusing} was refused: Antigravity takes its instructions only from files themselves, and ${link} is a link. ${unlinked(link)}`
        );
  }
  const { file, from, real } = unread;
  const what =
    file === from
      ? `${at.harness} loads ${file} by itself`
      : `${from} names ${file}, which ${at.harness} loads by itself`;
  const link = linkOut(policy, file);
  const wayOut =
    link === undefined
      ? `Have it name one inside ${policy.clone}.`
      : `Put the file or folder in the place of the link ${link}, or have it lead to one inside ${policy.clone}.`;
  const where = real === file ? "" : `it leads to ${real}, and `;
  const why = judge(policy, file, "read").ok
    ? "no session here loads anything from there"
    : "this workspace does not read that";
  return refused(
    `cawco: ${at.refusing} was refused: ${what}, but ${where}${why}. ${wayOut}`
  );
};

/** What {@link heldInstructions} reads a clone's instruction files by: the workspace's clone, the home `~` names, and every root it writes. */
export type HeldBy = Pick<Policy, "allowWrite" | "clone" | "home">;

/**
 * Every file `files` names at the clone's root, and every file they
 * include, read for its own includes in turn, each as the harness names it
 * (joined and cleaned as written, as agy's Go joins a path). Only a regular
 * file is read for its includes.
 */
const instructionClosure = (by: HeldBy, files: InstructionFiles): string[] => {
  const found = files.names.map((name) => join(by.clone, name));
  // A for-of over an array reaches what is pushed onto it as it runs.
  for (const file of found) {
    if (!files.includes) {
      break;
    }
    let text: string;
    try {
      if (!statSync(file).isFile()) {
        continue;
      }
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const match of text.matchAll(files.includes)) {
      for (const path of against(match[1].trim(), [dirname(file)], by.home)) {
        const named = lexical(path);
        if (!found.includes(named)) {
          found.push(named);
        }
      }
    }
  }
  return found;
};

/** The first part of `path`, from the root down, that is a link in a dir the workspace writes, which a command could swap for another; none when it has none. */
const writableLink = (by: HeldBy, path: string): string | undefined => {
  let at = "";
  for (const part of path.split("/").filter(Boolean)) {
    at = `${at}/${part}`;
    let link: boolean;
    try {
      link = lstatSync(at).isSymbolicLink();
    } catch {
      return;
    }
    if (link) {
      try {
        if (deepest(by.allowWrite, resolveReal(dirname(at))) !== undefined) {
          return at;
        }
      } catch {
        return at;
      }
    }
  }
};

/** The files a workspace holds read-only for a harness ({@link heldInstructions}), and the links on the way to them it cannot hold. */
export interface HeldInstructions {
  /** Each instruction file and include the workspace writes, at its real path, there or not. */
  readonly files: readonly string[];
  /**
   * Each link in a dir the workspace writes on the way to one of them. It
   * cannot be held: a bind mount lands on what a link leads to, never on the
   * link, and to hold the folder it stands in would keep every command from
   * making or removing a file there. So a command could put another in its
   * place ({@link judgeInstructions} refuses a launch and a
   * turn while there is one).
   */
  readonly links: readonly string[];
}

/**
 * What a workspace holds read-only while `harness` runs in it, when its
 * instruction files are held ({@link InstructionFiles.held}): every file it
 * reads as instructions at the clone's root and every file they include,
 * read for its own includes in turn, that the workspace writes (`allowWrite`,
 * at its real path), whether it is there or not, so no command or file
 * tool changes what it names between the checks of each launch and turn
 * ({@link judgeInstructions}) and a turn the harness starts itself. A file
 * the workspace does not write is not its to change; one it does not read
 * is refused by {@link judgeInstructions}. Nothing for any other harness.
 */
export const heldInstructions = (
  by: HeldBy,
  harness: HarnessKind
): HeldInstructions => {
  const files = INSTRUCTIONS[harness];
  if (!files.held) {
    return { files: [], links: [] };
  }
  const held = new Set<string>();
  const links = new Set<string>();
  for (const path of instructionClosure(by, files)) {
    const link = writableLink(by, path);
    if (link !== undefined) {
      links.add(link);
    }
    let real: string;
    try {
      real = resolveReal(path);
    } catch {
      continue;
    }
    if (deepest(by.allowWrite, real) !== undefined) {
      held.add(real);
    }
  }
  return { files: [...held], links: [...links] };
};
