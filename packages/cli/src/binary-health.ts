/**
 * What "the new build is healthy" means, shared by the update helper (which
 * decides to keep or roll back) and the new build itself (which clears the
 * trial marker once it has been healthy for a minute): the hub answers with
 * the new version, the dashboard answers, and this machine is registered with
 * its hub, each started after the swap; and, once the build's own session
 * keeper is the machine's, it answers.
 *
 * A problem names what was asked, how long it was waited on and what came
 * back, so the sentence a rollback is filed under says why on its own, and
 * whether it is the hub's silence rather than the build's own
 * ({@link HealthProblem}). A probe the trial's deadline cut short heard
 * nothing it can speak for, and is no problem at all ({@link Probed}).
 */

import { machineFetch } from "@cawco/agent/machine-fetch";
import { SessiondClient } from "@cawco/agent/sessiond-client";
import type { BinaryInstallation } from "@cawco/core/binary-installation";
import {
  type Bounded,
  heardBody,
  readWhileLive,
  readWithin,
} from "@cawco/core/bounded";
import { timerMs } from "@cawco/core/clock";
import { DASHBOARD_STARTED_HEADER } from "@cawco/core/dashboard-relay";
import { RECONNECTING_MS } from "@cawco/core/handover";
import { currentKeeper } from "@cawco/core/keepers";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import {
  dataOf,
  type HubAnswer,
  type HubClient,
  type HubData,
  HubNotAnswering,
  hubClient,
  hubPath,
  hubRoutes,
  reached,
  succeeded,
} from "@cawco/hub/client";

/*
 * One request of a probe is waited on while its bytes arrive (core
 * bounded.ts `readWhileLive`: its head, then each chunk), and never past the
 * trial's deadline ({@link probeHealth}'s `byMs`). A hub that answers is
 * answering, however loaded: on 2026-11-05 build-box's hub, at load average
 * 45, answered a machine's row in 0.6 to 2.2 s on its own port and in 4.2 s
 * or more through cloud-runner's SSH forward. Against the 3 s this was then,
 * every attempt of cloud-runner's trial of 6796 read as the hub's silence, and
 * its third rollback failed the build for good while its agent had
 * registered on it each time. A quiet spell of nothing is a hub that says
 * nothing; the verification asks again after it.
 */
/** The least a request is waited on, however near the deadline it is asked: a build that answers at the last is healthy. */
const PROBE_FLOOR_MS = 1000;

/**
 * One request of a probe: whether it was answered in time, and the line that
 * says what came back (`GET <url>: <what came back> after <ms>ms`). An
 * answered request has its HTTP `status`, and `value` when it was a 2xx whose
 * body read; a failed one never reached an answer (the connection was
 * refused, or the request could not be signed). An unanswered one heard
 * nothing for a whole quiet spell (core bounded.ts `QUIET_MS`); a cut one
 * was let go sooner, by the trial's deadline.
 */
type Asked<T> =
  | { kind: "answered"; said: string; status: number; value?: T }
  | { kind: "unanswered"; said: string }
  | { kind: "cut"; said: string }
  | { kind: "failed"; said: string };

/** What one try of a probe came to. */
interface Tried<T> {
  status: number;
  unread?: true;
  value?: T;
}

/** One read of a probe, while it is heard, ended by `byMs` at the latest (the trial's deadline). */
async function askWithin<T>(
  url: string,
  try_: (signal: AbortSignal, alive: () => void) => Promise<Tried<T>>,
  byMs = Number.POSITIVE_INFINITY
): Promise<Asked<T>> {
  const started = performance.now();
  const after = () => `after ${Math.round(performance.now() - started)}ms`;
  let got: Bounded<Tried<T>>;
  try {
    if (Number.isFinite(byMs)) {
      const trial = await readWithin(
        Math.max(PROBE_FLOOR_MS, byMs - Date.now()),
        (signal) => readWhileLive(try_, { signal })
      );
      if (trial.kind === "unanswered") {
        return {
          kind: "cut",
          said: `GET ${url}: cut short by the trial's deadline after ${trial.after}ms`,
        };
      }
      got = trial.value;
    } else {
      got = await readWhileLive(try_);
    }
  } catch (error) {
    return {
      kind: "failed",
      said: `GET ${url}: ${error instanceof Error ? error.message : String(error)} ${after()}`,
    };
  }
  switch (got.kind) {
    case "unanswered":
      return {
        kind: "unanswered",
        said: `GET ${url}: nothing heard, let go after ${got.after}ms`,
      };
    case "answered": {
      const { status, value, unread } = got.value;
      return {
        kind: "answered",
        said: `GET ${url}: HTTP ${status}${unread ? " with a body that is not JSON" : ""} ${after()}`,
        status,
        ...(value === undefined ? {} : { value }),
      };
    }
    default:
      unhandled("read", got);
  }
}

/**
 * GETs `url` of the dashboard once; `read` takes the body of a 2xx answer,
 * waited on while it arrives and ended by `byMs` at the latest. Unsigned: the
 * dashboard's server hands its pages to anyone. Builds before c1e7ee0228 ask
 * it signed, through the dashboard's own `/health` (its serve.ts).
 */
const askDashboard = <T>(
  url: string,
  read: (response: Response) => Promise<T>,
  byMs = Number.POSITIVE_INFINITY
): Promise<Asked<T>> =>
  askWithin(
    url,
    async (signal, alive) => {
      const response = await heardBody(await fetch(url, { signal }), alive);
      alive();
      if (!response.ok) {
        return { status: response.status };
      }
      try {
        return { status: response.status, value: await read(response) };
      } catch {
        return { status: response.status, unread: true as const };
      }
    },
    byMs
  );

/** One of the hub's routes asked once as this machine (a hub that requires paired devices answers an admitted machine its own row, machine-key.ts): its data when it is what the route answers, within the same time. */
const askHub = <A extends HubAnswer>(
  url: string,
  hub: string,
  request: (client: HubClient) => Promise<A>,
  byMs: number | undefined
): Promise<Asked<HubData<A>>> =>
  askWithin(
    url,
    async (signal) => {
      const answer = reached(
        await request(
          hubClient(hub, (target, init) =>
            machineFetch(target, { ...init, signal })
          )
        )
      );
      if (!succeeded(answer)) {
        return { status: answer.status };
      }
      try {
        return { status: answer.status, value: dataOf(answer) };
      } catch (error) {
        if (error instanceof HubNotAnswering) {
          return { status: answer.status, unread: true };
        }
        throw error;
      }
    },
    byMs
  );

/** The hub's `GET /health`: whether it is up, and the build it runs. */
const askHubHealth = (hub: string, byMs: number | undefined) =>
  askHub(
    `${hub}${hubPath(hubRoutes.health)}`,
    hub,
    (client) => client.health.get(),
    byMs
  );

/**
 * What stands between the new build and healthy. `hubSilent`: the hub said
 * nothing of this machine's row (no answer in time, no connection, or an
 * answer that is not about the row: a refusal of the probe's own request, a
 * 5xx, a forward's 502 for a hub that did not answer behind it), on a
 * machine other than the hub's own, where the hub is another machine's build
 * and its silence says nothing of this one (the 6688 rollout, 2026-11-04:
 * the hub hung for twenty minutes and every other machine rolled 6688 back
 * for it). On the hub's machine the hub is the new build, so its silence is
 * the build's own. Only the row, or the hub's 404 for a machine it does not
 * know, is the hub's word on this machine's agent; and a row that says
 * offline says nothing of it while its hub has only just started again, when
 * every machine reads offline until its agent is back ({@link HubStarts}).
 */
export interface HealthProblem {
  hubSilent: boolean;
  /** What is not up. */
  part: "hub" | "dashboard" | "agent" | "keeper";
  said: string;
}

/**
 * Which start of each part of the build is running, as the part says it
 * itself: when the hub (`GET /health`), the dashboard
 * ({@link DASHBOARD_STARTED_HEADER}) and this machine's agent (its row)
 * started, and the session keeper's `epoch`, new at each of its starts and in
 * the first line every keeper ever built says ({@link probeKeeper}). A
 * service manager has a part that died back within a second, between two
 * probes that both find it answering, so a start that moved is the one sign
 * of it (cli binary-apply.ts `TrialWatch`). A part not asked, or whose build
 * doesn't say, is left out.
 */
export type Starts = Partial<
  Record<"agent" | "dashboard" | "hub", number> & { keeper: string }
>;

/**
 * The starts of another machine's hub, as a trial hears them (`GET /health`),
 * and so whether the hub has just come back. A start seen to change is what
 * says it, timed on this machine's own clock (`now`): the hub's `startedAt` is
 * read on the hub's, and is never compared with a moment of this one's. The
 * first start heard is no change: the hub may have run for a year.
 */
export class HubStarts {
  readonly #now: () => number;
  #heard: { changedAt?: number; startedAt: number } | undefined;

  constructor(now: () => number) {
    this.#now = now;
  }

  /** The hub says it started at `startedAt`; one of a build that says no start is not heard. */
  hear(startedAt: number | undefined): void {
    if (startedAt !== undefined && startedAt !== this.#heard?.startedAt) {
      this.#heard = {
        startedAt,
        ...(this.#heard ? { changedAt: this.#now() } : {}),
      };
    }
  }

  /** It started again within the window every agent has to connect again in (core handover.ts {@link RECONNECTING_MS}). */
  justBack(): boolean {
    const changedAt = this.#heard?.changedAt;
    return (
      changedAt !== undefined &&
      this.#now() - changedAt < timerMs(RECONNECTING_MS)
    );
  }
}

/** Whether another machine's hub has just come back ({@link HubStarts}), its start heard now. */
const hubJustBack = async (
  hub: string,
  starts: HubStarts,
  byMs: number | undefined
): Promise<boolean> => {
  const health = await askHubHealth(hub, byMs);
  if (health.kind === "answered") {
    starts.hear(health.value?.build?.startedAt);
  }
  return starts.justBack();
};

/**
 * What a probe came to: the first thing wrong, or `cut`, when the trial's
 * deadline let go of a request before it was given its quiet spell: whether
 * that part is up is not known, so it is never the reason for a rollback.
 */
export type Probed =
  | { kind: "healthy"; starts: Starts }
  | { kind: "problem"; problem: HealthProblem }
  | { kind: "cut"; said: string };

/** Healthy, its parts started at `starts`. */
const healthy = (starts: Starts): Probed => ({ kind: "healthy", starts });

/** A problem of the build's own, at `part`. */
const own = (part: HealthProblem["part"], said: string): Probed => ({
  kind: "problem",
  problem: { part, said, hubSilent: false },
});

/** The first thing wrong, or healthy when everything is up on `version` since `sinceMs`. */
export async function probeHealth(options: {
  /** The agent's process must have started after this (default: `sinceMs`). */
  agentStartedAfterMs?: number;
  /** The trial's deadline, in ms since the epoch: no request is waited on past it (beyond {@link PROBE_FLOOR_MS}), and one it lets go of is `cut`. */
  byMs?: number;
  /** The hub's starts, kept from probe to probe by the trial that asks. */
  hubStarts: HubStarts;
  installation: Pick<BinaryInstallation, "dashboardUrl" | "hubUrl" | "role">;
  machineId: string;
  /** The agent's row must report that it holds its sessiond connection. */
  requireCustody?: boolean;
  sinceMs: number;
  version: string;
}): Promise<Probed> {
  const { installation, sinceMs } = options;
  const local =
    installation.role === "hub"
      ? await probeHubMachine(
          installation,
          options.version,
          sinceMs,
          options.byMs
        )
      : healthy({});
  if (local.kind !== "healthy") {
    return local;
  }
  // Before the agent's row: systemd restarts the agent with the keeper it
  // requires, and the keeper is then what went down.
  const keeper = await probeKeeper(options.version);
  if (keeper.kind !== "healthy") {
    return keeper;
  }
  const agent = await probeAgentRow({
    ...options,
    agentSince: options.agentStartedAfterMs ?? sinceMs,
  });
  return agent.kind === "healthy"
    ? healthy({ ...local.starts, ...keeper.starts, ...agent.starts })
    : agent;
}

/** On the hub's machine: the hub on `version` and the dashboard, both answering and started after `sinceMs`. */
async function probeHubMachine(
  installation: Pick<BinaryInstallation, "dashboardUrl" | "hubUrl">,
  version: string,
  sinceMs: number,
  byMs?: number
): Promise<Probed> {
  // A probe with no answer is a problem that stands for now: the trial's
  // verification asks again until its deadline (cli binary-apply.ts `verify`).
  const hub = installation.hubUrl;
  const health = await askHubHealth(hub, byMs);
  switch (health.kind) {
    case "cut":
      return health;
    case "unanswered":
    case "failed":
      return own("hub", `the hub does not answer (${health.said})`);
    case "answered":
      break;
    default:
      unhandled("read", health);
  }
  if (health.value?.ok !== true) {
    return own("hub", `the hub does not answer ok (${health.said})`);
  }
  const { build } = health.value;
  if (build?.version !== version || (build.startedAt ?? 0) <= sinceMs) {
    return own(
      "hub",
      `the hub is not the new build started after the swap (${build?.version ?? "no version"}, started ${build?.startedAt ?? "at no time it said"}; ${health.said})`
    );
  }
  const up: Starts = { hub: build.startedAt };
  if (!installation.dashboardUrl) {
    return healthy(up);
  }
  const dashboard = await askDashboard(
    installation.dashboardUrl,
    async (response): Promise<Starts> => {
      await response.body?.cancel();
      const said = Number(response.headers.get(DASHBOARD_STARTED_HEADER));
      return said > 0 ? { dashboard: said } : {};
    },
    byMs
  );
  switch (dashboard.kind) {
    case "cut":
      return dashboard;
    case "unanswered":
    case "failed":
      return own(
        "dashboard",
        `the dashboard does not answer (${dashboard.said})`
      );
    case "answered":
      break;
    default:
      unhandled("read", dashboard);
  }
  if (!dashboard.value) {
    return own(
      "dashboard",
      `the dashboard does not answer ok (${dashboard.said})`
    );
  }
  // One from before the swap answers until its restart comes: healthy on it,
  // the hold would begin and the update's own restart break it.
  const started = dashboard.value.dashboard;
  if (started !== undefined && started <= sinceMs) {
    return own(
      "dashboard",
      `the dashboard has not started again since the swap (started ${started}; ${dashboard.said})`
    );
  }
  return healthy({ ...up, ...dashboard.value });
}

/**
 * The session keeper of build `version`, once it is the machine's: asked at
 * its own endpoint, on this machine. Only that keeper is the build's to
 * answer for. The machine's is another until the update hands over to this
 * one, before the hold begins, and stays another where this one could not
 * start (cli binary-apply.ts `settle`: no verdict on the build); and a keeper
 * handed over from ends by itself once it holds nothing. None of those is
 * read here. A keeper's welcome is waited on for the fleet's quiet spell,
 * whatever the trial's deadline: on its own socket it takes milliseconds.
 */
async function probeKeeper(version: string): Promise<Probed> {
  const current = await currentKeeper();
  if (!(
    current?.keeper.kind === "build" && current.keeper.version === version
  )) {
    return healthy({});
  }
  const down = (how: string) =>
    own(
      "keeper",
      `the process that keeps this machine's sessions running does not answer (${current.endpoint}: ${how})`
    );
  const read = await SessiondClient.connect(current.endpoint).catch(
    (error: unknown) => ({
      kind: "refused" as const,
      said: error instanceof Error ? error.message : String(error),
    })
  );
  switch (read.kind) {
    case "answered": {
      const { epoch } = read.value;
      read.value.close();
      return healthy(epoch === undefined ? {} : { keeper: epoch });
    }
    case "refused":
      return down(read.said);
    case "unanswered":
      return down(
        read.reason === "timeout"
          ? `nothing heard for ${secondsOf(read.after)}s`
          : "its connection ended before it said anything"
      );
    default:
      return unhandled("read", read);
  }
}

/** This machine's agent, online on `version`, started after `agentSince`, and (when asked) holding its keeper. */
async function probeAgentRow(options: {
  agentSince: number;
  byMs?: number;
  hubStarts: HubStarts;
  installation: Pick<BinaryInstallation, "hubUrl" | "role">;
  machineId: string;
  requireCustody?: boolean;
  version: string;
}): Promise<Probed> {
  const { installation, machineId, version, agentSince } = options;
  // This machine's own row: the fleet's list is the person's (hub hub-auth.ts).
  const hub = installation.hubUrl;
  const asked = await askHub(
    `${hub}${hubPath(hubRoutes.api.agents({ machineId }))}`,
    hub,
    (client) => client.api.agents({ machineId }).get(),
    options.byMs
  );
  const silent = (what: string): Probed => ({
    kind: "problem",
    problem: {
      part: "agent",
      said: `this machine's agent is not registered with the hub on the new build (the hub ${what}; ${asked.said})`,
      hubSilent: installation.role !== "hub",
    },
  });
  switch (asked.kind) {
    case "cut":
      return asked;
    case "unanswered":
    case "failed":
      return silent("did not answer for its row");
    case "answered":
      break;
    default:
      unhandled("read", asked);
  }
  if (!(asked.status === 404 || (asked.status >= 200 && asked.status < 300))) {
    return silent("answered something other than its row");
  }
  const row = asked.value;
  const startedAt = row?.build?.startedAt ?? 0;
  const onBuild = row?.build?.version === version && startedAt > agentSince;
  // Asked after the row, so a row a hub just back answered is read as one.
  const justBack =
    installation.role !== "hub" &&
    (await hubJustBack(hub, options.hubStarts, options.byMs));
  // This build's agent was on the row and only its link is missing: an agent
  // that never got there, or is still away once the window every agent has is
  // over, is the build's, as below.
  if (justBack && onBuild && row?.status !== "online") {
    return silent(
      "has just started again, and this machine's agent is not back on it yet"
    );
  }
  if (!(onBuild && row?.status === "online")) {
    const unknown =
      asked.status === 404 ? "the hub knows no such machine" : undefined;
    const seen = row
      ? `its row says ${row.status} on ${row.build?.version ?? "no version"}`
      : (unknown ?? "no row came back");
    return own(
      "agent",
      `this machine's agent is not registered with the hub on the new build (${seen}; ${asked.said})`
    );
  }
  if (options.requireCustody && row.custody?.state !== "available") {
    return own(
      "keeper",
      `this machine's agent isn't connected to the process that keeps its sessions running (its row says ${row.custody?.state ?? "nothing about that connection"})`
    );
  }
  return healthy({ agent: startedAt });
}
