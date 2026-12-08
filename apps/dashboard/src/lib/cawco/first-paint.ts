/**
 * The board as the first paint draws it: what the (app) layout's server load
 * reads of the hub and hands the page as `board`, cut to the fields the first
 * paint reads (the sidebar's Recent and Projects, the bar's Machines, the
 * home, the tab strip). The store draws from it until its own reads land
 * (stores/board.svelte.ts `servedBoard`); the socket's snapshot then brings every
 * row whole. Every field left out is optional on its row's type, so a served
 * row stands as one: what reads a field the first paint does not draw reads
 * it from the snapshot a moment later, as it did before rows were served.
 *
 * Built here, on the server, by key: a field the first paint starts reading
 * is added to its list.
 */
import type { PreviewFrame } from "@cawco/core/frames";
import type {
  AgentRow,
  InstanceRow,
  SessionPulse,
  StoredRecent,
  StoredTranscript,
} from "@cawco/core/protocol";
import { fleetFaults } from "./convergence";
import { machineVerdict } from "./machine-verdict";
import {
  type Area,
  type FirstPaintRow,
  MACHINE_KEYS,
  ROW_KEYS,
  type ServedBoard,
  STORED_INFO_KEYS,
} from "./served-board";

/** `row` with only `keys`, each one it has. */
function cut<T extends object, K extends keyof T>(
  row: T,
  keys: readonly K[]
): Pick<T, K> {
  const out: Partial<Pick<T, K>> = {};
  for (const key of keys) {
    if (key in row) {
      out[key] = row[key];
    }
  }
  return out as Pick<T, K>;
}

const firstPaintRow = (row: InstanceRow): FirstPaintRow => cut(row, ROW_KEYS);

/** {@link STORED_INFO_KEYS} but the first prompt, for a transcript its machine titled. */
const TITLED_INFO_KEYS = STORED_INFO_KEYS.filter(
  (key) => key !== "firstPrompt"
);

/**
 * A stored transcript as Recent draws it: its info's fields a row reads
 * (`STORED_INFO_KEYS`), its first prompt only where the machine gave no
 * title of it (`firstTitle`, links.ts `sessionTitle`): a prompt is the
 * whole brief it was, where its title is a line.
 */
const firstPaintTranscript = (one: StoredTranscript): StoredTranscript => ({
  ...one,
  info: cut(
    one.info,
    one.info.firstTitle ? TITLED_INFO_KEYS : STORED_INFO_KEYS
  ),
});

/** The board the first paint draws, from the hub's whole reads of it. */
export function servedBoardOf<Project>(read: {
  areas: Area[];
  instances: InstanceRow[];
  machines: AgentRow[];
  previews: PreviewFrame[];
  projects: Project[];
  pulses: Record<string, SessionPulse>;
  stored: StoredRecent;
}): ServedBoard<Project> {
  const now = Date.now();
  return {
    areas: read.areas,
    instances: read.instances.map(firstPaintRow),
    machines: read.machines.map((machine) => ({
      ...cut(machine, MACHINE_KEYS),
      fleetFaults: fleetFaults(machine.fleetItems),
      harnessCapabilities: (machine.harnesses ?? []).map(
        ({ capabilities, harness }) => ({ capabilities, harness })
      ),
      verdict: machineVerdict(machine, now),
    })),
    previews: read.previews,
    projects: read.projects,
    pulses: read.pulses,
    stored: {
      rows: read.stored.rows.map(firstPaintRow),
      transcripts: read.stored.transcripts.map(firstPaintTranscript),
    },
  };
}
