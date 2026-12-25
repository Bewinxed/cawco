/**
 * Kills one unit of a build under trial as its confirming hold begins, and
 * says how the trial ended. Run inside a container by the installed binary
 * acting as bun (BUN_BE_BUN=1).
 *
 *   cawco e2e-kill-in-hold.ts <hub url> <unit> <version> <from> <once|always> [<machineId> <instanceId>]
 *
 * EACH KILL ANSWERS THE UPDATER'S OWN WORD, never a clock: it reads the
 * update helper's apply.log past line <from>, and each time the helper says a
 * hold of <version> begins, or begins again, the unit is killed (`always`), or
 * the first time alone (`once`). One process on the machine that reads, kills
 * and sees the end, so a slow way into the machine moves no kill. With a
 * machine and an instance named, a session is asked for as the first hold
 * begins, beside the kill.
 *
 * It prints a line for each kill, and last `ended: <the verdict's words>`.
 * What a trial showed nothing of is said before that as `NOT RUN: <why>`: a
 * quiet hold a late kill left the updater, or a unit the machine did not have
 * back in the test's short time. Neither is the updater's fault. It ends by
 * itself after {@link GIVE_UP_MS}.
 */

const [, , hub, unit, version, from, times, machineId, instanceId] = Bun.argv;
const LOG = `${process.env.HOME}/.local/share/cawco/binary/apply.log`;
const LOOK_MS = 50;
const GIVE_UP_MS = 900_000;
/** The trial window beside the hold, as the product has them: 180 s and 60 s (cli binary-apply.ts), both at the test's pace. */
const WINDOW_HOLDS = 3;
/** A hold's beginning, as the helper says it, with the hold's seconds. */
const HOLD_BEGINS =
  / (?:confirming once it has held for (?<first>[\d.]+)s$|.* into the (?<again>[\d.]+)s it has to hold, .*the hold begins again$)/u;

interface Hold {
  at: number;
  killedAt?: number;
  ms: number;
}

const clock = (at: number): string => new Date(at).toISOString().slice(11, 23);
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

const holds: Hold[] = [];
let kills = 0;
let ended: { at: number; said: string } | undefined;
let read = Number(from);
let start: Promise<{ at: number; code: number }> | undefined;

/** What the helper has said since the last look. */
async function look(): Promise<void> {
  const file = Bun.file(LOG);
  const lines = (await file.exists()) ? (await file.text()).split("\n") : [];
  // The last piece is a line still being written, or nothing.
  for (const line of lines.slice(read, -1)) {
    read += 1;
    const at = Date.parse(line.split(" ", 1)[0] ?? "");
    const begins = line.includes(` verify ${version}: `)
      ? HOLD_BEGINS.exec(line)?.groups
      : undefined;
    if (begins) {
      holds.push({ at, ms: Number(begins.first ?? begins.again) * 1000 });
    }
    const [, verdict] = line.split(` decide ${version}: `);
    if (verdict) {
      ended = { at, said: verdict };
    }
  }
}

/** The unit killed for `hold`; one already down, waiting to start again, has nothing to kill and is tried at the next look. */
async function kill(hold: Hold): Promise<void> {
  const asked = Bun.spawn(
    ["systemctl", "--user", "kill", "-s", "KILL", unit ?? ""],
    { env: process.env, stderr: "ignore", stdout: "ignore" }
  );
  if ((await asked.exited) !== 0) {
    return;
  }
  hold.killedAt = Date.now();
  kills += 1;
  console.log(
    `killed ${unit} at ${clock(hold.killedAt)}, ${seconds(hold.killedAt - hold.at)} into the ${seconds(hold.ms)} hold begun at ${clock(hold.at)}`
  );
}

async function askForSession(): Promise<{ at: number; code: number }> {
  const asked = Bun.spawn(
    [
      process.execPath,
      `${import.meta.dir}/e2e-start-session.ts`,
      hub ?? "",
      machineId ?? "",
      instanceId ?? "",
    ],
    { env: process.env, stderr: "inherit", stdout: "inherit" }
  );
  return { code: await asked.exited, at: Date.now() };
}

/** Why the trial showed nothing of what it was run for, when it did not. */
function notShown(verdict: { at: number; said: string }): string | undefined {
  const last = holds.at(-1);
  if (!last || kills === 0) {
    return `the trial ended (${verdict.said}) before ${unit} was killed, so it shows nothing of a part that dies`;
  }
  const { killedAt } = last;
  if (verdict.said !== "confirm") {
    const down = killedAt === undefined ? 0 : verdict.at - killedAt;
    return kills === 1 && down >= WINDOW_HOLDS * last.ms
      ? `${unit}, killed once, was not up again ${seconds(down)} later on this machine: the test's clock gives it ${seconds(WINDOW_HOLDS * last.ms)} where the product gives three minutes (${verdict.said})`
      : undefined;
  }
  // The one kill `once` makes was noticed, and the hold after it is the one confirmed.
  if (times === "once" && killedAt === undefined) {
    return undefined;
  }
  // Within the first half, whole probes of the hold were still to come.
  return killedAt === undefined || killedAt - last.at > last.ms / 2
    ? `the kills were late: the hold begun at ${clock(last.at)} had ${killedAt === undefined ? "no kill" : `its kill ${seconds(killedAt - last.at)} in`}, so the updater had the ${seconds(last.ms)} without a death it confirms on (confirmed at ${clock(verdict.at)})`
    : undefined;
}

const giveUp = Date.now() + GIVE_UP_MS;
while (!ended && Date.now() < giveUp) {
  await look();
  const hold = holds.at(-1);
  if (hold && machineId) {
    start ??= askForSession();
  }
  if (
    !ended &&
    hold &&
    hold.killedAt === undefined &&
    (times === "always" || kills === 0)
  ) {
    await kill(hold);
  }
  await Bun.sleep(LOOK_MS);
}

const started = await start;
if (ended) {
  const why = notShown(ended);
  if (why) {
    console.log(`NOT RUN: ${why}`);
  } else if (started && started.at > ended.at) {
    console.log(
      `NOT RUN: the session asked for as the first hold began was started at ${clock(started.at)}, after the trial's verdict at ${clock(ended.at)}`
    );
  }
}
if (started && started.code !== 0) {
  console.log(`the session's start failed with exit status ${started.code}`);
}
console.log(`holds: ${holds.length}, kills: ${kills}`);
console.log(
  `ended: ${ended?.said ?? `no verdict on ${version} within ${GIVE_UP_MS / 1000}s`}`
);

export {};
