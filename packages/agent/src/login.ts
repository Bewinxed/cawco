import { rmSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type AccountIdentity,
  type AccountKind,
  type AccountSigninAnswer,
  type AccountSigninResult,
  sameIdentity,
} from "@cawco/core/accounts";
import { QUIET_MS } from "@cawco/core/bounded";
import { failureOf } from "@cawco/core/detach";
import { boundedRead, boundedWhileLive } from "@cawco/core/effect/bounded";
import { isLoopbackHost } from "@cawco/core/hub-listens";
import {
  accountConfigDir,
  accountIds,
  accountsRoot,
} from "@cawco/core/paths/claude";
import {
  bootId,
  ProcessMarkerSchema,
  processStart,
} from "@cawco/core/process-identity";
import {
  identifiedPid,
  isSignalRefused,
  signal as signalPid,
} from "@cawco/core/signal";
import {
  isDamagedRecord,
  readRecordSync,
  writeStateFile,
} from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { accountsWords } from "@cawco/core/words/accounts";
import { configurePage } from "@cawco/core/words/configure";
import { cutShort, lastLines as lastLinesOf } from "@cawco/core/words/helpers";
import type { Subprocess } from "bun";
import { Effect, Exit, Schedule, Schema, Scope } from "effect";
import type { z } from "zod";
import {
  accountEnv,
  authStatusIn,
  bareEnv,
  changingSignins,
  heldChild,
  linkUserLayer,
  personSignedInBy,
  probeAccount,
  removeAccountDir,
} from "./accounts";
import { ClaudeRefused, claudeToStart } from "./claude-version";
import { runFork, runPromise, runSyncExit, thrownOf } from "./daemon-runtime";
import { fromPromise } from "./rejected";

/**
 * Signing an account in on a machine from the dashboard, over the tunnel, in
 * that account's own config dir (`~/.cawco/accounts/<id>/claude`).
 *
 * The sign-in is Claude Code's own: the daemon runs the unmodified
 * `claude auth login` under a pseudo-terminal, hands the authorize link it
 * prints to the reader, and types the code they paste back into it. Its
 * screen is read for that link alone ({@link AUTHORIZE}), and whether it
 * signed in comes from its `claude auth status` afterwards. The CLI
 * exchanges the code and stores the login where it always does — the macOS
 * keychain, or `.credentials.json` in its config directory when the keychain
 * refuses the write (a daemon outside the GUI session, a locked keychain) and
 * on Linux. Nothing here ever holds a token: Anthropic's terms require sign-in
 * to complete through Anthropic's own flow, and a credential that never leaves
 * its machine's store cannot be clobbered by a copy of itself.
 */

/**
 * Where Claude Code's sign-in authorises, origin and path, as its `auth
 * login` prints them in a pty: a subscription's (`https://claude.ai/...`
 * from 2.1.345, `https://claude.com/cai/...` before it) and a Console
 * account's (`--console`). Nothing of the screen but a link to one of these
 * is read: not its prompt's words, not any other link on it. When Claude
 * Code moves them, the sign-in stops and shows its screen ({@link noLink}).
 */
const AUTHORIZE = new Set([
  "https://claude.ai/oauth/authorize",
  "https://claude.com/cai/oauth/authorize",
  "https://platform.claude.com/oauth/authorize",
]);

/**
 * Each whole link on the screen: one a space or a line's end follows, so a
 * link still arriving is never read cut short.
 */
const LINKS = /https:\/\/\S+(?=\s)/gu;

/**
 * A sign-in in flight: one per config dir, since each `claude auth login`
 * mints its own PKCE challenge and only the process that printed a link can
 * redeem that link's code.
 */
interface SignIn extends TerminalRun {
  /** Everything the CLI has printed, ANSI and all. */
  output: string;
  /** What the sign-in holds, its terminal and its CLI: closing it ends both. */
  readonly scope: Scope.Closeable;
  /** Where its output stood once its link was shown: what it says after is of how it went. */
  shownAt: number;
  readonly terminal: Bun.Terminal;
}

/** The sign-ins in flight, by account id. */
const inFlight = new Map<string, SignIn>();

export interface LoginChallenge {
  /**
   * Where a browser on this machine authorises, ending on the CLI's own
   * listener here (`redirect_uri` `http://localhost:<port>/callback`), so no
   * code is copied: the link Claude Code opens itself. Absent when it asked
   * for no browser.
   */
  here?: string;
  /** Where the reader authorises. Opened in *their* browser, not on the machine. */
  url: string;
}

/**
 * The browser a sign-in is given (`BROWSER`): it opens nothing, and keeps
 * the link Claude Code asked it to open, whole or not at all, beside itself
 * for {@link hereLink} to read. In the account's folder, since a system's
 * temporary folder may refuse to run a file.
 */
// biome-ignore lint/plugin/no-system-path: the first line of a script Claude Code runs: every OS CawCo runs on has its POSIX shell at /bin/sh, NixOS too.
const BROWSER = `#!/bin/sh
printf '%s' "$1" > "$0.new" && mv -f "$0.new" "$0.link"
`;
const browserFile = (account: string): string =>
  join(accountsRoot(), account, "login.browser");

/** How often the link's file is looked for, and for how long: Claude Code opens its browser within 5 ms of printing its link (2.1.345, measured). Our call. */
const LINK_POLL_MS = 25;
const LINK_WAIT_MS = 1000;

/** The link the sign-in opened its browser at, when it comes back to this machine; undefined when it opened none in {@link LINK_WAIT_MS}. */
const hereLink = async (account: string): Promise<string | undefined> => {
  const link = await runPromise(
    fromPromise(() => readFile(`${browserFile(account)}.link`, "utf8")).pipe(
      Effect.retry(Schedule.spaced(LINK_POLL_MS)),
      Effect.timeoutOption(LINK_WAIT_MS),
      Effect.map((read) => (read._tag === "Some" ? read.value : undefined))
    )
  );
  const url = link === undefined ? null : URL.parse(link);
  const back = URL.parse(url?.searchParams.get("redirect_uri") ?? "");
  return url &&
    AUTHORIZE.has(`${url.origin}${url.pathname}`) &&
    back?.protocol === "http:" &&
    isLoopbackHost(back.hostname)
    ? url.href
    : undefined;
};

/** Ends the sign-in: its scope closed, the CLI killed and its terminal closed. */
const end = (signIn: SignIn) => {
  runFork(Scope.close(signIn.scope, Exit.void));
};

/**
 * Ends every sign-in still waiting for a code, synchronously, for the
 * daemon's exit: the CLI outlives the daemon's terminal otherwise, and a
 * daemon started again knows nothing of it, so nothing could ever end it.
 */
export const endSignIns = (): void => {
  for (const [account, signIn] of inFlight) {
    end(signIn);
    rmSync(markerFile(account), { force: true });
  }
  inFlight.clear();
};

/**
 * An account's waiting `claude auth login`, named on disk beside its config
 * dir (`~/.cawco/accounts/<id>/login.pid`): its pid, start time and boot. A
 * daemon that was killed or crashed ends no login; the next one to start
 * reads these and ends each that is still the same process.
 */
const LoginMarkerSchema = ProcessMarkerSchema.required({ pid: true });
type LoginMarker = z.infer<typeof LoginMarkerSchema>;

const markerFile = (account: string): string =>
  join(accountsRoot(), account, "login.pid");

const readMarker = (account: string): LoginMarker | undefined =>
  readRecordSync(markerFile(account), LoginMarkerSchema);

const markLogin = async (account: string, pid: number): Promise<void> => {
  const [procStart, boot] = await Promise.all([processStart(pid), bootId()]);
  const marker: LoginMarker = {
    pid,
    ...(procStart ? { procStart } : {}),
    ...(boot ? { bootId: boot } : {}),
  };
  await writeStateFile(markerFile(account), JSON.stringify(marker));
};

/** Drops the marker while it still names `pid`: a newer login's stays. */
const unmarkLogin = (account: string, pid: number): void => {
  let marked: number | undefined;
  try {
    marked = readMarker(account)?.pid;
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
    console.warn(`[login] ${error.message}: left for the next start to drop`);
    return;
  }
  if (marked === pid) {
    rmSync(markerFile(account), { force: true });
  }
};

/**
 * At daemon start: ends every account login an earlier daemon left waiting
 * (its marker names a live process with the same start time), and drops
 * every marker.
 */
export const endOrphanedSignIns = Effect.fn("endOrphanedSignIns")(function* () {
  for (const account of accountIds()) {
    let marker: LoginMarker | undefined;
    try {
      marker = readMarker(account);
    } catch (error) {
      if (!isDamagedRecord(error)) {
        throw error;
      }
      // It names no process to end: said, and dropped as every marker is.
      yield* Effect.logWarning(
        `[login] ${error.message}: the sign-in it marked is not ended, and the marker is removed`
      );
      rmSync(markerFile(account), { force: true });
      continue;
    }
    if (!marker) {
      continue;
    }
    const named = marker;
    const live = yield* fromPromise(() =>
      identifiedPid(named).catch((error: unknown) => {
        if (!isSignalRefused(error)) {
          throw error;
        }
        // It names no process CawCo may signal: said, and dropped as every marker is.
        console.warn(
          `[login] ${markerFile(account)}: ${error.message}; the sign-in it marked is not ended, and the marker is removed`
        );
      })
    );
    // Gone between the check and the signal, it has nothing left to end.
    if (live !== undefined && signalPid(live, "SIGTERM") === "denied") {
      return yield* Effect.fail(
        new Error(
          `[login] the sign-in ${markerFile(account)} marks, pid ${live}, is not this user's to end`
        )
      );
    }
    rmSync(markerFile(account), { force: true });
  }
});

/** What the CLI printed since `from`, as the text a terminal would show. */
const said = (signIn: SignIn, from = 0) =>
  Bun.stripANSI(signIn.output.slice(from)).trim();

/** The distinct authorize links ({@link AUTHORIZE}) on the screen. */
const authorizeLinks = (signIn: SignIn): string[] => {
  const found = new Set<string>();
  for (const [link] of Bun.stripANSI(signIn.output).matchAll(LINKS)) {
    const url = URL.parse(link);
    // The request rides in the query: before 2.1.345 its PKCE parameters
    // each in the open, from 2.1.345 one opaque token standing for them.
    if (
      url &&
      AUTHORIZE.has(`${url.origin}${url.pathname}`) &&
      url.search.length > 1
    ) {
      found.add(link);
    }
  }
  return [...found];
};

/** How many of the screen's last lines a stop shows, and how much of each. */
const SCREEN_LINES = 6;
const SCREEN_LINE_CHARS = 240;

/** A pty's line ends: `\r\n`, and `\r\r\n` where it adds its own `\r`. */
const LINE_BREAKS = /[\r\n]+/u;

/** The CLI's last lines since `from`, ANSI stripped, for a stop to show. */
const lastLines = (signIn: SignIn, from = 0): string => {
  const lines = said(signIn, from)
    .split(LINE_BREAKS)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => cutShort(line, SCREEN_LINE_CHARS));
  return lines.length > 0
    ? lastLinesOf(lines, SCREEN_LINES, "\n")
    : "(nothing)";
};

/** Whether the CLI has ended, by its exit or a signal. */
const ended = (signIn: SignIn): boolean =>
  signIn.child.exitCode !== null || signIn.child.signalCode !== null;

/** Why a sign-in stopped before handing out a link, and the screen it stopped on. */
const noLink = (
  signIn: SignIn,
  why: "timeout" | "ended" | "several"
): string => {
  const what = {
    timeout: `Claude Code on this machine said nothing for ${secondsOf(QUIET_MS)} s before it showed its sign-in link, so the sign-in stopped.`,
    ended:
      "Claude Code's sign-in on this machine ended before it showed its sign-in link.",
    several:
      "Claude Code on this machine showed more than one sign-in link, so the sign-in stopped rather than pick one.",
  }[why];
  return `${what} Nothing was signed in or out. If Claude Code there is out of date, update it from its row in ${configurePage("cli-tools")}, then open the sign-in link again. Its screen said:\n${lastLines(signIn)}`;
};

/** A CLI run under a pseudo-terminal, as a sign-in reads it (this file's, tool-signin.ts's). */
export interface TerminalRun {
  readonly child: Subprocess;
  /** Called on every chunk of output, while something is waiting on it. */
  heard?: () => void;
}

/**
 * Answered true once `done` holds, answered with `done()` once the CLI
 * exits; `quiet` when neither happened and the CLI printed nothing for a
 * quiet spell (core bounded.ts `QUIET_MS`).
 */
export const heardUntil = (
  run: TerminalRun,
  done: () => boolean
): Effect.Effect<boolean | "quiet"> =>
  boundedWhileLive((heard) =>
    Effect.callback<boolean>((resume) => {
      run.heard = () => {
        heard();
        if (done()) {
          resume(Effect.succeed(true));
        }
      };
      // Bun's `exited` settles with the exit and never rejects.
      run.child.exited.then(() => resume(Effect.sync(done)));
      if (done()) {
        resume(Effect.succeed(true));
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          run.heard = undefined;
        })
      )
    )
  ).pipe(Effect.catchTag("Unanswered", () => Effect.succeed("quiet" as const)));

/** The promise edge of {@link heardUntil}. */
const until = (
  signIn: SignIn,
  done: () => boolean
): Promise<boolean | "quiet"> => runPromise(heardUntil(signIn, done));

/**
 * A CLI's terminal and the CLI itself, opened in `scope`, which ends both
 * when it closes (the CLI killed first); `output` hears what it prints.
 * What did open is closed when the CLI does not start, and its error
 * thrown.
 */
export const openInTerminal = (
  scope: Scope.Closeable,
  spawn: (terminal: Bun.Terminal) => Subprocess,
  output: (bytes: Uint8Array) => void
): { child: Subprocess; terminal: Bun.Terminal } => {
  const opened = runSyncExit(
    Effect.gen(function* () {
      const terminal = yield* Effect.acquireRelease(
        Effect.sync(
          () =>
            new Bun.Terminal({
              // Wide enough that the link is never wrapped across lines.
              cols: 4096,
              data(_terminal, bytes) {
                output(bytes);
              },
            })
        ),
        (made) => Effect.sync(() => made.close())
      );
      const child = yield* Effect.acquireRelease(
        Effect.try({ try: () => spawn(terminal), catch: (error) => error }),
        (started) => Effect.sync(() => started.kill())
      );
      return { child, terminal };
    }).pipe(Scope.provide(scope))
  );
  if (Exit.isFailure(opened)) {
    runFork(Scope.close(scope, opened));
    throw thrownOf(opened.cause);
  }
  return opened.value;
};

/**
 * Starts `claude auth login` in an account's config dir and hands back the
 * link it prints. A Console account signs in with `--console`; a
 * subscription with the CLI's default.
 */
const beginSignIn = async (
  account: string,
  kind: AccountKind
): Promise<LoginChallenge> => {
  const previous = inFlight.get(account);
  if (previous) {
    end(previous);
    inFlight.delete(account);
  }
  const executable = await claudeToStart();
  const browser = browserFile(account);
  await rm(`${browser}.link`, { force: true });
  await writeStateFile(browser, BROWSER, { mode: 0o700 });
  const decoder = new TextDecoder();
  let signIn: SignIn | undefined;
  const scope = Scope.makeUnsafe();
  const { child, terminal } = openInTerminal(
    scope,
    (opened) =>
      Bun.spawn(
        [
          executable,
          "auth",
          "login",
          ...(kind === "console" ? ["--console"] : []),
        ],
        {
          // The link is the page's to open, in the reader's browser.
          env: { ...bareEnv(), ...accountEnv(account), BROWSER: browser },
          terminal: opened,
        }
      ),
    (bytes) => {
      if (signIn) {
        signIn.output += decoder.decode(bytes, { stream: true });
        signIn.heard?.();
      }
    }
  );
  signIn = { child, terminal, scope, output: "", shownAt: 0 };
  inFlight.set(account, signIn);
  const current = signIn;
  const { pid } = current.child;
  await markLogin(account, pid);
  // Let go: the marker goes once the CLI ends, however that comes.
  runFork(
    Effect.promise(() => current.child.exited).pipe(
      Effect.andThen(Effect.sync(() => unmarkLogin(account, pid))),
      Effect.catchCause((cause) =>
        Effect.logWarning(
          `[login] ${account}'s sign-in marker: ${failureOf(thrownOf(cause))}`
        )
      )
    )
  );

  // Ready once its authorize link is on the screen, whatever its prompt says.
  const shown = await until(current, () => authorizeLinks(current).length > 0);
  const links = authorizeLinks(current);
  let failure: string | undefined;
  if (shown === "quiet") {
    failure = noLink(current, "timeout");
  } else if (ended(current)) {
    // A link printed by a CLI that then ended is one no process can redeem.
    failure = noLink(current, "ended");
  } else if (links.length > 1) {
    failure = noLink(current, "several");
  }
  const [url] = links;
  if (failure !== undefined || !url) {
    end(current);
    if (inFlight.get(account) === current) {
      inFlight.delete(account);
    }
    throw new Error(failure ?? noLink(current, "ended"));
  }
  const here = await hereLink(account);
  current.shownAt = current.output.length;
  return { url, ...(here ? { here } : {}) };
};

/**
 * Types the code the reader pasted into the dir's waiting `claude auth
 * login`, and waits for it to exchange the code and store the login.
 */
const finishSignIn = async (account: string, code: string): Promise<void> => {
  const trimmed = code.trim();
  if (!trimmed) {
    throw new Error("Paste the code from the authorisation page.");
  }
  const signIn = inFlight.get(account);
  if (!signIn || signIn.child.exitCode !== null) {
    throw new Error(
      "That code belongs to a login this machine didn't start or already used. Open the authorisation page again."
    );
  }
  // The page's code is whole as `code#state`. Claude Code answers anything
  // short of it by asking again and waiting on, never exiting (its `auth
  // login` line handler: "Invalid code. Please make sure the full code was
  // copied."), so it is refused here at once, and the login waits on for
  // the whole code.
  const [authorization, state] = trimmed.split("#");
  if (!(authorization && state)) {
    throw new Error(accountsWords.signin.notWhole);
  }
  // Used or refused, the sign-in is spent either way.
  inFlight.delete(account);

  const from = signIn.output.length;
  signIn.terminal.write(`${trimmed}\r`);
  const exited = await until(signIn, () => signIn.child.exitCode !== null);
  // The terminal echoed the code back: shown as what it was, never itself.
  const screen = `Open the sign-in link again for a new code. Its screen said:\n${lastLines(signIn, from).replaceAll(trimmed, "(the pasted code)")}`;
  if (exited === "quiet") {
    end(signIn);
    throw new Error(
      `Claude Code on this machine said nothing for ${secondsOf(QUIET_MS)} s before it finished signing in, so the sign-in stopped. ${screen}`
    );
  }
  await signedInBy(account, signIn, screen);
};

/** The account's sign-in ended by itself: refused with its `screen` unless it left the account's dir signed in. */
const signedInBy = async (
  account: string,
  signIn: SignIn,
  screen: string
): Promise<void> => {
  const { exitCode } = signIn.child;
  end(signIn);
  if (exitCode !== 0) {
    throw new Error(
      `Claude Code's sign-in on this machine ended without signing in (exit ${exitCode}). ${screen}`
    );
  }
  // Signed in is what the dir's `claude auth status` says, not the screen.
  const dir = accountConfigDir(account);
  const status = await authStatusIn(
    { ...bareEnv(), ...accountEnv(account) },
    dir
  );
  switch (status.kind) {
    case "signin":
      if (!status.loggedIn) {
        throw new Error(
          `Claude Code's sign-in on this machine finished, but \`claude auth status\` says it isn't signed in. ${screen}`
        );
      }
      return;
    case "unread":
    case "locked":
      throw new Error(status.why);
    default:
      unhandled("status", status);
  }
};

/**
 * Starts an account's sign-in in its own config dir, with the fleet's user
 * layer linked in first so the dir is a whole Claude Code home from its first
 * session.
 */
export const beginAccountLogin = async (
  account: string,
  kind: AccountKind
): Promise<LoginChallenge> => {
  await linkUserLayer(account);
  return beginSignIn(account, kind);
};

/**
 * Runs `claude auth logout` in an account's dir: Claude Code signs it out
 * itself. With no Claude Code here there is nothing to sign out with; one
 * the version gate refuses is refused ({@link claudeToStart}).
 */
const logout = async (account: string): Promise<void> => {
  let executable: string;
  try {
    executable = await claudeToStart();
  } catch (error) {
    if (error instanceof ClaudeRefused && error.reason === "not-installed") {
      return;
    }
    throw error;
  }
  // The promise edge of {@link signOut}.
  await runPromise(signOut(executable, account));
};

/** `claude auth logout` that did not sign out: its own words, or none. */
class LogoutFailed extends Schema.TaggedError<LogoutFailed>()("LogoutFailed", {
  message: Schema.String,
}) {}

/** `claude auth logout` in the account's dir, within {@link LOGOUT_MS}: held for the read, killed when it is let go. */
const signOut = Effect.fn("signOut")(function* (
  executable: string,
  account: string
) {
  yield* boundedRead(
    LOGOUT_MS,
    Effect.gen(function* () {
      const child = yield* heldChild(
        () =>
          Bun.spawn([executable, "auth", "logout"], {
            env: { ...bareEnv(), ...accountEnv(account) },
            stdin: "ignore",
            stdout: "ignore",
            stderr: "pipe",
          }),
        (cause) =>
          new LogoutFailed({
            message: cause instanceof Error ? cause.message : String(cause),
          })
      );
      if ((yield* Effect.promise(() => child.exited)) !== 0) {
        const why = Bun.stripANSI(
          yield* Effect.promise(() => new Response(child.stderr).text())
        ).trim();
        return yield* new LogoutFailed({
          message: why || "`claude auth logout` did not finish.",
        });
      }
    }).pipe(Effect.scoped)
  ).pipe(
    Effect.catchTag("Unanswered", () =>
      Effect.fail(
        new LogoutFailed({
          message: `\`claude auth logout\` did not answer within ${LOGOUT_MS / 1000} s; whether the account signed out is not known.`,
        })
      )
    )
  );
});

/** How long `claude auth logout` may take to answer. */
const LOGOUT_MS = 30_000;

/**
 * Finishes an account's sign-in, by the code the reader pasted or, with
 * none, by their approval in a browser on this machine
 * ({@link LoginChallenge.here}): waited for up to a minute, `pending` while
 * it has not come. Then asks the dir's Claude Code who it is signed in as.
 * One that answers as someone other than the account already is
 * (`expected`) is signed straight out again: the dir is that account's and
 * nobody else's. Only the finishing is a change the machine's reports wait
 * out (`changingSignins`), never the wait on the person.
 */
export const completeAccountLogin = async (
  code: string | null,
  account: string,
  expected: AccountIdentity | null
): Promise<AccountSigninAnswer> => {
  if (code !== null) {
    return changingSignins(
      finishSignIn(account, code).then(() => signedInAs(account, expected))
    );
  }
  const signIn = inFlight.get(account);
  if (!signIn) {
    throw new Error(
      "That sign-in isn't waiting on this machine any more. Open the sign-in link again."
    );
  }
  // The promise edge of the wait on the person: a minute, then "still waiting".
  const over = await runPromise(
    Effect.promise(() => signIn.child.exited).pipe(
      Effect.timeoutOption(COMPLETE_WAIT_MS)
    )
  );
  // Still waiting; or ended by the one begun after it, which now waits.
  if (
    over._tag === "None" ||
    (inFlight.has(account) && inFlight.get(account) !== signIn)
  ) {
    return { state: "pending" };
  }
  inFlight.delete(account);
  return changingSignins(
    signedInBy(
      account,
      signIn,
      `Open the sign-in link again. Its screen said:\n${lastLines(signIn, signIn.shownAt)}`
    ).then(() => signedInAs(account, expected))
  );
};

/** How long a completion waits on the person's browser before it says the sign-in still waits. */
const COMPLETE_WAIT_MS = 60_000;

/** Who the account's dir signed in as; signed straight out again when that isn't `expected`. */
const signedInAs = async (
  account: string,
  expected: AccountIdentity | null
): Promise<AccountSigninResult> => {
  const probe = await probeAccount(account);
  if (!probe.identity) {
    return { state: "signed-out", probe };
  }
  if (expected && !sameIdentity(expected, probe.identity)) {
    await logout(account);
    return { state: "mismatch", probe };
  }
  return { state: "signed-in", probe };
};

/**
 * Signs an account out of this machine with Claude Code itself, and drops its
 * dir. A `claude auth login` it began there and that still waits for a code
 * is ended first, and gone before the dir is: nothing of the account stays
 * but its sessions, carried into `into`'s dir (an account it joins), else
 * into the dir of a session on no account ({@link removeAccountDir}). A
 * sign-in the person's own Claude Code runs on stays with it ({@link
 * personSignedInBy}).
 */
export const forgetAccount = async (
  account: string,
  into: string | null = null
): Promise<void> => {
  const waiting = inFlight.get(account);
  if (waiting) {
    inFlight.delete(account);
    end(waiting);
    await waiting.child.exited;
  }
  if (!(await personSignedInBy(account))) {
    await logout(account);
  }
  await removeAccountDir(account, into);
};
