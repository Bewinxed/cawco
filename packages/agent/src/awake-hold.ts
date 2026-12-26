/**
 * THE PLATFORM'S HOLD ON IDLE SLEEP, as a child tied to one process's life:
 * the one primitive the agent's live-work hold (awake.ts) and an update's
 * trial (cli binary-apply.ts, the helper that decides it) take. Its argv and
 * the sources for each platform's rule are awake.ts's header.
 */

import { spawn } from "node:child_process";
import { OUTPUT_TAIL_KEPT } from "@cawco/core/output-tail";
import { type Pid, signalGroup, spawnedPid } from "@cawco/core/signal";
import { newTail, saidTail, writeTail } from "@cawco/core/words/helpers";
import { findProgram, systemProgram } from "@cawco/core/workspace-needs";
import { quote } from "@cawco/providers/quote";
import { Effect, Option, Predicate } from "effect";
import { runPromise } from "./daemon-runtime";
import { busctl } from "./short-call";
import { resolveBin, toolEnv } from "./tools";

/** What on this computer would suspend it when idle, as far as the hold on it depends on it. */
export interface Sleepers {
  /** Whether this logind knows block-weak: it has that mode's property from 257 on, the version that added both. */
  blockWeak: boolean;
  /** GNOME in this user's session: its Shell's version ("50.1") and its session manager's bus connection, so another login reads as another. */
  gnome?: { session: string; version: string };
  /** The bus connection of what answers `kde-inhibit --power`: Plasma's PowerDevil. */
  plasma?: string;
}

/** Until something answers: the lock every logind takes, and no desktop. */
export const NO_SLEEPERS: Sleepers = { blockWeak: false };

const GNOME_SHELL = "org.gnome.Shell";
const PLASMA_POWER = "org.freedesktop.PowerManagement.Inhibit";

/** A string this user's bus answers `args` with, or undefined. */
const userBus = async (
  args: readonly string[]
): Promise<string | undefined> => {
  const [said] = (await busctl(["--user", "--auto-start=no", ...args])) ?? [];
  return typeof said === "string" ? said : undefined;
};

/** A question to the bus itself, as busctl's arguments. */
const askBus = (method: string, ...args: string[]): string[] => [
  "call",
  "org.freedesktop.DBus",
  "/org/freedesktop/DBus",
  "org.freedesktop.DBus",
  method,
  ...args,
];

/** The connection that owns `name` on this user's bus. */
const ownerOf = (name: string): Promise<string | undefined> =>
  userBus(askBus("GetNameOwner", "s", name));

const readGnome = async (): Promise<Sleepers["gnome"]> => {
  const [session, version] = await Promise.all([
    ownerOf("org.gnome.SessionManager"),
    userBus([
      "get-property",
      GNOME_SHELL,
      "/org/gnome/Shell",
      GNOME_SHELL,
      "ShellVersion",
    ]),
  ]);
  return session && version ? { session, version } : undefined;
};

/** What the hold depends on, read now. What doesn't answer stays as `last` read it: a slow bus is no logout. */
export const readSleepers = async (last: Sleepers): Promise<Sleepers> => {
  if (process.platform !== "linux") {
    return last;
  }
  const [logind, bus] = await Promise.all([
    busctl([
      "--system",
      "call",
      "org.freedesktop.login1",
      "/org/freedesktop/login1",
      "org.freedesktop.DBus.Properties",
      "GetAll",
      "s",
      "org.freedesktop.login1.Manager",
    ]),
    busctl(["--user", ...askBus("ListNames")]),
  ]);
  const properties = logind?.[0];
  const blockWeak = Predicate.isObject(properties)
    ? "BlockWeakInhibited" in properties
    : last.blockWeak;
  const names = bus?.[0];
  if (!Array.isArray(names)) {
    return { ...last, blockWeak };
  }
  const [gnome, plasma] = await Promise.all([
    names.includes(GNOME_SHELL)
      ? readGnome().then((read) => read ?? last.gnome)
      : undefined,
    names.includes(PLASMA_POWER)
      ? ownerOf(PLASMA_POWER).then((read) => read ?? last.plasma)
      : undefined,
  ]);
  return { blockWeak, gnome, plasma };
};

/** The first GNOME whose session passes a suspend inhibitor on to logind as block-weak (gnome-session 39d51c9e). */
const GNOME_WEAK = 50;

/** `argv` run by a shell that says a word first: {@link takeHold} hears it once every lock around the shell is taken. */
const saying = (sh: string, argv: readonly string[]): string[] => [
  sh,
  "-c",
  'echo held; exec "$@"',
  "sh",
  ...argv,
];

/** The argv that holds idle sleep off while `why` runs, for as long as `pid` lives, or why this machine has none. */
export const holdCommand = (
  why: string,
  pid: number,
  { blockWeak, gnome, plasma }: Sleepers
): string[] | { none: string } => {
  if (process.platform === "darwin") {
    const caffeinate = findProgram("caffeinate");
    return caffeinate
      ? saying(systemProgram("sh"), [caffeinate, "-i", "-w", String(pid)])
      : { none: "caffeinate is not on CawCo's PATH" };
  }
  if (process.platform !== "linux") {
    return { none: `${process.platform} has neither caffeinate nor logind` };
  }
  if (gnome && blockWeak && Number.parseInt(gnome.version, 10) < GNOME_WEAK) {
    return {
      none: `GNOME ${gnome.version} would refuse the person's own Suspend for as long as it is held`,
    };
  }
  const missing: string[] = [];
  const bin = (name: string): string => {
    const found = resolveBin(name);
    if (!found) {
      missing.push(name);
    }
    return found ?? name;
  };
  const reason = quote(why);
  const argv = [
    bin("systemd-inhibit"),
    "--what=idle",
    `--mode=${blockWeak ? "block-weak" : "block"}`,
    "--who=CawCo",
    `--why=${reason}`,
    ...(gnome
      ? [
          bin("gnome-session-inhibit"),
          "--app-id",
          "CawCo",
          "--reason",
          reason,
          "--inhibit",
          "suspend",
        ]
      : []),
    ...(plasma ? [bin("kde-inhibit"), "--power"] : []),
    ...saying(bin("sh"), [bin("tail"), `--pid=${pid}`, "-f", "/dev/null"]),
  ];
  return missing.length > 0
    ? { none: `${missing.join(" and ")} is not on this agent's PATH` }
    : argv;
};

/** A hold that stands. */
export interface Hold {
  /** Ends it. */
  end: () => void;
  /** How it ended, whoever ended it. */
  ended: Promise<string>;
}

/**
 * How long a hold may take to stand. Our call: a lock is one D-Bus call to a
 * service of this machine, and a session manager that hangs would otherwise
 * keep the agent waiting on it for good (gnome-session-inhibit waits
 * G_MAXINT).
 */
const STAND_MS = 20_000;

/** Ends a hold's whole process group. */
const endGroup = (leader: Pid): void => {
  try {
    signalGroup(leader, "SIGTERM");
  } catch (error) {
    console.warn(
      `[awake] the hold ${leader} could not be ended: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * Takes the hold `argv` is ({@link holdCommand}), as its own process group:
 * the hold once every lock of it stands, or why it doesn't.
 */
export const takeHold = async (
  argv: readonly string[]
): Promise<Hold | { refused: string }> => {
  const [file = "", ...args] = argv;
  const child = spawn(file, args, {
    detached: true,
    env: toolEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const leader = spawnedPid(child);
  const stderr = newTail();
  child.stderr.on("data", (chunk: Buffer) => {
    writeTail(stderr, chunk.toString("utf8"), OUTPUT_TAIL_KEPT);
  });
  const end = (): void => {
    if (leader) {
      endGroup(leader);
    }
  };
  // What is left of its group (a wrapper that died before its command) goes
  // with its leader; its stderr is whole once the last of them closed it.
  child.on("exit", end);
  const ended = runPromise(
    Effect.callback<string, unknown>((resume) => {
      child.on("error", (error) =>
        resume(Effect.succeed(`${file} could not start (${error.message})`))
      );
      child.on("close", (code, signal) => {
        const said = saidTail(stderr).trim();
        resume(
          Effect.succeed(
            `${file} ${signal ? `was ended by ${signal}` : `exited ${code}`}${said ? `: ${said}` : ""}`
          )
        );
      });
    })
  );
  const stands = Effect.callback<undefined, unknown>((resume) => {
    child.stdout.once("data", () => resume(Effect.succeed(undefined)));
  });
  const refused = await runPromise(
    Effect.raceFirst(
      stands,
      Effect.promise(() => ended)
    ).pipe(Effect.timeoutOption(STAND_MS))
  );
  if (Option.isNone(refused)) {
    end();
    return { refused: `${file} did not answer in ${STAND_MS / 1000} s` };
  }
  return refused.value === undefined
    ? { end, ended }
    : { refused: refused.value };
};

/**
 * Holds idle sleep off for this process while `why` runs: the release, or
 * nothing to release when the machine has no hold (said through `say`). The
 * hold goes with this process however it ends.
 */
export const holdAwake = async (
  why: string,
  say: (line: string) => Promise<void>
): Promise<() => void> => {
  const argv = holdCommand(why, process.pid, await readSleepers(NO_SLEEPERS));
  const hold = Array.isArray(argv)
    ? await takeHold(argv)
    : { refused: argv.none };
  if ("refused" in hold) {
    await say(
      `this computer is not kept awake through ${why}: ${hold.refused}`
    );
    return () => undefined;
  }
  await say(`keeping this computer awake through ${why}`);
  return hold.end;
};
