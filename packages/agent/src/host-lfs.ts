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
 * stay pointers (`GIT_LFS_SKIP_SMUDGE=1`, git-lfs's documented pointer-only
 * mode) and nothing is fetched from it, and the project's conversation is
 * told the endpoint and how to declare it ({@link noteRefused}). It is a refusal
 * to fetch from an undeclared server, not a way round one.
 *
 * A clone this computer cuts from a checkout or a pool on it reaches no
 * server for its large files at all: a stage's has the checkout's own
 * (git/lfs.ts `checkoutPins`), and the tree designs are compiled in keeps
 * pointers (made-store.ts).
 */

import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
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
import { type DeclaredLfs, sameEndpoint } from "./git/lfs";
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

/**
 * The LFS endpoints the `.lfsconfig` of clone `clone` names: at each of
 * `treeishes` (a commit a checkout or rebase moves to), and in its working
 * tree, which git-lfs reads first.
 */
const lfsconfigEndpoints = async (
  clone: string,
  treeishes: readonly string[]
): Promise<string[]> => {
  const read = [
    ...treeishes.map((treeish) => lfsconfigAt(clone, treeish) ?? []),
    await ownLfsconfig(clone),
  ];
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
  (await lfsconfigEndpoints(clone, [])).find((one) =>
    UNDECLARABLE.includes(one)
  );

/**
 * The first endpoint the clone's `.lfsconfig` names, at `treeishes` or in
 * its working tree, that is none of `allowed` (the origin's, the declared
 * one); none when every one it names is.
 */
export const undeclaredEndpoint = async (
  clone: string,
  treeishes: readonly string[],
  allowed: readonly (string | undefined)[]
): Promise<string | undefined> =>
  (await lfsconfigEndpoints(clone, treeishes)).find(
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
 * pointers there (hub `POST /api/lfs/projects/:id/refused`). A note the
 * hub cannot be reached for is said in this agent's log alone.
 */
export const noteRefused = async (
  projectId: string | undefined,
  root: string,
  endpoint: string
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
        machineId: machine,
      }),
    "it told the project's conversation"
  ).catch((error: unknown) =>
    console.warn(
      `[host-lfs] ${root}: the project's conversation was not told: ${error instanceof Error ? error.message : String(error)}`
    )
  );
};
