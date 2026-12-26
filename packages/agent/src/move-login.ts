import { lstat, readFile, rm } from "node:fs/promises";
import { platform } from "node:os";
import { join } from "node:path";
import {
  type AccountIdentity,
  type AccountJoinedOn,
  type HomeLogin,
  type HomeLoginMoved,
  sameIdentity,
} from "@cawco/core/accounts";
import { boundedRead } from "@cawco/core/effect/bounded";
import {
  accountClaudeJson,
  accountConfigDir,
  CLAUDE_CREDENTIALS,
  claudeHome,
  claudeHomeJson,
} from "@cawco/core/paths/claude";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import { unhandled } from "@cawco/core/unhandled";
import { Effect, Schema } from "effect";
import { z } from "zod";
import {
  accountEnv,
  authStatusIn,
  bareEnv,
  HOME_SERVICE,
  heldChild,
  keychainService,
  keychainUser,
  kindOf,
  linkUserLayer,
  removeAccountDir,
} from "./accounts";
import { runPromise } from "./daemon-runtime";
import { inFleetQueue } from "./fleet";
import { forgetAccount } from "./login";

/**
 * The one-time move of this machine's own Claude Code login (`~/.claude`)
 * into a CawCo account's dir, so that login keeps working in CawCo without a
 * second `claude auth login`. A move, never a copy: Claude Code rotates the
 * refresh token on every refresh, so two copies of one login sign each other
 * out. The credential stays in Claude Code's own store on this machine and
 * passes through nothing but this agent and the store's own tool; it is
 * never logged, and never sent to the hub.
 *
 * Where Claude Code keeps a login, as the machine's own `claude` reads and
 * writes it (CawCo bundles none: it runs the one on PATH, auth.ts
 * `claudeExecutable`; read off the 2.1.289 build, and the 2.1.288 and
 * 2.1.301 builds carry the same store names):
 * - macOS: a Keychain generic password, account {@link keychainUser},
 *   service `Claude Code-credentials` for the default dir and
 *   {@link keychainService} for a `CLAUDE_CONFIG_DIR`; its plaintext
 *   fallback is `<dir>/.credentials.json`
 *   (https://github.com/musistudio/claude-code-router/issues/1601).
 * - Linux: `<dir>/.credentials.json` only (its backend there is
 *   `plaintext`, "the credentials file").
 * - Either: who the login is, `oauthAccount`, in `~/.claude.json` for the
 *   default dir and `<dir>/.claude.json` for a `CLAUDE_CONFIG_DIR`. Identity,
 *   not a secret; it moves with the credential.
 *
 * The order is the protection: write the account dir's copy, ask the
 * account dir's Claude Code who it is signed in as, and delete the original
 * only once it answers as the same identity. Any failure before that removes
 * what was written and leaves the original as it was.
 */

/** `errSecItemNotFound`, as `security` exits for a missing item. */
const SEC_ITEM_NOT_FOUND = 44;

const log = (line: string): void => {
  console.log(`[move-login] ${line}`);
};

/**
 * A dir's sign-in by its own `claude auth status`. Throws with the sentence
 * when it was not read (no answer in time, or an answer with no sign-in in
 * it): that is not "not signed in", and the move refuses on it.
 */
const signinIn = async (
  env: Record<string, string | undefined>,
  dir: string
): Promise<{
  loggedIn: boolean;
  authMethod?: string;
  identity?: AccountIdentity;
}> => {
  const status = await authStatusIn(env, dir);
  switch (status.kind) {
    case "unread":
    case "locked":
      throw new Error(status.why);
    case "signin":
      return status;
    default:
      unhandled("status", status);
  }
};

/**
 * Who the machine's own `~/.claude` is signed in as, by its `claude auth
 * status`. Throws when its sign-in was not read ({@link signinIn}): no
 * answer is not "not signed in".
 */
export const readHomeLogin = async (): Promise<HomeLogin> => {
  const status = await signinIn(bareEnv(), claudeHome());
  const kind = kindOf(status.authMethod);
  return {
    loggedIn: status.loggedIn,
    ...(status.identity ? { identity: status.identity } : {}),
    ...(kind ? { kind } : {}),
  };
};

/** One of Claude Code's credential stores, as the move uses it. */
interface Store {
  /** Whether the account dir already holds one here. */
  heldBy: (account: string) => Promise<boolean>;
  /** Claude Code's own name for it. */
  name: string;
  /** An account dir's credential; undefined when this store has none for it. */
  read: (account: string) => Promise<string | undefined>;
  /** The default dir's credential; undefined when this store has none. */
  readHome: () => Promise<string | undefined>;
  remove: (account: string) => Promise<void>;
  removeHome: () => Promise<void>;
  write: (account: string, secret: string) => Promise<void>;
}

/** How long one `security` run may take to answer. */
const SECURITY_MS = 20_000;

/** A `security` run that gave no answer within {@link SECURITY_MS}, or did not start. */
class SecurityUnanswered extends Schema.TaggedError<SecurityUnanswered>()(
  "SecurityUnanswered",
  { message: Schema.String }
) {}

/**
 * Runs `security`, its output read and never logged, held while it is read
 * and killed when the read is let go. Fails when it gave no answer within
 * {@link SECURITY_MS}: the keychain's word was not read, and the move
 * refuses on it.
 */
const securityRun = Effect.fn("securityRun")(function* (
  args: string[],
  input?: string
) {
  return yield* boundedRead(
    SECURITY_MS,
    Effect.gen(function* () {
      const child = yield* heldChild(
        () =>
          Bun.spawn(["security", ...args], {
            env: hostEnvironment(),
            stdin: input === undefined ? "ignore" : "pipe",
            stdout: "pipe",
            stderr: "ignore",
          }),
        (cause) =>
          new SecurityUnanswered({
            message: cause instanceof Error ? cause.message : String(cause),
          })
      );
      return yield* Effect.promise(async () => {
        if (input !== undefined && child.stdin) {
          child.stdin.write(input);
          await child.stdin.end();
        }
        const [stdout, code] = await Promise.all([
          new Response(child.stdout).text(),
          child.exited,
        ]);
        return { code, stdout };
      });
    }).pipe(Effect.scoped)
  ).pipe(
    Effect.catchTag("Unanswered", () =>
      Effect.fail(
        new SecurityUnanswered({
          message: `The keychain's \`security ${args[0]}\` did not answer within ${SECURITY_MS / 1000} s; nothing was read from it.`,
        })
      )
    )
  );
});

/** The promise edge of {@link securityRun}. */
const security = (
  args: string[],
  input?: string
): Promise<{ code: number; stdout: string }> =>
  runPromise(securityRun(args, input));

const findItem = async (service: string): Promise<string | undefined> => {
  const read = await security([
    "find-generic-password",
    "-a",
    keychainUser(),
    "-w",
    "-s",
    service,
  ]);
  if (read.code === SEC_ITEM_NOT_FOUND) {
    return undefined;
  }
  if (read.code !== 0) {
    throw new Error(
      `The Keychain refused the read of ${service} (security exited ${read.code}).`
    );
  }
  return read.stdout.trim() || undefined;
};

const deleteItem = async (service: string): Promise<void> => {
  const gone = await security([
    "delete-generic-password",
    "-a",
    keychainUser(),
    "-s",
    service,
  ]);
  if (gone.code !== 0 && gone.code !== SEC_ITEM_NOT_FOUND) {
    throw new Error(
      `The Keychain refused to delete ${service} (security exited ${gone.code}).`
    );
  }
};

/**
 * The macOS Keychain. Written the way Claude Code writes it: one
 * `add-generic-password -U -a "<user>" -s "<service>" -X "<hex>"` line on
 * `security -i`'s stdin, so the secret is never on a command line.
 */
const keychain: Store = {
  name: "the macOS Keychain",
  read: (account) => findItem(keychainService(account)),
  readHome: () => findItem(HOME_SERVICE),
  heldBy: async (account) =>
    (await findItem(keychainService(account))) !== undefined,
  write: async (account, secret) => {
    const hex = Buffer.from(secret, "utf-8").toString("hex");
    const added = await security(
      ["-i"],
      `add-generic-password -U -a "${keychainUser()}" -s "${keychainService(account)}" -X "${hex}"\n`
    );
    if (added.code !== 0) {
      throw new Error(
        `The Keychain refused the write (security exited ${added.code}).`
      );
    }
  },
  remove: (account) => deleteItem(keychainService(account)),
  removeHome: () => deleteItem(HOME_SERVICE),
};

const readText = async (path: string): Promise<string | undefined> => {
  try {
    const text = await readFile(path, "utf8");
    return text.trim() ? text : undefined;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
};

/** `<dir>/.credentials.json`, owner-only, as Claude Code keeps it. */
const credentialsFile: Store = {
  name: "the credentials file",
  read: (account) =>
    readText(join(accountConfigDir(account), CLAUDE_CREDENTIALS)),
  readHome: () => readText(join(claudeHome(), CLAUDE_CREDENTIALS)),
  heldBy: async (account) =>
    (await readText(join(accountConfigDir(account), CLAUDE_CREDENTIALS))) !==
    undefined,
  write: async (account, secret) => {
    await writeStateFile(
      join(accountConfigDir(account), CLAUDE_CREDENTIALS),
      secret,
      {
        mode: 0o600,
      }
    );
  },
  remove: (account) =>
    rm(join(accountConfigDir(account), CLAUDE_CREDENTIALS), { force: true }),
  removeHome: () => rm(join(claudeHome(), CLAUDE_CREDENTIALS), { force: true }),
};

/** Claude Code's stores on this platform, in the order it reads them. */
const loginStores = (): Store[] =>
  platform() === "darwin" ? [keychain, credentialsFile] : [credentialsFile];

/**
 * The login Claude Code keeps for an account's dir, as the first store that
 * holds one has it (the JSON Claude Code wrote, `claudeAiOauth` in it);
 * undefined when none does. Read, never written: Claude Code alone renews
 * it. For one request (usage/anthropic.ts) and never logged.
 */
export const accountLogin = async (
  account: string
): Promise<string | undefined> => {
  for (const store of loginStores()) {
    const secret = await store.read(account);
    if (secret) {
      return secret;
    }
  }
  return undefined;
};

/** The store the default dir's login is in, and the login itself. */
const homeCredential = async (): Promise<{ secret: string; store: Store }> => {
  const stores = loginStores();
  for (const store of stores) {
    const secret = await store.readHome();
    if (secret) {
      return { secret, store };
    }
  }
  throw new Error(
    `Claude Code reports ${claudeHome()} signed in, but its login is in none of ${stores.map((one) => one.name).join(" or ")}; nothing was moved.`
  );
};

type Json = Record<string, unknown>;

const readJson = async (path: string): Promise<Json | undefined> => {
  const text = await readText(path);
  return text === undefined
    ? undefined
    : z.record(z.string(), z.unknown()).parse(JSON.parse(text));
};

/** Writes `oauthAccount` into (or, undefined, out of) one `.claude.json`. */
const putOauthAccount = async (
  path: string,
  oauthAccount: unknown
): Promise<void> => {
  const { oauthAccount: _was, ...rest } = (await readJson(path)) ?? {};
  await writeStateFile(
    path,
    JSON.stringify(
      oauthAccount === undefined ? rest : { ...rest, oauthAccount },
      null,
      2
    )
  );
};

/**
 * Who the account's dir answers as now, by its own `claude auth status`;
 * throws when Claude Code gives no answer, so a move never writes over a dir
 * whose sign-in it could not read.
 */
const accountAnswersAs = async (
  account: string
): Promise<AccountIdentity | undefined> => {
  const status = await signinIn(
    { ...bareEnv(), ...accountEnv(account) },
    accountConfigDir(account)
  );
  return status.loggedIn ? status.identity : undefined;
};

/** What the move takes from `~/.claude`, read and checked before anything is written. */
interface Taken {
  oauthAccount: unknown;
  secret: string;
  store: Store;
}

/**
 * Reads what the move takes, refusing first: `~/.claude` must still be
 * signed in as `expected` (what the hub matched the account by), and the
 * account's dir must hold no login of its own yet.
 */
const take = async (
  account: string,
  expected: AccountIdentity
): Promise<Taken> => {
  const home = await readHomeLogin();
  if (!(home.loggedIn && home.identity)) {
    throw new Error(
      "Claude Code on this machine is not signed in; there is nothing to move."
    );
  }
  if (!sameIdentity(home.identity, expected)) {
    throw new Error(
      `Claude Code on this machine is signed in as ${home.identity.email} now, not ${expected.email}; nothing was moved.`
    );
  }
  await linkUserLayer(account);
  if (await accountAnswersAs(account)) {
    throw new Error(
      "The account's dir on this machine is already signed in; nothing was moved."
    );
  }
  const { secret, store } = await homeCredential();
  if (await store.heldBy(account)) {
    throw new Error(
      `The account's dir already holds a login in ${store.name}; nothing was moved.`
    );
  }
  const oauthAccount = (await readJson(claudeHomeJson()))?.oauthAccount;
  if (oauthAccount === undefined) {
    throw new Error(
      `${claudeHomeJson()} names no oauthAccount for the login; nothing was moved.`
    );
  }
  return { oauthAccount, secret, store };
};

/** The account dir's `.claude.json` as it was, byte for byte; undefined when it had none. */
const priorOf = async (path: string): Promise<Buffer | undefined> =>
  (await lstat(path).then(
    () => true,
    () => false
  ))
    ? await readFile(path)
    : undefined;

const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The move this agent runs now, if one runs: a launch on the login waits for it. */
let moving: Promise<unknown> | undefined;
/** The accounts this agent has moved `~/.claude`'s login into. */
const movedInto = new Set<string>();

/**
 * Where a session launched on `~/.claude`'s login while it moves into
 * `account` runs: once any move this agent runs now is over, in the
 * account's dir when the login has moved there, else on the login where it
 * still is. A launch never reads the credential while it is moving.
 */
export const homeLoginMovedInto = async (account: string): Promise<boolean> => {
  await moving?.catch(() => undefined);
  return movedInto.has(account);
};

/**
 * Moves `~/.claude`'s login into `account`'s dir, the original deleted only
 * once the dir answers as `expected`; any failure before that removes what
 * was written and leaves the original as it was.
 */
export const moveHomeLogin = (
  account: string,
  expected: AccountIdentity
): Promise<HomeLoginMoved> => {
  const move = moveOnce(account, expected).then((moved) => {
    movedInto.add(account);
    return moved;
  });
  moving = move;
  return move;
};

/**
 * A move already made: `~/.claude` signed out, the account's dir answering
 * as `expected` from a store of its own. A hub that stopped while the move
 * ran asks for it again, and is answered as if it had just run.
 */
const alreadyMoved = async (
  account: string,
  expected: AccountIdentity
): Promise<HomeLoginMoved | undefined> => {
  if ((await readHomeLogin()).loggedIn) {
    return undefined;
  }
  const answered = await accountAnswersAs(account);
  if (!(answered && sameIdentity(answered, expected))) {
    return undefined;
  }
  const stores = loginStores();
  for (const store of stores) {
    if (await store.heldBy(account)) {
      log(`already moved: ${account}'s dir answers as ${answered.email}`);
      return { store: store.name };
    }
  }
  return undefined;
};

const moveOnce = (
  account: string,
  expected: AccountIdentity
): Promise<HomeLoginMoved> =>
  inFleetQueue(async () => {
    const moved = await alreadyMoved(account, expected);
    if (moved) {
      return moved;
    }
    const { oauthAccount, secret, store } = await take(account, expected);
    const accountJson = accountClaudeJson(account);
    const prior = await priorOf(accountJson);

    log(`writing the login into ${account}'s dir in ${store.name}`);
    const undo = async (why: string): Promise<never> => {
      await store.remove(account);
      if (prior) {
        await writeStateFile(accountJson, prior);
      } else {
        await rm(accountJson, { force: true });
      }
      log(`not moved, the account's copy removed: ${why}`);
      throw new Error(
        `${why} Nothing was moved; Claude Code's own login on this machine is as it was.`
      );
    };
    try {
      await store.write(account, secret);
      await putOauthAccount(accountJson, oauthAccount);
    } catch (error) {
      return undo(`Writing the account's copy failed: ${said(error)}.`);
    }
    const answered = await accountAnswersAs(account);
    if (!answered) {
      return undo("The account's dir did not answer as signed in.");
    }
    if (!sameIdentity(answered, expected)) {
      return undo(
        `The account's dir answered as ${answered.email}, not ${expected.email}.`
      );
    }
    log(
      `${account}'s dir answers as ${answered.email}; deleting the original from ${store.name}`
    );
    await store.removeHome();
    await putOauthAccount(claudeHomeJson(), undefined);
    log("moved; Claude Code's own login on this machine is signed out");
    return { store: store.name };
  });

/**
 * A sign-in made into `from`'s dir came out as `into`, an account that
 * already is `expected` ({@link CONTROL_JOIN_ACCOUNT_LOGIN}). When `into`'s
 * dir is already signed in here as `expected`, `from`'s login is a second
 * grant of the same person: Claude Code signs it out and its dir goes. Else
 * the login moves from `from`'s dir into `into`'s the way the home login
 * moves ({@link moveHomeLogin}): written into `into`'s dir, checked to
 * answer as `expected`, and only then deleted from `from`'s, whose dir then
 * goes; any failure before that removes what was written.
 */
export const joinAccountLogin = (
  from: string,
  into: string,
  expected: AccountIdentity
): Promise<AccountJoinedOn> =>
  inFleetQueue(async () => {
    const signedAs = await accountAnswersAs(from);
    if (!(signedAs && sameIdentity(signedAs, expected))) {
      throw new Error(
        `The sign-in's dir on this machine answers as ${signedAs?.email ?? "nobody"}, not ${expected.email}.`
      );
    }
    const there = await accountAnswersAs(into);
    if (there) {
      if (!sameIdentity(there, expected)) {
        throw new Error(
          `${into}'s dir on this machine is signed in as ${there.email}, not ${expected.email}.`
        );
      }
      await forgetAccount(from, into);
      log(
        `${from} joined ${into}: ${into}'s own login kept, ${from}'s signed out`
      );
      return { outcome: "kept" as const };
    }
    return await moveAccountLogin(from, into, expected, await takeLogin(from));
  });

/** An account dir's login, read from the store Claude Code keeps it in, with its `oauthAccount`. */
const takeLogin = async (account: string): Promise<Taken> => {
  const stores = loginStores();
  for (const store of stores) {
    const secret = await store.read(account);
    if (secret) {
      const oauthAccount = (await readJson(accountClaudeJson(account)))
        ?.oauthAccount;
      if (oauthAccount === undefined) {
        throw new Error(
          `${accountClaudeJson(account)} names no oauthAccount for the login.`
        );
      }
      return { oauthAccount, secret, store };
    }
  }
  throw new Error(
    `${account}'s dir answers as signed in, but its login is in none of ${stores.map((one) => one.name).join(" or ")}.`
  );
};

/** Moves `from`'s login into `into`'s dir, checked to answer as `expected` before `from`'s copy goes. */
const moveAccountLogin = async (
  from: string,
  into: string,
  expected: AccountIdentity,
  { oauthAccount, secret, store }: Taken
): Promise<AccountJoinedOn> => {
  await linkUserLayer(into);
  const intoJson = accountClaudeJson(into);
  const prior = await priorOf(intoJson);
  const undo = async (why: string): Promise<never> => {
    await store.remove(into);
    if (prior) {
      await writeStateFile(intoJson, prior);
    } else {
      await rm(intoJson, { force: true });
    }
    throw new Error(`${why} The login stays in ${from}'s dir.`);
  };
  try {
    await store.write(into, secret);
    await putOauthAccount(intoJson, oauthAccount);
  } catch (error) {
    return undo(`Writing ${into}'s copy failed: ${said(error)}.`);
  }
  const answered = await accountAnswersAs(into);
  if (!(answered && sameIdentity(answered, expected))) {
    return undo(
      `${into}'s dir answered as ${answered?.email ?? "nobody"}, not ${expected.email}.`
    );
  }
  // The login is `into`'s now: `from`'s copy goes without a sign-out,
  // which would end the grant both copies are of.
  await store.remove(from);
  await removeAccountDir(from, into);
  log(
    `${from} joined ${into}: its login is ${into}'s here now, in ${store.name}`
  );
  return { outcome: "moved" as const };
};
