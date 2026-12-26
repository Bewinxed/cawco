/**
 * Whether this machine can hold a delegate's workspace: every program it needs
 * (core workspace-needs.ts) and, on Linux where CawCo builds the walls, a view
 * made once the way a workspace's start makes it (view-launch.ts). The
 * programs alone do not say: a kernel or a policy can refuse an unprivileged
 * user namespace to a bwrap that is installed, and the view's first step is
 * that namespace.
 *
 * The one answer, {@link hostWorkspaceNeeds}, is what the machine reports
 * (capabilities.ts), what a delegate and a boundary are refused by
 * (workspace.ts, ensure.ts), what the agent logs as it starts and what the
 * installer ends on (cli welcome.ts). The programs are looked for on every
 * read. A view that was made is kept until the agent restarts; a refusal is
 * tried again wherever the machine may have been put right: at a delegate's
 * start, at a probe a person asked for, and on the agent's own beat while it
 * stands (daemon.ts).
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import {
  NESTED_BOUNDARY_ROOT_COMMANDS,
  nestedBwrapLabel,
} from "@cawco/core/boundary-nesting";
import { readWithin } from "@cawco/core/bounded";
import type {
  MachineCapability,
  WorkspaceTool,
} from "@cawco/core/capabilities";
import { hostEnvironment } from "@cawco/core/session-env";
import { spawnRead, untether } from "@cawco/core/tether";
import { unhandled } from "@cawco/core/unhandled";
import { workspaceViewWords } from "@cawco/core/words/workspace-needs";
import {
  systemProgram,
  trustedPath,
  workspaceNeeds,
} from "@cawco/core/workspace-needs";
import { viewLaunch } from "../view-launch";
import { walls } from "./outer";

/** Why the view was refused, and the command that changes it, empty when none does. */
interface Refused {
  command: string;
  said: string;
  why: string;
}

/** How long the try may take before it counts as refused. */
const TRY_MS = 10_000;

const systemValue = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    // This kernel has no such setting.
  }
};

/** The sysctls that turn unprivileged user namespaces off at 0, each with a value that turns them on: the kernel's own limit, and Debian's switch. */
const USERNS_SETTINGS = [
  { name: "user.max_user_namespaces", on: "65536" },
  { name: "kernel.unprivileged_userns_clone", on: "1" },
] as const;

/** Whether AppArmor refuses unprivileged user namespaces to programs without a profile of their own (Ubuntu 23.10 and later). */
const appArmorRestricts = (): boolean =>
  systemValue("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") === "1";

/** The command that gives `bwrap` a profile which allows it user namespaces, loaded now and at every boot. A file of CawCo's own, so it replaces nothing the distro ships. */
const allowByAppArmor = (bwrap: string): string =>
  `echo 'abi <abi/4.0>, profile bwrap ${bwrap} flags=(unconfined) { userns, }' | sudo tee /etc/apparmor.d/cawco-bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/cawco-bwrap`;

/** Whether this process is inside a container, by the files its runtime leaves. */
const contained = (): boolean =>
  ["/.dockerenv", "/run/.containerenv", "/run/systemd/container"].some((mark) =>
    existsSync(mark)
  );

/** Why `bwrap` was refused, read from the system and never from its words. */
const causeOf = (bwrap: string): Omit<Refused, "said"> => {
  const off = USERNS_SETTINGS.filter(
    ({ name }) => systemValue(`/proc/sys/${name.replaceAll(".", "/")}`) === "0"
  );
  if (off.length > 0) {
    // Only CawCo's file is loaded: `sysctl --system` would set every other
    // shipped default again over what was allowed by hand, Ubuntu's AppArmor
    // restriction among them.
    const lines = off.map(({ name, on }) => `'${name}=${on}'`).join(" ");
    return {
      why: workspaceViewWords.usernsOff(
        bwrap,
        off.map(({ name }) => `${name}=0`).join(", ")
      ),
      command: `printf '%s\\n' ${lines} | sudo tee /etc/sysctl.d/99-cawco-userns.conf >/dev/null && sudo sysctl -p /etc/sysctl.d/99-cawco-userns.conf`,
    };
  }
  // Beneath another bwrap under Ubuntu's profile: that profile goes, and
  // where AppArmor restricts, bwrap then needs one of its own to start at all.
  if (nestedBwrapLabel()) {
    return {
      why: workspaceViewWords.nested(bwrap),
      command: [
        ...NESTED_BOUNDARY_ROOT_COMMANDS,
        ...(appArmorRestricts() ? [allowByAppArmor(bwrap)] : []),
      ].join(" && "),
    };
  }
  // Before AppArmor's: a container reads its host's sysctl, and nothing run
  // inside it loads a profile.
  if (contained()) {
    return { why: workspaceViewWords.container(bwrap), command: "" };
  }
  if (appArmorRestricts()) {
    return {
      why: workspaceViewWords.apparmor(bwrap),
      command: allowByAppArmor(bwrap),
    };
  }
  return { why: workspaceViewWords.unknown(bwrap), command: "" };
};

const refusedBy = (said: string): Refused => ({
  ...causeOf(realpathSync(systemProgram("bwrap"))),
  said,
});

/** A view made and left at once. */
const tryView = async (): Promise<Refused | undefined> => {
  const ran = await readWithin(TRY_MS, async (signal) => {
    const child = spawnRead(viewLaunch([systemProgram("sh"), "-c", ":"]), {
      env: { ...hostEnvironment(), PATH: trustedPath() },
      stderr: "pipe",
      signal,
    });
    const [code, said] = await Promise.all([
      child.exited,
      new Response(child.stderr).text(),
      new Response(child.stdout).text(),
    ]).finally(() => untether(child.stdin));
    return { code, said: said.trim() };
  });
  switch (ran.kind) {
    case "answered":
      return ran.value.code === 0 ? undefined : refusedBy(ran.value.said);
    case "unanswered":
      return refusedBy(workspaceViewWords.noAnswer(TRY_MS / 1000));
    default:
      return unhandled("read", ran);
  }
};

/** The last try, and its answer once it has one. */
let trying: Promise<Refused | undefined> | undefined;
let answer: { readonly refused: Refused | undefined } | undefined;

const listeners = new Set<() => void>();

/** Calls `moved` whenever a view tried again answers otherwise than before, until the returned function is called. */
export const onViewMoved = (moved: () => void): (() => void) => {
  listeners.add(moved);
  return () => {
    listeners.delete(moved);
  };
};

/** The kept answer, tried when there is none, and tried once more when `again` and it was a refusal. Everyone asking while a try runs shares it. */
const viewRefusal = (again: boolean): Promise<Refused | undefined> => {
  if (trying && !(again && answer?.refused)) {
    return trying;
  }
  const before = answer;
  answer = undefined;
  trying = tryView().then(
    (refused) => {
      answer = { refused };
      if (before && before.refused?.why !== refused?.why) {
        for (const moved of listeners) {
          moved();
        }
      }
      return refused;
    },
    (error: unknown) => {
      // Not an answer: the next one to ask tries.
      trying = undefined;
      throw error;
    }
  );
  return trying;
};

/**
 * The `workspace` capability: the programs this machine lacks for a delegate's
 * workspace, else why it refuses to make one, else that it can. `need` narrows
 * the programs to the walls' (a boundary of a person's own folder, which no
 * checkout is cut for); `again` tries a refused view once more.
 */
export const hostWorkspaceNeeds = async ({
  again = false,
  need,
}: {
  again?: boolean;
  need?: WorkspaceTool["need"];
} = {}): Promise<MachineCapability> => {
  const programs = workspaceNeeds(undefined, need);
  // Only Linux makes a view, and a daemon inside a workspace's walls none.
  if (
    !programs.available ||
    process.platform !== "linux" ||
    walls() !== "bwrap"
  ) {
    return programs;
  }
  const refused = await viewRefusal(again);
  if (!refused) {
    return programs;
  }
  const { command, said, why } = refused;
  return {
    id: "workspace",
    available: false,
    blocked: { said, why },
    installCommand: command,
    // As a refusal it ends on the command, pasted whole; with none, the
    // words are bwrap's, which say more than the sentence does.
    reason: `${why}\n${command || said}`,
  };
};

/** Refuses, in {@link hostWorkspaceNeeds}' words, while this machine can't hold a delegate's workspace. */
export const refuseShortOfWorkspace = async (): Promise<void> => {
  const needs = await hostWorkspaceNeeds({ again: true });
  if (!needs.available) {
    throw new Error(needs.reason);
  }
};
