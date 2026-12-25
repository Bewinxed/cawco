/**
 * The hub as a git remote (Projects spec §5.1, "A project runs on any
 * machine"): a bare repository per repository of each project under the
 * hub's data folder (core hub-repo.ts: the main one at `<projectId>.git`,
 * each other keyed by its root commit),
 * served by git's own smart HTTP CGI (`git http-backend`), and a Git LFS
 * server beside it (the Batch API and the `basic` transfer adapter), its
 * objects kept once each by sha256.
 *
 * Every request carries HTTP Basic: a fleet machine's credential
 * (`<machineId>:<credential>`, minted at each register) or a session's
 * (`<instanceId>:<session credential>`). Anything else is a 401. The proven
 * id is the CGI's `REMOTE_USER`, which is what turns `receive-pack` on
 * ("If the client is authenticated, the receive-pack service is enabled",
 * https://git-scm.com/docs/git-http-backend).
 *
 * Bodies stream both ways: a pack goes from the client's request into the
 * CGI's stdin and from its stdout into the response without being held in
 * memory, and a large file goes to disk as it arrives.
 */

import { createHash, randomUUID } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeJoin } from "@cawco/core/effect/join";
import { makeFolder } from "@cawco/core/folders";
import {
  hubRepoSegment,
  parseHubRepoSegment,
  type ServedRepoKey,
} from "@cawco/core/hub-repo";
import { OUTPUT_TAIL_KEPT } from "@cawco/core/output-tail";
import { GIT_LOCALE } from "@cawco/core/safe-git";
import { placeStreamedFile } from "@cawco/core/state-file";
import { newTail, saidTail, writeTail } from "@cawco/core/words/helpers";
import { startedPath } from "@cawco/core/workspace-needs";
import { quote } from "@cawco/providers/quote";
import type { Subprocess } from "bun";
import { Effect, Schema, type Scope } from "effect";
import { Elysia } from "elysia";
import { problemResponse } from "elysia/error";
import { z } from "zod";
import { HUB_DEBUG } from "./config";
import { hidden } from "./hidden";
import type { HubLifetimeShape } from "./lifetime";
import {
  dropCutPush,
  dropLocks,
  holdsHistory,
  whileItLives,
} from "./own-repository";

export interface GitRemoteDeps {
  /** The machine or session an `Authorization` header proves, else undefined. */
  readonly authenticate: (authorization: string | null) => string | undefined;
  /** Where large files are kept: `<lfsRoot>/objects/<aa>/<bb>/<oid>`. */
  readonly lfsRoot: string;
  /** The hub's lifetime: each git child is held by a fiber of it, and killed if the hub closes first. */
  readonly lifetime: HubLifetimeShape;
  /** Only a project the hub has gets a repository. */
  readonly projectExists: (projectId: string) => boolean;
  /** `GIT_PROJECT_ROOT`: each repository's bare one is `<root>/<segment>` (core `hubRepoSegment`). */
  readonly root: string;
}

const OID = /^[0-9a-f]{64}$/u;
const RANGE = /^bytes=(\d+)-(\d*)$/u;
const HEADER_LINE = /^([^:]+):\s*(.*)$/u;
const LFS_TYPE = "application/vnd.git-lfs+json";
const REALM = 'Basic realm="CawCo"';
/** How long a large file's link in a batch answer stands. */
const ACTION_EXPIRES_S = 3600;

/** The bare repository of `key` under `root`. */
export const bareRepoPath = (root: string, key: ServedRepoKey): string =>
  join(root, hubRepoSegment(key));

/** What a bare repository's making sets last. */
const RECEIVES = "http.receivepack";

/** Whether the bare repository at `path` was made to its last step (own-repository.ts), or holds what was pushed to it. */
const isMade = async (path: string): Promise<boolean> => {
  const config = await readFile(join(path, "config"), "utf8").catch(
    unlessGone("")
  );
  return config.includes("receivepack") || (await holdsHistory(path));
};

/** A large file's place in the store. */
const lfsObjectPath = (lfsRoot: string, oid: string): string =>
  // @limit external: git-lfs's object store layout, objects/<first 2 hex>/<next 2 hex>/<oid> (git-lfs docs, spec/server.md)
  join(lfsRoot, "objects", oid.slice(0, 2), oid.slice(2, 4), oid);

/** The hub's environment, git speaking {@link GIT_LOCALE}. */
const gitEnv = (): Record<string, string | undefined> => ({
  ...process.env,
  ...GIT_LOCALE,
});

/** A git command the hub runs for its repositories exited non-zero: its words. */
class GitFailed extends Schema.TaggedError<GitFailed>()("GitFailed", {
  message: Schema.String,
}) {}

/**
 * A child process held in the scope: killed when the scope closes before it
 * exited (the fiber holding it interrupted, the hub closing).
 */
const heldChild = <T extends Subprocess>(spawn: () => T) =>
  Effect.acquireRelease(Effect.sync(spawn), (child) =>
    Effect.sync(() => {
      if (child.exitCode === null) {
        child.kill();
      }
    })
  );

/** `argv` run to its end; fails with git's stderr when it exits non-zero. One that moves a ref of the served repository `moves` holds a share of it ({@link whileItLives}). */
const run = Effect.fnUntraced(function* (
  argv: string[],
  moves?: string
): Effect.fn.Return<void, GitFailed, Scope.Scope> {
  const start = (...share: number[]) =>
    Bun.spawn(argv, {
      env: gitEnv(),
      stdio: ["ignore", "ignore", "pipe", ...share],
    });
  const child = yield* heldChild(() =>
    moves === undefined ? start() : whileItLives(moves, start)
  );
  const [code, stderr] = yield* Effect.promise(() =>
    Promise.all([child.exited, new Response(child.stderr).text()])
  );
  if (code !== 0) {
    return yield* new GitFailed({
      message: `${quote(argv.join(" "))} failed: ${stderr.trim()}`,
    });
  }
}, Effect.scoped);

/** git's stdout in `repo`, or undefined when it exits non-zero. */
const read = Effect.fnUntraced(function* (
  repo: string,
  args: string[]
): Effect.fn.Return<string | undefined, never, Scope.Scope> {
  const child = yield* heldChild(() =>
    Bun.spawn(["git", "-C", repo, ...args], {
      env: gitEnv(),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    })
  );
  const [code, out] = yield* Effect.promise(() =>
    Promise.all([child.exited, new Response(child.stdout).text()])
  );
  return code === 0 ? out.trim() : undefined;
}, Effect.scoped);

/**
 * The repository's HEAD at a branch it has, after a push: a new bare
 * repository's HEAD names `init.defaultBranch`, which the project's own
 * default branch need not be, and a clone or `ls-remote --symref` reads the
 * default branch off HEAD. When HEAD names no branch the repository has, it
 * is set to `main`, else `master`, else the first branch by name; never to a
 * move's `cawco/` branch.
 */
const settleHead = Effect.fnUntraced(function* (
  repo: string
): Effect.fn.Return<void, GitFailed> {
  if (
    (yield* read(repo, ["rev-parse", "-q", "--verify", "HEAD"])) !== undefined
  ) {
    return;
  }
  const branches = (
    (yield* read(repo, [
      "for-each-ref",
      "--format=%(refname)",
      "refs/heads/",
    ])) ?? ""
  )
    .split("\n")
    .filter((ref) => ref && !ref.startsWith("refs/heads/cawco/"));
  const head =
    branches.find((ref) => ref === "refs/heads/main") ??
    branches.find((ref) => ref === "refs/heads/master") ??
    branches.sort()[0];
  if (head) {
    yield* run(["git", "-C", repo, "symbolic-ref", "HEAD", head], repo);
  }
});

/** Where the bytes of a CGI's header block end, and how long its terminator is. */
const headerEnd = (bytes: Uint8Array): { at: number; length: number } => {
  for (let i = 0; i < bytes.length - 1; i += 1) {
    if (bytes[i] === 10 && bytes[i + 1] === 10) {
      return { at: i, length: 2 };
    }
    if (
      bytes[i] === 13 &&
      bytes[i + 1] === 10 &&
      bytes[i + 2] === 13 &&
      bytes[i + 3] === 10
    ) {
      return { at: i, length: 4 };
    }
  }
  return { at: -1, length: 0 };
};

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const joined = new Uint8Array(a.length + b.length);
  joined.set(a, 0);
  joined.set(b, a.length);
  return joined;
};

const LINE_BREAK = /\r?\n/u;

/**
 * A CGI's stdout read up to the end of its header block: its status, its
 * headers, and the bytes of the body already read. Undefined when it ended
 * before a header block.
 */
const cgiHead = async (
  reader: ReadableStreamDefaultReader<Uint8Array>
): Promise<
  { headers: Headers; rest: Uint8Array; status: number } | undefined
> => {
  let head: Uint8Array = new Uint8Array(0);
  let end = { at: -1, length: 0 };
  while (end.at < 0) {
    const { value, done } = await reader.read();
    if (done) {
      return undefined;
    }
    head = concat(head, value);
    end = headerEnd(head);
  }
  const headers = new Headers();
  let status = 200;
  const block = new TextDecoder().decode(head.slice(0, end.at));
  for (const line of block.split(LINE_BREAK)) {
    const match = HEADER_LINE.exec(line);
    if (!match) {
      continue;
    }
    const [, name, value] = match;
    if (name.toLowerCase() === "status") {
      status = Number.parseInt(value, 10) || 500;
    } else {
      headers.append(name, value);
    }
  }
  return { headers, rest: head.slice(end.at + end.length), status };
};

const lfsError = (status: number, message: string): Response =>
  new Response(JSON.stringify({ message }), {
    status,
    headers: {
      "Content-Type": LFS_TYPE,
      ...(status === 401 ? { "LFS-Authenticate": REALM } : {}),
    },
  });

const unauthorized = (): Response =>
  problemResponse(
    {
      status: 401,
      code: "remote-takes-cawco-machine",
      detail:
        "This remote takes a CawCo machine or session credential (HTTP Basic).\n",
    },
    {
      "WWW-Authenticate": REALM,
    }
  );

/** One object a Git LFS batch names. */
const BATCH_OBJECT = z.object({ oid: z.string(), size: z.number() });

type BatchObject = z.output<typeof BATCH_OBJECT>;

/** A Git LFS batch request, as far as this hub reads it. */
const LFS_BATCH = z.object({
  objects: z.array(BATCH_OBJECT).optional(),
  operation: z.string().optional(),
  transfers: z.array(z.string()).optional(),
});

export const gitRemoteRoutes = (deps: GitRemoteDeps) => {
  /** Repositories being made now, so two first requests make one. */
  const making = makeJoin<string, string, GitFailed>();
  /** Repositories no push that began under an earlier hub holds a lock in any more. */
  const cleared = new Set<string>();

  /**
   * `key`'s bare repository, made on first use with `http.receivepack` on,
   * or finished where a hub that died left its making cut; the locks of a
   * push cut with an earlier hub are taken out on its first use.
   * One of mock files is made by the first push alone, so that a repository
   * whose git keeps its own has none and every read is told so. Undefined
   * for a project the hub does not have, or one not there to read. The
   * promise edge of its making.
   */
  const repository = (
    key: ServedRepoKey,
    pushes: boolean
  ): Promise<string | undefined> | undefined => {
    if (!deps.projectExists(key.projectId)) {
      return undefined;
    }
    const path = bareRepoPath(deps.root, key);
    if ("uiMocks" in key && !pushes) {
      return stat(join(path, "HEAD")).then(
        () => path,
        () => undefined
      );
    }
    const make = Effect.gen(function* () {
      if (!(yield* Effect.promise(() => isMade(path)))) {
        yield* Effect.promise(() => makeFolder(deps.root));
        yield* Effect.promise(() => dropLocks(path));
        yield* run(["git", "init", "--quiet", "--bare", path]);
        yield* run(["git", "-C", path, "config", RECEIVES, "true"]);
      }
      // Looked at again on the next use while an earlier hub's push still runs.
      if (
        !cleared.has(path) &&
        (yield* Effect.promise(() => dropCutPush(path)))
      ) {
        cleared.add(path);
      }
      return path;
    });
    return deps.lifetime.run(making.run(path, make));
  };

  /** Who the request is, for a route that refuses everyone else. */
  const caller = (request: Request): string | undefined =>
    deps.authenticate(request.headers.get("authorization"));

  /** The environment `git http-backend` reads (git-http-backend(1), "ENVIRONMENT"). */
  const cgiEnv = (
    request: Request,
    key: ServedRepoKey,
    service: string,
    user: string
  ): Record<string, string> => {
    const header = (name: string) => request.headers.get(name) ?? undefined;
    const env: Record<string, string> = {
      PATH: startedPath(),
      HOME: process.env.HOME ?? "/",
      ...GIT_LOCALE,
      GIT_PROJECT_ROOT: deps.root,
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: `/${hubRepoSegment(key)}/${service}`,
      REMOTE_USER: user,
      REQUEST_METHOD: request.method,
      QUERY_STRING: new URL(request.url).search.slice(1),
      CONTENT_TYPE: header("content-type") ?? "",
    };
    const optional: [string, string | undefined][] = [
      ["CONTENT_LENGTH", header("content-length")],
      // git gzips a long negotiation; the backend inflates it itself.
      ["HTTP_CONTENT_ENCODING", header("content-encoding")],
      // Protocol v2 rides this header (git-http-backend: GIT_PROTOCOL).
      ["GIT_PROTOCOL", header("git-protocol")],
    ];
    for (const [name, value] of optional) {
      if (value) {
        env[name] = value;
      }
    }
    return env;
  };

  /**
   * One smart-HTTP request through `git http-backend`: the request body piped
   * into its stdin, its stdout's CGI header block read, then the rest
   * streamed back as the response body.
   */
  const backend = async (
    request: Request,
    key: ServedRepoKey,
    service: string,
    user: string
  ): Promise<Response> => {
    const made = repository(
      key,
      service === "git-receive-pack" ||
        new URL(request.url).searchParams.get("service") === "git-receive-pack"
    );
    if (!made) {
      return problemResponse({
        status: 404,
        code: "project",
        detail: `There is no project ${key.projectId}.\n`,
      });
    }
    const repo = await made;
    if (!repo) {
      return problemResponse({
        status: 404,
        code: "not-repository",
        detail: "This repository has no mock files on the hub.\n",
      });
    }
    const start = (...share: number[]) =>
      Bun.spawn(["git", "http-backend"], {
        env: cgiEnv(request, key, service, user),
        stdio: [request.body ?? "ignore", "pipe", "pipe", ...share],
      });
    const child =
      service === "git-receive-pack" ? whileItLives(repo, start) : start();
    const stderr = newTail();
    const decoder = new TextDecoder();
    // The backend held by a fiber of the lifetime, which takes it in this
    // same step (a fork runs at once up to its first wait): what it says on
    // stderr goes to the log once it ends, a push settles HEAD after it,
    // and a hub that closes first kills it. The response's cancel kills it
    // too, and the fiber ends with it.
    deps.lifetime.fork(
      "git http-backend",
      Effect.gen(function* () {
        yield* heldChild(() => child);
        const code = yield* Effect.promise(async () => {
          for await (const chunk of child.stderr) {
            writeTail(stderr, decoder.decode(chunk), OUTPUT_TAIL_KEPT);
          }
          return await child.exited;
        });
        if (code !== 0 || stderr.text.trim()) {
          console.warn(
            `[git] ${service} for ${hubRepoSegment(key)} by ${user} exited ${code}: ${saidTail(stderr).trim()}`
          );
        }
        if (service === "git-receive-pack" && code === 0) {
          yield* settleHead(repo);
        }
      }).pipe(Effect.scoped)
    );
    const reader = child.stdout.getReader();
    const head = await cgiHead(reader);
    if (!head) {
      await child.exited;
      return problemResponse({
        status: 502,
        code: "git-http-backend-answered",
        detail: `git http-backend answered nothing: ${saidTail(stderr).trim()}\n`,
      });
    }
    const { status, headers, rest } = head;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        if (rest.length > 0) {
          controller.enqueue(rest);
        }
      },
      async pull(controller) {
        const { value, done } = await reader.read();
        if (done) {
          controller.close();
        } else {
          controller.enqueue(value);
        }
      },
      cancel() {
        child.kill();
      },
    });
    return new Response(body, { status, headers });
  };

  /** The answer for one object of a batch. */
  const batchObject = async (
    operation: "download" | "upload",
    object: BatchObject,
    href: string
  ) => {
    const { oid, size } = object;
    if (!(OID.test(oid) && Number.isSafeInteger(size) && size >= 0)) {
      return {
        oid,
        size,
        error: { code: 422, message: "An object is a sha256 oid and a size." },
      };
    }
    const held = await stat(lfsObjectPath(deps.lfsRoot, oid)).then(
      (found) => found.size,
      () => undefined
    );
    if (operation === "download") {
      return held === undefined
        ? {
            oid,
            size,
            error: { code: 404, message: "The hub does not have this object." },
          }
        : {
            oid,
            size: held,
            actions: {
              download: {
                href: `${href}/${oid}`,
                expires_in: ACTION_EXPIRES_S,
              },
            },
          };
    }
    // An upload the hub already holds is said by leaving out `actions`.
    return held === size
      ? { oid, size }
      : {
          oid,
          size,
          actions: {
            upload: { href: `${href}/${oid}`, expires_in: ACTION_EXPIRES_S },
          },
        };
  };

  /** A large file's bytes, whole (200) or from where a resumed download stopped (206). */
  const download = async (oid: string, request: Request): Promise<Response> => {
    const path = lfsObjectPath(deps.lfsRoot, oid);
    const size = await stat(path).then(
      (found) => found.size,
      () => undefined
    );
    if (size === undefined) {
      return lfsError(404, "The hub does not have this object.");
    }
    const range = request.headers.get("range");
    const file = Bun.file(path);
    if (!range) {
      return new Response(file, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(size),
          "Accept-Ranges": "bytes",
        },
      });
    }
    const match = RANGE.exec(range.trim());
    const start = match ? Number(match[1]) : Number.NaN;
    const last = match?.[2] ? Number(match[2]) : size - 1;
    if (!(start <= last && last < size)) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }
    return new Response(file.slice(start, last + 1), {
      status: 206,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(last - start + 1),
        "Content-Range": `bytes ${start}-${last}/${size}`,
        "Accept-Ranges": "bytes",
      },
    });
  };

  /**
   * A large file arriving: written to a temporary file as it streams, hashed
   * on the way, and kept only when its sha256 is its oid and its length the
   * length it was sent with.
   */
  const upload = async (oid: string, request: Request): Promise<Response> => {
    const target = lfsObjectPath(deps.lfsRoot, oid);
    const temporary = join(deps.lfsRoot, "tmp", `${oid}.${randomUUID()}`);
    await makeFolder(dirname(temporary));
    const writer = Bun.file(temporary).writer();
    const hash = createHash("sha256");
    let length = 0;
    try {
      if (request.body) {
        for await (const chunk of request.body) {
          hash.update(chunk);
          length += chunk.length;
          await writer.write(chunk);
          // Drained before the next chunk is read: memory holds one at a time.
          await writer.flush();
        }
      }
      await writer.end();
      const declared = request.headers.get("content-length");
      if (declared !== null && Number(declared) !== length) {
        return lfsError(
          422,
          `The upload was ${length} bytes, not the ${declared} it declared.`
        );
      }
      if (hash.digest("hex") !== oid) {
        return lfsError(422, "The upload's sha256 is not its oid.");
      }
      await placeStreamedFile(temporary, target);
      return new Response(null, { status: 200 });
    } finally {
      await rm(temporary, { force: true });
    }
  };

  /** An LFS object route's caller; refused without a credential, or with `status` and `words` when `oid` is no object id. */
  const objectCaller = (
    request: Request,
    oid: string,
    status: number,
    words: string
  ): string | Response => {
    const user = caller(request);
    if (!user) {
      return lfsError(401, "This remote takes a CawCo credential.");
    }
    return OID.test(oid) ? user : lfsError(status, words);
  };

  /** An object as git-lfs names it in a line: its oid's first 10 characters. */
  // @limit external: git-lfs names an object by its oid's first 10 characters (git-lfs-ls-files(1), https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-ls-files.adoc)
  const lfsOidShort = (oid: string): string => oid.slice(0, 10);

  /** `[git]` and `[lfs]` log lines name the caller and that it authenticated, never the credential. */
  const logLfs = (
    request: Request,
    user: string,
    what: string,
    extra = ""
  ): void => {
    console.log(
      `[lfs] ${request.method} ${what} by ${user} (authorization: ${
        request.headers.get("authorization")?.split(" ")[0] ?? "none"
      } present)${extra}`
    );
  };

  // Bodies are the CGI's and the store's to read, as they stream.
  const opts = { parse: "none" as const, ...hidden };

  /** A smart-HTTP route: refused without a credential, then the backend's. */
  const smart =
    (service: string) =>
    ({ params, request }: { params: { repo: string }; request: Request }) => {
      const user = caller(request);
      if (!user) {
        return unauthorized();
      }
      const key = parseHubRepoSegment(params.repo);
      return key
        ? backend(request, key, service, user)
        : problemResponse({
            status: 404,
            code: "not-repository",
            detail: "Not a repository.\n",
          });
    };

  return (
    new Elysia()
      // Discovery: which refs, and whether to speak v2.
      .get("/git/:repo/info/refs", opts, smart("info/refs"))
      .post("/git/:repo/git-upload-pack", opts, smart("git-upload-pack"))
      .post("/git/:repo/git-receive-pack", opts, smart("git-receive-pack"))
      // The LFS Batch API (git-lfs docs/api/batch.md), `basic` transfers only.
      .post(
        "/git/:repo/info/lfs/objects/batch",
        opts,
        async ({ params, request }) => {
          const projectId = parseHubRepoSegment(params.repo)?.projectId;
          const user = caller(request);
          if (!user) {
            return lfsError(401, "This remote takes a CawCo credential.");
          }
          if (!(projectId && deps.projectExists(projectId))) {
            return lfsError(404, "There is no such project on this hub.");
          }
          let sent: unknown;
          try {
            sent = await request.json();
          } catch {
            return lfsError(422, "A batch request is JSON.");
          }
          // One not of a batch's shape names no operation and no objects.
          const batch = LFS_BATCH.safeParse(sent);
          const { operation, objects, transfers } = batch.success
            ? batch.data
            : {};
          if (!(
            (operation === "download" || operation === "upload") &&
            Array.isArray(objects)
          )) {
            return lfsError(
              422,
              "A batch names an operation (download or upload) and its objects."
            );
          }
          if (transfers && !transfers.includes("basic")) {
            return lfsError(
              422,
              "This hub transfers large files with the basic adapter only."
            );
          }
          const href = `${new URL(request.url).origin}/git/${params.repo}/info/lfs/objects`;
          logLfs(
            request,
            user,
            `batch ${operation} of ${objects.length} object(s) for ${params.repo}`
          );
          return new Response(
            JSON.stringify({
              transfer: "basic",
              hash_algo: "sha256",
              objects: await Promise.all(
                objects.map((object) => batchObject(operation, object, href))
              ),
            }),
            { headers: { "Content-Type": LFS_TYPE } }
          );
        }
      )
      .get("/git/:repo/info/lfs/objects/:oid", opts, ({ params, request }) => {
        const user = objectCaller(request, params.oid, 404, "Not an object.");
        if (user instanceof Response) {
          return user;
        }
        const range = request.headers.get("range");
        // One line per object is a debug line; the batch above is the log's.
        if (HUB_DEBUG) {
          logLfs(
            request,
            user,
            `object ${lfsOidShort(params.oid)}`,
            range ? ` Range: ${range}` : " whole"
          );
        }
        return download(params.oid, request);
      })
      .put("/git/:repo/info/lfs/objects/:oid", opts, ({ params, request }) => {
        const user = objectCaller(
          request,
          params.oid,
          422,
          "Not an object id."
        );
        if (user instanceof Response) {
          return user;
        }
        if (HUB_DEBUG) {
          logLfs(request, user, `object ${lfsOidShort(params.oid)}`);
        }
        return upload(params.oid, request);
      })
  );
};
