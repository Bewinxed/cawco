/**
 * The newest Claude models, read from models.dev as the hub starts and every
 * {@link RELEASES_READ_MS}, so a picker offers one Claude Code's own list does
 * not name yet (core claude-releases.ts). A read that failed keeps the last
 * one's; with none read, the lists are Claude Code's alone.
 */
import { fetchLive, QUIET_MS } from "@cawco/core/bounded";
import { claudeReleasesIn } from "@cawco/core/claude-releases";
import type { ModelInfo } from "@cawco/core/harness/kinds";
import { HOUR_MS, secondsOf } from "@cawco/core/time";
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

/** Reads the releases now and every {@link RELEASES_READ_MS} until the hub closes; `moved` runs with each read that differs from the last. */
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
  const once = Effect.tryPromise(readReleases).pipe(
    Effect.flatMap((releases) => Effect.sync(() => took(releases))),
    Effect.catch(({ cause }) =>
      Effect.sync(() => {
        const why = cause instanceof Error ? cause.message : String(cause);
        if (why !== failed) {
          failed = why;
          console.warn(
            `[hub] the newest Claude models weren't read from ${modelsDevUrl()} (${why}), so the last read's stand`
          );
        }
      })
    )
  );
  deps.lifetime.fork(
    "claude releases read",
    Effect.repeat(once, Schedule.fixed(RELEASES_READ_MS))
  );
};
