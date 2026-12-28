/**
 * The newest Claude models, read from models.dev as the hub starts and every
 * {@link RELEASES_READ_MS}, so a picker offers one Claude Code's own list does
 * not name yet (core claude-releases.ts). A read that failed keeps the last
 * one's, and is tried again sooner (core paced-read.ts); with none read, the
 * lists are Claude Code's alone.
 */
import { fetchLive, QUIET_MS } from "@cawco/core/bounded";
import { claudeReleasesIn } from "@cawco/core/claude-releases";
import type { ModelInfo } from "@cawco/core/harness/kinds";
import { pacedRead } from "@cawco/core/paced-read";
import { HOUR_MS, MINUTE_MS, secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { modelsDevUrl } from "@cawco/core/usage/pricing";
import { Effect, Schedule } from "effect";
import type { HubLifetimeShape } from "./lifetime";

/** How often models.dev is read. Ours: a new model reaches the pickers within the hour of its listing there. */
const RELEASES_READ_MS = HOUR_MS;

const readReleases = async (): Promise<ModelInfo[]> => {
  const read = await fetchLive(modelsDevUrl());
  if (read.kind === "unanswered") {
    throw new Error(`it went silent for ${secondsOf(QUIET_MS)} s`);
  }
  if (!read.value.ok) {
    throw new Error(`it answered ${read.value.status}`);
  }
  const releases = claudeReleasesIn(await read.value.json());
  if (!releases) {
    throw new Error("its answer names no Anthropic models");
  }
  return releases;
};

/** Keeps the releases read ({@link RELEASES_READ_MS}) until the hub closes; `moved` runs with each read that differs from the last. */
export const watchClaudeReleases = (deps: {
  lifetime: Pick<HubLifetimeShape, "fork">;
  moved: (releases: ModelInfo[]) => void;
}): void => {
  let last: ModelInfo[] = [];
  let failed: string | undefined;
  const took = (releases: ModelInfo[]): void => {
    failed = undefined;
    if (Bun.deepEquals(releases, last)) {
      return;
    }
    last = releases;
    console.info(
      `[hub] the newest Claude models are ${releases.map((one) => one.displayName).join(", ")}`
    );
    deps.moved(releases);
  };
  const missed = (error: unknown): void => {
    const why = error instanceof Error ? error.message : String(error);
    if (why !== failed) {
      failed = why;
      console.warn(
        `[hub] the newest Claude models weren't read from ${modelsDevUrl()} (${why}), so the last read's stand`
      );
    }
  };
  const read = pacedRead(RELEASES_READ_MS, readReleases);
  const ask = async (): Promise<void> => {
    const asked = await read();
    switch (asked.kind) {
      case "not-due":
        return;
      case "read":
        took(asked.value);
        return;
      case "failed":
        missed(asked.error);
        return;
      default:
        unhandled("read", asked);
    }
  };
  deps.lifetime.fork(
    "claude releases read",
    Effect.repeat(Effect.promise(ask), Schedule.spaced(MINUTE_MS))
  );
};
