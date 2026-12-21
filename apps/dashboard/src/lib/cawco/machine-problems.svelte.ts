/**
 * What is wrong across the fleet's machines, each cause once however many
 * machines have it: sign-ins that wait, updates that did not land, tools a
 * machine lacks, fleet changes refused, items that didn't set up. The one
 * reading of them: the machines list draws them (MachineProblems), and any
 * surface reads how many (`machineProblems.count`).
 */

import { machineLabel } from "@cawco/core/machine-names";
import { machineProblemWords as words } from "@cawco/core/words/machine-problems";
import {
  workspaceNeedsDetails,
  workspaceNeedsRefusal,
} from "@cawco/core/words/workspace-needs";
import { connect } from "./connect/installs.svelte";
import { failureSaid, failureTitle, sharedFailures } from "./convergence";
import { retryFleetItems } from "./fleet";
import { signInsWaiting } from "./fleet-faults";
import { boardStore, type Machine } from "./stores/board.svelte";
import { updateFailure } from "./updates/model";
import { updates } from "./updates/updates.svelte";

/** A problem's one way on. */
type ProblemAct =
  | { href: string; kind: "sign-in" }
  | { kind: "retry"; run: () => Promise<void> }
  | { kind: "copy"; text: string };

export interface MachineProblem {
  act: ProblemAct | null;
  /** What was said of it, word for word, under each machine's name where there are several. */
  details: string | null;
  key: string;
  /** What comes next, where no press of the person's does it now. */
  note: string | null;
  /** How many of its machines are offline, while others are not. */
  offline: number;
  /** Its machines; none for the whole fleet's. */
  on: { machineId: string; name: string }[];
  title: string;
}

/** One machine's part in a problem. */
interface Part {
  again?: () => Promise<unknown>;
  machine: Machine;
  said: string;
}

const isUp = (machine: Machine): boolean => machine.status === "online";
const nameOf = (machine: Machine): string => machineLabel(machine.hostname);

/** What was said, once: alone for one machine, else under the names of those that said it. */
function saidBy(parts: readonly Part[]): string {
  if (parts.length === 1) {
    return parts.map((part) => part.said).join("");
  }
  return [...Map.groupBy(parts, (part) => part.said)]
    .map(
      ([said, by]) =>
        `${by.map(({ machine }) => nameOf(machine)).join(", ")}\n${said}`
    )
    .join("\n\n");
}

/** Every online machine's retry at once; the first that fails is thrown once all have answered. */
async function retryAll(parts: readonly Part[]): Promise<void> {
  const answers = await Promise.allSettled(parts.map((part) => part.again?.()));
  const failed = answers.find((answer) => answer.status === "rejected");
  if (failed) {
    throw failed.reason;
  }
}

/** A problem on `parts`: retried on the online ones, or said to wait while none is. */
function problemOn(
  key: string,
  title: string,
  parts: readonly Part[],
  given: { command?: string; note?: string } = {}
): MachineProblem {
  const again = parts.filter((part) => part.again);
  const now = again.filter((part) => isUp(part.machine));
  const away = parts.filter((part) => !isUp(part.machine)).length;
  let act: ProblemAct | null = null;
  if (now.length > 0) {
    act = { kind: "retry", run: () => retryAll(now) };
  } else if (given.command) {
    act = { kind: "copy", text: given.command };
  }
  const waits = again.length > 0 && now.length === 0;
  return {
    act,
    details: saidBy(parts),
    key,
    note: waits ? words.retryOnceBack(parts.length) : (given.note ?? null),
    on: parts.map(({ machine }) => ({
      machineId: machine.machineId,
      name: nameOf(machine),
    })),
    offline: waits ? 0 : away,
    title,
  };
}

/** `parts` gathered by the cause each names, a problem each. */
function byCause<P extends Part>(
  parts: readonly P[],
  causeOf: (part: P) => string,
  problem: (cause: string, first: P, parts: P[]) => MachineProblem
): MachineProblem[] {
  return [...Map.groupBy(parts, causeOf)].flatMap(([cause, same]) => {
    const [first] = same;
    return first ? [problem(cause, first, same)] : [];
  });
}

/** Servers waiting on a sign-in, which is the whole fleet's: each on its page in Configure. */
const signIns = (machines: readonly Machine[]): MachineProblem[] =>
  signInsWaiting(machines).map((server) => ({
    act: {
      href: `/config/mcp/${encodeURIComponent(server)}`,
      kind: "sign-in",
    },
    details: null,
    key: `sign-in:${server}`,
    note: null,
    on: [],
    offline: 0,
    title: words.signIn(server),
  }));

/** Installs, or calling one off, that the hub refused; else the updates that did not land. */
function updateProblems(machines: readonly Machine[]): MachineProblem[] {
  const refused = machines.flatMap((machine) => {
    const refusal = updates.refusalOf(machine);
    return refusal
      ? [
          {
            act: refusal.act,
            again: refusal.again,
            machine,
            said: refusal.reason,
          },
        ]
      : [];
  });
  const failed = machines.flatMap((machine) => {
    const failure = updates.refusalOf(machine) ? null : updateFailure(machine);
    return failure
      ? [
          {
            again: failure.retry
              ? () => updates.installNow(machine)
              : undefined,
            how: failure.how,
            machine,
            said: [failure.text, machine.binaryUpdate?.error]
              .filter(Boolean)
              .join("\n"),
          },
        ]
      : [];
  });
  return [
    // The hub's words name the machine; the cause is what is left of them.
    ...byCause(
      refused,
      ({ act, machine, said }) =>
        `${act}:${said.replaceAll(nameOf(machine), "")}`,
      (cause, { act }, parts) =>
        problemOn(
          `refused:${cause}`,
          act === "install" ? words.installRefused : words.cancelRefused,
          parts
        )
    ),
    ...byCause(
      failed,
      ({ how, said }) => `${how}:${said}`,
      (cause, { how }, parts) =>
        problemOn(
          `update:${cause}`,
          words.update[how],
          parts,
          how === "not-installed" ? { note: words.updateRetries } : {}
        )
    ),
  ];
}

/** Tools an online machine lacks for a delegate's workspace, with the command that installs them there. */
function missingTools(machines: readonly Machine[]): MachineProblem[] {
  const lacking = machines.filter(isUp).flatMap((machine) => {
    const needs = machine.machineCapabilities?.items.find(
      (item) => item.id === "workspace"
    );
    if (!needs || needs.available) {
      return [];
    }
    const missing = needs.missing ?? [];
    return [
      {
        command: needs.installCommand,
        machine,
        packages: missing.map((tool) => tool.package),
        said: [
          workspaceNeedsRefusal(missing, needs.installCommand),
          workspaceNeedsDetails(missing),
        ].join("\n"),
      },
    ];
  });
  return byCause(
    lacking,
    ({ command, packages }) => JSON.stringify([command, packages]),
    (cause, { command, packages }, parts) =>
      problemOn(`tools:${cause}`, words.missing(packages), parts, { command })
  );
}

/** The last fleet change, refused: the hub sends it again. */
const refusedChanges = (machines: readonly Machine[]): MachineProblem[] =>
  byCause(
    machines.flatMap((machine) =>
      machine.fleetSync?.state === "nacked"
        ? [{ machine, said: machine.fleetSync.error }]
        : []
    ),
    (part) => part.said,
    (cause, _first, parts) =>
      problemOn(`change:${cause}`, words.changeRefused, parts, {
        note: words.changeSentAgain,
      })
  );

/** Fleet items that didn't set up, each cause once. */
const failedItems = (machines: readonly Machine[]): MachineProblem[] =>
  sharedFailures(
    machines.map(({ machineId }) => ({
      faults: boardStore.fleetFaultsOf(machineId),
      machineId,
    }))
  ).map((failure) =>
    problemOn(
      `items:${failure.cause}`,
      failureTitle(failure.ids),
      machines.flatMap((machine) => {
        const faults = failure.machines.get(machine.machineId);
        return faults
          ? [
              {
                again: () =>
                  retryFleetItems(
                    machine.machineId,
                    faults.map((fault) => fault.id)
                  ),
                machine,
                said: failureSaid(faults),
              },
            ]
          : [];
      })
    )
  );

class MachineProblems {
  /** Every problem, what waits on the person first. */
  readonly list = $derived.by<MachineProblem[]>(() => {
    // A machine an install is bringing back says how it stands on that install's row.
    const back = new Set(connect.band.map((install) => install.returning));
    const machines = boardStore.machines.filter(
      (machine) => !back.has(machine.machineId)
    );
    return [
      ...signIns(boardStore.machines),
      ...updateProblems(machines),
      ...missingTools(machines),
      ...refusedChanges(machines),
      ...failedItems(machines),
    ];
  });

  readonly count = $derived(this.list.length);

  /** The machines a problem names: each row's dot says it is in trouble. */
  readonly troubled = $derived(
    new Set(
      this.list.flatMap((problem) => problem.on.map((one) => one.machineId))
    )
  );
}

export const machineProblems = new MachineProblems();
