/**
 * Every git-lfs run on the host for a project's repository is held to one
 * endpoint and one credential; nothing a repository carries (its committed
 * `.lfsconfig`) redirects one, or has it ask for a credential for another
 * host. The endpoint is the project's declared one when it has one (its
 * Large files setting: where its large files live, bound to a fleet
 * connection, whose credential the hub hands this machine,
 * {@link declaredLfs}), else its origin's own (`<clone-url>/info/lfs`,
 * git/lfs.ts `lfsEndpointOf`), pinned env-only (git/lfs.ts `lfsPins`,
 * `declaredPins`). Nothing is written to the clone's `.git/config`.
 *
 * A `.lfsconfig` that names an endpoint that is neither the origin's nor the
 * declared one names a server CawCo was never told of: the files it holds
 * stay pointers, but for those the repository has here already, and nothing is fetched from it, and the project's conversation is
 * told the endpoint and how to declare it ({@link noteRefused}). It is a refusal
 * to fetch from an undeclared server, not a way round one.
 *
 * Whatever checks out a repository of an outside origin here goes through
 * {@link outsideLfs}: a workspace's cut, a session's own folder, a move.
 *
 * A clone this computer cuts from a checkout or a pool on it reaches no
 * server for its large files at all: a stage's has the checkout's own
 * (git/lfs.ts `checkoutPins`), and the tree designs are compiled in keeps
 * pointers (made-store.ts).
 */

import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { workspaceReach } from "@cawco/core/boundary-reach";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { boundedRead } from "@cawco/core/effect/bounded";
import { machineId } from "@cawco/core/machine-id";
import { workspaceProjectFile } from "@cawco/core/paths/workspace";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { signalGroup, spawnedPid } from "@cawco/core/signal";
import { isDamagedRecord, readRecord } from "@cawco/core/state-file";
import {
  type HubAnswer,
  type HubClient,
  type HubData,
  hubClient,
  refusalText,
  unwrap,
} from "@cawco/hub/client";
import { Effect, Schema } from "effect";
import { z } from "zod";
import { runPromise } from "./daemon-runtime";
import { toHttpBase } from "./discovery";
import { holdDeclaredSecret } from "./git/hub-credential";
import {
  checkoutPins,
  type DeclaredLfs,
  declaredPins,
  lfsPins,
  originEndpoint,
  sameEndpoint,
  urlOrigin,
} from "./git/lfs";
import { type Git, GitExited } from "./git/run";
import { provenFetch } from "./hub-proof";
import { pathInside, readOwn } from "./own-tree";

/** What git-lfs reads its settings from in a repository (git-lfs-config(5)). */
const LFSCONFIG = ".lfsconfig";

/** How long the hub may take to say where a project's large files live. Our choice. */
const HUB_MS = 15_000;
/** How long the host's credential helpers may take to answer for a host. Our choice. */
const HELPER_MS = 15_000;

/** Every key a `.lfsconfig` may name an endpoint by (git-lfs-config(5)). */
const ENDPOINT_KEYS =
  "^(lfs\\.url|lfs\\.pushurl|remote\\..+\\.lfsurl|remote\\..+\\.lfspushurl)$";
/** Every key by which a config file has git read another, as {@link ENDPOINT_KEYS}. */
const INCLUDE_KEYS = "^(include|includeif\\..*)\\.path$";

/**
 * Where project `projectId` declared its large files live, and its
 * connection's credential, as the hub answers this machine; none for no
 * project, a project that declared none, or a machine with no hub. The
 * credential is taken out of all git says from then on. Throws the hub's
 * words when it could not say: a run whose endpoint is unknown does not
 * start.
 */
export const declaredLfs = async (
  projectId: unknown
): Promise<DeclaredLfs | undefined> => {
  const hub = toHttpBase(process.env[CAWCO_ENV.hubUrl] ?? "");
  if (!(hub && typeof projectId === "string" && projectId)) {
    return;
  }
  const { declared } = await askHub(
    hub,
    (client) => client.api.lfs.projects({ id: projectId }).get(),
    `where project ${projectId}'s large files live`
  ).catch((error: Error) => {
    throw new Error(`${error.message}, so git-lfs did not run`, {
      cause: error,
    });
  });
  if (declared) {
    holdDeclaredSecret(declared.basic);
  }
  return declared ?? undefined;
};

/** The hub that did not say what it was asked: its refusal, a request that failed, or no answer in time. */
class HubDidNotSay extends Schema.TaggedError<HubDidNotSay>()("HubDidNotSay", {
  message: Schema.String,
}) {}

/**
 * The hub's JSON answer to `request`, within {@link HUB_MS}; fails, saying
 * `what` it did not say, when it answers otherwise or not at all.
 */
const hubSays = <A extends HubAnswer>(
  hub: string,
  request: (client: HubClient) => Promise<A>,
  what: string
): Effect.Effect<HubData<A>, HubDidNotSay> =>
  boundedRead(
    HUB_MS,
    Effect.tryPromise({
      try: (signal) =>
        request(
          hubClient(hub, (url, init) => provenFetch(url, { ...init, signal }))
        ),
      catch: (cause) =>
        new HubDidNotSay({
          message: cause instanceof Error ? cause.message : String(cause),
        }),
    })
  ).pipe(
    Effect.catchTag("Unanswered", () =>
      Effect.fail(
        new HubDidNotSay({
          message: `the hub did not say ${what} within ${HUB_MS / 1000}s`,
        })
      )
    ),
    Effect.flatMap((answer) =>
      Effect.try({
        try: () =>
          unwrap(
            answer,
            (refusal) =>
              new Error(
                `the hub did not say ${what} (${refusal.status}: ${refusalText(refusal).trim()})`
              )
          ),
        catch: (cause) =>
          new HubDidNotSay({
            message: cause instanceof Error ? cause.message : String(cause),
          }),
      })
    )
  );

/** The promise edge of {@link hubSays}. */
const askHub = <A extends HubAnswer>(
  hub: string,
  request: (client: HubClient) => Promise<A>,
  what: string
): Promise<HubData<A>> => runPromise(hubSays(hub, request, what));

/** The project workspace `id` belongs to, as the hub named it at its cut (boundary/looks.ts `setProject`); none for none. */
export const workspaceProjectOf = async (
  id: string
): Promise<string | undefined> => {
  const kept = await readRecord(workspaceProjectFile(id), z.string()).catch(
    (error: unknown) => {
      if (!isDamagedRecord(error)) {
        throw error;
      }
    }
  );
  return kept || undefined;
};

/** What stands for the endpoint of a `.lfsconfig` that is no file of the clone's own. */
const OUTSIDE = "a file outside the repository";
/** What stands for the endpoints of one that git can't read. */
const UNREAD = "a file that git can't read";
/** What stands for the endpoints of one that has git read another file (git-config(1), "Includes"), which may be any on this computer. */
const INCLUDES = "a file that includes another";
/** Those that stand for a `.lfsconfig` whose endpoints nobody can declare. */
const UNDECLARABLE: readonly string[] = [OUTSIDE, UNREAD, INCLUDES];

/** git in `clone` with `text` on its stdin: its stdout, empty where it finds nothing (exit 1, git-config(1)), and undefined where it fails. */
const gitSaid = (
  clone: string,
  args: readonly string[],
  text: Buffer
): Buffer | undefined => {
  const read = Bun.spawnSync(safeGitArgv([...args]), {
    cwd: clone,
    env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
    stdin: text,
    stdout: "pipe",
    stderr: "ignore",
  });
  return read.exitCode === 0 || read.exitCode === 1 ? read.stdout : undefined;
};

/** The endpoint values a `.lfsconfig` saying `text` names; none when it names none, {@link INCLUDES} for one with an include, which isn't followed, and {@link UNREAD} for one that git can't read. */
const endpointsIn = (clone: string, text: Buffer): string[] => {
  const asked = (keys: string) =>
    gitSaid(
      clone,
      ["config", "--file", "-", "--no-includes", "--get-regexp", keys],
      text
    );
  const said = asked(ENDPOINT_KEYS);
  if (!said) {
    return [UNREAD];
  }
  return asked(INCLUDE_KEYS)?.length === 0
    ? said
        .toString()
        .split("\n")
        .map((line) => line.slice(line.indexOf(" ") + 1).trim())
        .filter(Boolean)
    : [INCLUDES];
};

/** The most a `.lfsconfig` is read of. */
const LFSCONFIG_MOST = 1024 * 1024;

/** What the `.lfsconfig` that git-lfs reads in `clone` says: the working tree's, else the index's, else HEAD's (git-lfs-config(5)). One that is no file of the clone's own is not read: it stands for an endpoint nobody declared. */
const ownLfsconfig = async (clone: string): Promise<Buffer | string[]> => {
  const isThere = await lstat(join(clone, LFSCONFIG)).then(
    () => true,
    () => false
  );
  if (!isThere) {
    return lfsconfigAt(clone, "") ?? lfsconfigAt(clone, "HEAD") ?? [];
  }
  const path = pathInside(clone, LFSCONFIG);
  const read =
    path && (await readOwn(clone, path, LFSCONFIG_MOST).catch(() => undefined));
  return read ? read.bytes : [OUTSIDE];
};

/** What `git cat-file --batch` says of a file before its bytes. */
const BLOB = /^[0-9a-f]+ blob (\d+)$/u;
const NEWLINE = 0x0a;

/** What the `.lfsconfig` of `clone` says at the commit `treeish`, or in the index with none; undefined where there is none: a link to another file there is that one, as the checkout has it, and one that leads out is {@link OUTSIDE} (git-cat-file(1) `--follow-symlinks`). */
const lfsconfigAt = (
  clone: string,
  treeish: string
): Buffer | string[] | undefined => {
  const said = gitSaid(
    clone,
    ["cat-file", "--batch", "--follow-symlinks"],
    Buffer.from(`${treeish}:${LFSCONFIG}\n`)
  );
  if (!said) {
    return [UNREAD];
  }
  const end = said.indexOf(NEWLINE);
  const head = said.subarray(0, Math.max(end, 0)).toString();
  if (head.startsWith("symlink ")) {
    return [OUTSIDE];
  }
  const [, size] = BLOB.exec(head) ?? [];
  return size === undefined
    ? undefined
    : said.subarray(end + 1, end + 1 + Number(size));
};

/** The `.lfsconfig` that git-lfs reads in a clone as it stands ({@link ownLfsconfig}), beside those of commits. */
export const STANDING = Symbol("standing");
/** A `.lfsconfig` that a git-lfs run may read: a commit's that a checkout or rebase moves to, or {@link STANDING}. */
export type LfsconfigRead = string | typeof STANDING;

/** The LFS endpoints that the `.lfsconfig` of clone `clone` names, at each of `reads`. */
const lfsconfigEndpoints = async (
  clone: string,
  reads: readonly LfsconfigRead[]
): Promise<string[]> => {
  const read = await Promise.all(
    reads.map(async (at) =>
      at === STANDING
        ? await ownLfsconfig(clone)
        : (lfsconfigAt(clone, at) ?? [])
    )
  );
  return [
    ...new Set(
      read.flatMap((one) =>
        Buffer.isBuffer(one) ? endpointsIn(clone, one) : one
      )
    ),
  ];
};

/** What the `.lfsconfig` that git-lfs reads in `clone` is, where that would have it read a file which isn't the clone's, or one git can't read; undefined for any other, and for none. */
export const lfsconfigProblem = async (
  clone: string
): Promise<string | undefined> =>
  (await lfsconfigEndpoints(clone, [STANDING])).find((one) =>
    UNDECLARABLE.includes(one)
  );

/**
 * The first endpoint the clone's `.lfsconfig` names, at any of `reads`,
 * that is none of `allowed` (the origin's, the declared
 * one); none when every one it names is.
 */
export const undeclaredEndpoint = async (
  clone: string,
  reads: readonly LfsconfigRead[],
  allowed: readonly (string | undefined)[]
): Promise<string | undefined> =>
  (await lfsconfigEndpoints(clone, reads)).find(
    (named) => !allowed.some((one) => one && sameEndpoint(one, named))
  );

/**
 * Whether the host's own credential helpers hold a credential for
 * `endpoint`'s host (`git credential fill`, no prompt): git-lfs is then
 * given its access as `basic` (git/lfs.ts `lfsPins`), so a private origin's
 * first request carries it and no 401 has git-lfs write the access into
 * the clone's config; a public one, with none to give, is left to ask
 * nothing.
 */
export const hostSigns = async (endpoint: string): Promise<boolean> => {
  const url = new URL(endpoint);
  // A helper that does not answer in time holds nothing to give. git runs
  // in a group of its own, and the whole group is stopped then: the helper
  // git waits on is git's child, and stopping git alone left it running (on
  // macOS, an osxkeychain waiting on another's lock, one per door
  // connection, hub-git.ts `HOST_RUN_SILENCE_MS`).
  return await runPromise(
    boundedRead(HELPER_MS, credentialFill(url)).pipe(
      Effect.catchTag("Unanswered", () => Effect.succeed(false))
    )
  );
};

/**
 * `git credential fill` for `url`'s host: whether a helper gave a password.
 * Interrupted (its read let go), the whole group is killed.
 */
const credentialFill = (url: URL): Effect.Effect<boolean> =>
  Effect.callback<boolean>((resume) => {
    const [file = "git", ...args] = safeGitArgv(["credential", "fill"]);
    const child = spawn(file, args, {
      env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
      detached: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.on("error", () => resume(Effect.succeed(false)));
    child.on("close", (code) => {
      resume(Effect.succeed(code === 0 && PASSWORD.test(out)));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(
      `protocol=${url.protocol.slice(0, -1)}\nhost=${url.host}\n\n`
    );
    return Effect.sync(() => {
      const leader = spawnedPid(child);
      if (leader !== undefined && child.exitCode === null) {
        try {
          signalGroup(leader, "SIGKILL");
        } catch {
          // Gone between the look and the signal.
        }
      }
    });
  });

const PASSWORD = /^password=./mu;

/**
 * The project's conversation told that the `.lfsconfig` in `root` named
 * `endpoint`, which it was never told of, so its large files stayed
 * pointers there (hub `POST /api/lfs/projects/:id/refused`). `isForeign`:
 * only a session named the repository's origin, so declaring the endpoint
 * brings nothing there, and the person is told what does. A note the
 * hub cannot be reached for is said in this agent's log alone.
 */
export const noteRefused = async (
  projectId: string | undefined,
  root: string,
  endpoint: string,
  isForeign: boolean
): Promise<void> => {
  console.warn(
    `[host-lfs] ${root}: its .lfsconfig names ${endpoint}, which is neither its origin's LFS nor its project's declared one: its large files stay pointers, and nothing is fetched from there`
  );
  const hub = toHttpBase(process.env[CAWCO_ENV.hubUrl] ?? "");
  // Neither is an endpoint that the project could declare.
  if (!(hub && projectId) || UNDECLARABLE.includes(endpoint)) {
    return;
  }
  const machine = await machineId();
  await askHub(
    hub,
    (client) =>
      client.api.lfs.projects({ id: projectId }).refused.post({
        root,
        endpoint,
        foreign: isForeign,
        machineId: machine,
      }),
    "it told the project's conversation"
  ).catch((error: unknown) =>
    console.warn(
      `[host-lfs] ${root}: the project's conversation was not told: ${error instanceof Error ? error.message : String(error)}`
    )
  );
};

/** `git grep`'s exit when it found nothing (git-grep(1)). */
const GREP_NONE = 1;

/** Whether `treeish` marks any file for LFS (`filter=lfs` in a `.gitattributes`). One that git can't answer for counts as marking, so its checkout is held to its own endpoint ({@link outsideLfs}). */
export const marksLfs = (
  git: Git,
  repo: string,
  treeish: string
): Promise<boolean> =>
  git(
    repo,
    "grep",
    "-q",
    "filter=lfs",
    treeish,
    "--",
    ":(glob)**/.gitattributes"
  ).then(
    () => true,
    (error: unknown) =>
      !(error instanceof GitExited && error.exitCode === GREP_NONE)
  );

/** A checkout or pull of large files in a repository whose origin is not the hub ({@link outsideLfs}). */
interface OutsideLfs {
  /** Only a session named its origin: it is read as anyone reads it, so no helper of this machine's is asked, and nothing the project declared is for it. */
  asStranger?: boolean;
  /** The repository on this computer that git-lfs runs in. */
  clone: string;
  /** Where its project declared that its large files live ({@link declaredLfs}). */
  declared: DeclaredLfs | undefined;
  /** The run carries the origin's credential itself, so no helper is asked for one. */
  isSigned?: boolean;
  /** The endpoint that the person's own git config names for it, which outranks a `.lfsconfig` (git-lfs-config(5)). */
  named?: string | undefined;
  /** None for a repository with no remote. */
  origin: string | undefined;
  projectId: string | undefined;
  /** Every `.lfsconfig` that git-lfs may read in the run. */
  reads: readonly LfsconfigRead[];
}

/**
 * What holds git-lfs to one endpoint for `clone`'s large files, as git
 * config for the run (`pins`): the declared one, the person's own, or the
 * origin's. An ssh origin's is not pinned: git-lfs derives it, and
 * authenticates over ssh. Where a `.lfsconfig` names any other, no server is
 * asked (`refused`, that one): what the repository has here already is laid, the
 * rest stay pointers (git/lfs.ts `checkoutPins`), and the project's
 * conversation is told.
 */
export const outsideLfs = async ({
  asStranger = false,
  clone,
  declared,
  isSigned,
  named,
  origin,
  projectId,
  reads,
}: OutsideLfs): Promise<{
  pins: [string, string][];
  refused?: string;
}> => {
  const own = named ?? (origin ? originEndpoint(origin) : undefined);
  const refused = named
    ? undefined
    : await undeclaredEndpoint(clone, reads, [own, declared?.endpoint]);
  if (refused) {
    await noteRefused(projectId, clone, refused, asStranger);
    return { pins: checkoutPins(clone), refused };
  }
  if (declared) {
    return { pins: declaredPins(declared, origin && urlOrigin(origin)) };
  }
  const isWeb = (url: string | undefined): boolean =>
    url !== undefined && urlOrigin(url)?.startsWith("http") === true;
  if (!(own && (named || isWeb(origin)))) {
    return { pins: [] };
  }
  const signed =
    !asStranger && isWeb(own) && (isSigned || (await hostSigns(own)));
  return { pins: lfsPins(own, signed) };
};

/** The keys of a `.lfsconfig` that say where git-lfs downloads from, the first that is there (lfsapi/endpoint_finder.go `getEndpoint`). */
const DOWNLOAD_KEYS = ["lfs.url", "remote.origin.lfsurl"];

/**
 * The server a session's own `git lfs pull` in its workspace's clone `clone`
 * of `origin` asks at the commit `treeish`, where that can reach it: one its
 * `.lfsconfig` names, on a public host. None for any other. Inside the
 * boundary the origin's URL, and each that begins as it does, is the git
 * door's (hub-git.ts `gitDoorEnv`), which git-lfs reads as the endpoint
 * `cawco::…` and refuses ("missing protocol", lfshttp/client.go), and no
 * machine of the owner's is reached (core boundary-reach.ts).
 */
export const pulledInside = async (
  clone: string,
  treeish: string,
  origin: string
): Promise<string | undefined> => {
  const text = lfsconfigAt(clone, treeish);
  if (!Buffer.isBuffer(text)) {
    return;
  }
  const named = DOWNLOAD_KEYS.map((key) =>
    gitSaid(
      clone,
      ["config", "--file", "-", "--no-includes", "--get", key],
      text
    )
      ?.toString()
      .trim()
  ).find(Boolean);
  if (!(named && urlOrigin(named)?.startsWith("http"))) {
    return;
  }
  return named.startsWith(origin) || (await workspaceReach(named)) !== null
    ? undefined
    : named;
};
