/**
 * A PART THAT KEEPS ENDING AFTER ITS BUILD WAS KEPT is noticed here. An
 * update keeps a build at the first moment every part of it works
 * (binary-apply.ts); a fault that shows itself later, at a session's end or
 * on a record no trial read, is this watch's, which stands for as long as the
 * build runs. Nightly 10715 is why: kept at 15:59:51, its agent ended three
 * times from 16:00 to 16:02, each time a Claude session did.
 *
 * What restarts a part is what sees it end, whatever state the part is in, so
 * it is the service manager that tells this (`cawco binary-ended`): systemd
 * by each unit's `ExecStopPost=`, with how the run ended; launchd, which has
 * no such hook, by the job's next start, which reads how the last one ended
 * (agent service-manager/units.ts, both). Each end is kept in `ends.json`
 * beside the install. A part that keeps going down ({@link KEEPS}) has the
 * update helper answer for its build (binary-apply.ts `answerCrash`): the
 * machine goes back to the build before where that is safe for the person's
 * data, and stays, saying so, where it is not.
 *
 * WHAT IS NO CRASH: a stop someone asked for (the service manager's own, a
 * restart, a `kill`), and the kernel's for memory, which says something of the
 * machine and nothing of the build ({@link crashOf}). Nor is any end while an
 * update is under way: that update restarts the parts and judges the build
 * itself. And a keeper of an earlier build is not the installed one's.
 */
import { rm } from "node:fs/promises";
import { constants } from "node:os";
import { join } from "node:path";
import { launchHelper } from "@cawco/agent/service-manager/transient-job";
import {
  binaryRoot,
  helperIsLive,
  readInstallation,
  readTrial,
  readUpdateState,
  versionExecutable,
  writeJsonAtomic,
} from "@cawco/core/binary-installation";
import { CRASH_PARTS, type CrashPart } from "@cawco/core/binary-updates";
import { QUIET_MS } from "@cawco/core/bounded";
import { keeperService } from "@cawco/core/keepers";
import { isDamagedRecord, readRecord } from "@cawco/core/state-file";
import { z } from "zod";
import { lookDue } from "./take-fix";

/**
 * How many times a part goes down by its own fault, since its build was kept,
 * before it is said to keep crashing: 3. Nightly 10715's agent went down three
 * times, and an install says of an agent that won't come up that it keeps
 * ending by the same three (agent service-manager/agent-ends.ts). Counted over
 * the build's whole time here, with no window to fall out of: a sound build's
 * parts don't end by themselves.
 *
 * WHAT IS ONE TIME: an end, with every other in the core {@link QUIET_MS}
 * after it, the time a part of the fleet is given to be heard again before it
 * is called gone. A start that fails over and over for some seconds, on a
 * lock its last run still held or a port not free yet, is one thing met once,
 * and one that never gets past it is called in about a minute.
 *
 * The service manager says each end; it can't be the one that counts them.
 * systemd's own limit (`StartLimitBurst=`, 5 starts in 10 s) never sees a part
 * it starts again after 2 to 5 s, and stops for good one that reaches it;
 * launchd has no count at all.
 */
const KEEPS = 3;

/** The signals that end a process because someone, or the kernel's want of memory, ended it. */
const ASKED = new Set(["SIGHUP", "SIGINT", "SIGKILL", "SIGTERM"]);

const EndsShape = z.array(
  z.object({
    at: z.number(),
    how: z.string(),
    part: z.enum(CRASH_PARTS),
    version: z.string(),
  })
);
type End = z.infer<typeof EndsShape>[number];

const endsPath = (): string => join(binaryRoot(), "ends.json");

/** The ends kept; none where there is no record, or it is damaged: a count begun again. */
const readEnds = async (): Promise<End[]> =>
  (await readRecord(endsPath(), EndsShape).catch((error: unknown) => {
    if (!isDamagedRecord(error)) {
      throw error;
    }
  })) ?? [];

/**
 * How a run ended, in words, when it ended by the part's own fault; undefined
 * when it was asked to, or exited 0. `code` and `status` as systemd says them
 * (systemd.exec(5) `$EXIT_CODE`, `$EXIT_STATUS`: `exited` with the exit code,
 * `killed` or `dumped` with the signal's name), or launchd's status put so.
 */
const crashOf = (code: string, status: string): string | undefined => {
  if (code === "exited") {
    return status === "0" ? undefined : `exited with code ${status}`;
  }
  const number = Number(status);
  const signal = Number.isNaN(number)
    ? `SIG${status}`
    : (Object.entries(constants.signals).find(
        ([, value]) => value === number
      )?.[0] ?? `signal ${number}`);
  return ASKED.has(signal) ? undefined : `killed by ${signal}`;
};

/** The part of build `version` that service `name` runs; none for another build's keeper. */
const partOf = (name: string, version: string): CrashPart | undefined =>
  name === keeperService({ kind: "build", version })
    ? "keeper"
    : CRASH_PARTS.find((part) => part !== "keeper" && part === name);

/** How many times a part went down in these ends of it, oldest first ({@link KEEPS}). */
const timesOf = (ends: readonly End[]): number => {
  let times = 0;
  let down = Number.NEGATIVE_INFINITY;
  for (const { at } of ends) {
    if (at - down > QUIET_MS) {
      times += 1;
      down = at;
    }
  }
  return times;
};

/** `cawco binary-ended <service> <code> <status>`: a run of service `name` has ended. */
export const partEnded = async (
  name: string,
  code: string,
  status: string
): Promise<void> => {
  const how = crashOf(code, status);
  const installation = await readInstallation();
  if (!(how && installation) || (await readTrial()) || (await helperIsLive())) {
    return;
  }
  const version = installation.installedVersion;
  const part = partOf(name, version);
  if (!part) {
    return;
  }
  // Answered already, and the machine stays on it. A hub that can't stay up
  // can't hand its machine the build that fixes it, so that is looked for from
  // here (take-fix.ts).
  const answered = (await readUpdateState())?.crashed?.version === version;
  if (answered && !(part === "hub" && (await lookDue()))) {
    return;
  }
  const ends = [...(await readEnds()), { at: Date.now(), how, part, version }];
  await writeJsonAtomic(endsPath(), ends);
  const times = timesOf(
    ends.filter((end) => end.part === part && end.version === version)
  );
  console.log(
    `${name} ended by itself: ${how}; down ${times} time(s) since ${version} was kept`
  );
  if (times < KEEPS && !answered) {
    return;
  }
  const job = await launchHelper([
    versionExecutable(version),
    "binary-apply",
    "--crashed",
    part,
  ]);
  console.log(`${version} keeps ending: ${job.name} answers for it`);
};

/** How `part` of build `version` last ended, by the ends kept; undefined when none is. */
export const lastEnd = async (
  part: CrashPart,
  version: string
): Promise<End | undefined> =>
  (await readEnds()).findLast(
    (end) => end.part === part && end.version === version
  );

/** The ends kept, let go: an answer was given for them, or another build runs. */
export const forgetEnds = (): Promise<void> => rm(endsPath(), { force: true });
