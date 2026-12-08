/**
 * Design graphs built for the views that only show them (core
 * stage-build.ts), as the hub holds them: each artifact's build (its page
 * and each of its files' content hash) in `stage-builds/<artifact>.json`
 * under the artifacts root, and every file once by its content in
 * `stage-builds/blobs/<sha256>`, which the preview server answers on the
 * artifact's origin as `immutable` (preview-server/serve.ts `serveBuilt`).
 * A view touches the hub alone: no machine is asked for a file, and the
 * last build stands while its machine is away.
 *
 * A build is asked of the artifact's machine ({@link StageBuilds.ensure})
 * when the artifact is made or changed, when a decision page showing it
 * goes out, every {@link LOOK_MS} while a page showing it is open, and as a
 * Preview's page is asked for after nobody looked; the machine answers
 * that the build the hub holds stands (its inputs as they were) without
 * waking a stage, or builds anew. The files the hub doesn't hold yet are
 * read off the machine ({@link pull}); then the pages showing it take
 * their media again, and each Preview whose stories' keys moved loads the
 * new build.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { makeJoin } from "@cawco/core/effect/join";
import { shortId } from "@cawco/core/short-id";
import type {
  BuiltStories,
  MediaBuild,
  StageBuild,
  StageBuildAnswer,
  StageBuildFiles,
  StageBuildFilesAsk,
  StageBuilt,
} from "@cawco/core/stage-build";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect } from "effect";
import { sheetOf } from "./artifacts/served";
import type { ArtifactRow } from "./db/artifacts";
import type { HubLifetimeShape } from "./lifetime";
import {
  BLOBS,
  BUILDS,
  builtBlob,
  type HeldBuild,
  heldBuild,
  heldPath,
} from "./stage-builds-kept";

/** A hash the hub names a kept file by: sha256, hex. */
const HASH = /^[0-9a-f]{64}$/u;

/** How often a build shown on an open page is looked at: an edit reaches its Previews within this and its build. Our call: the brief's "within seconds". */
const LOOK_MS = 2000;

/** How many bytes of files one read asks of a machine at most: base64 in one control reply. Our call, well under the wire's 512 MB. */
const PULL_BYTES = 24 * 1024 * 1024;

/** How old a kept file no build names must be before it is let go: a file pulled for a build whose record isn't written yet is younger. Our call. */
const UNNAMED_KEPT_MS = 10 * 60 * 1000;

/** Why the hub's call to a stage was refused (artifact-events.ts `onStage`): its machine away, its workspace gone; in the refusal's own words. */
export interface StageCallRefused {
  refused: string;
}

/** The files `wanted` (each its name and size), grouped into reads of {@link PULL_BYTES} at most: one larger alone. */
function readsOf(wanted: [name: string, file: { size: number }][]): string[][] {
  const reads: string[][] = [];
  let size = Number.POSITIVE_INFINITY;
  for (const [name, file] of wanted) {
    if (size + file.size > PULL_BYTES) {
      reads.push([]);
      size = 0;
    }
    reads.at(-1)?.push(name);
    size += file.size;
  }
  return reads;
}

/** File `name` of a build as its machine sent it (`said`, base64), kept by its content's hash once it is checked against `hash`. */
function keepFile(
  name: string,
  said: string | undefined,
  hash: string | undefined
): void {
  if (said === undefined || !hash) {
    throw new Error(`its machine no longer holds ${name} of the build.`);
  }
  const bytes = Buffer.from(said, "base64");
  if (createHash("sha256").update(bytes).digest("hex") !== hash) {
    throw new Error(`${name} of the build arrived other than it was built.`);
  }
  const kept = builtBlob(hash);
  writeFileSync(`${kept}.part`, bytes);
  renameSync(`${kept}.part`, kept);
}

export interface StageBuildsDeps {
  /** The build asked of the artifact's machine (agent stage.ts `buildStage`), or the hub's refusal to reach it. */
  build: (
    at: string,
    ask: StageBuild
  ) => Promise<StageBuildAnswer | StageCallRefused>;
  /** Files of a build read off its machine (agent stage.ts `stageBuildFiles`). */
  files: (
    at: string,
    ask: StageBuildFilesAsk
  ) => Promise<StageBuildFiles | StageCallRefused>;
  lifetime: HubLifetimeShape;
  /** Artifact `id`'s build moved (a new one held, its first being made, or one failing): every page showing it takes its media again. */
  moved: (id: string) => void;
  row: (id: string) => ArtifactRow | undefined;
  /** The design graphs a decision page open on a screen now shows. */
  shown: () => string[];
}

export const createStageBuilds = (deps: StageBuildsDeps) => {
  mkdirSync(BLOBS, { recursive: true });
  /** Each build asked and not answered yet, by its artifact: an ask meanwhile joins it. */
  const running = makeJoin<string, HeldBuild | null>();
  /** When each artifact's build was last looked at and found standing or made: a look within {@link LOOK_MS} of it asks nothing. */
  const lookedAt = new Map<string, number>();
  /** Why each artifact's last build failed, while it has none held. */
  const failed = new Map<string, string>();
  /** The artifacts whose first build is being made. */
  const first = new Set<string>();

  /** The design graph `row` names that the hub builds: a project's states files, never a design folder's pages. */
  const builtSheet = (row: ArtifactRow | undefined) => {
    const sheet = row ? sheetOf(row) : null;
    return sheet && workspaceIdKindOf(sheet.workspace) !== "design"
      ? sheet
      : null;
  };

  /** The files of `built` the hub doesn't keep yet, read off its machine in reads of {@link PULL_BYTES} at most, each checked against its hash. */
  const pull = async (
    at: string,
    artifact: string,
    files: string[],
    built: StageBuilt
  ): Promise<void> => {
    const wanted = Object.entries(built.files).filter(
      ([, file]) => HASH.test(file.hash) && !existsSync(builtBlob(file.hash))
    );
    for (const names of readsOf(wanted)) {
      const read = await deps.files(at, {
        artifact,
        files,
        key: built.key,
        names,
      });
      if ("refused" in read) {
        throw new Error(read.refused);
      }
      for (const name of names) {
        keepFile(name, read.files[name], built.files[name]?.hash);
      }
    }
  };

  /** `built` kept as artifact `id`'s build, with the names of the build before it ({@link HeldBuild}). */
  const keep = (id: string, built: StageBuilt): HeldBuild => {
    const before = heldBuild(id);
    const names = Object.fromEntries(
      [
        ...Object.entries(before?.built.files ?? {}),
        ...Object.entries(built.files),
      ].map(([name, file]) => [name, file.hash])
    );
    const held: HeldBuild = { built, names };
    writeFileSync(`${heldPath(id)}.part`, JSON.stringify(held));
    renameSync(`${heldPath(id)}.part`, heldPath(id));
    return held;
  };

  /**
   * Every kept file no artifact's build names let go, past
   * {@link UNNAMED_KEPT_MS}; and the build of an artifact the hub no longer
   * holds.
   */
  const sweep = (): void => {
    const named = new Set<string>();
    for (const entry of readdirSync(BUILDS)) {
      if (!entry.endsWith(".json")) {
        continue;
      }
      const id = entry.slice(0, -".json".length);
      if (!deps.row(id)) {
        unlinkSync(join(BUILDS, entry));
        continue;
      }
      for (const hash of Object.values(heldBuild(id)?.names ?? {})) {
        named.add(hash);
      }
    }
    const now = Date.now();
    for (const blob of readdirSync(BLOBS)) {
      const path = join(BLOBS, blob);
      if (!named.has(blob) && now - statSync(path).mtimeMs > UNNAMED_KEPT_MS) {
        unlinkSync(path);
      }
    }
  };

  /** Artifact `id`'s build asked of its machine now, and what the hub holds after. */
  const buildNow = async (
    id: string,
    why: string
  ): Promise<HeldBuild | null> => {
    const row = deps.row(id);
    const sheet = builtSheet(row);
    const held = heldBuild(id);
    if (!sheet) {
      return held;
    }
    if (!(held || first.has(id))) {
      first.add(id);
      deps.moved(id);
    }
    const said = await deps.build(sheet.workspace, {
      artifact: id,
      files: sheet.files,
      ...(held ? { have: held.built.key } : {}),
    });
    const settled = (fault: string | null, after: HeldBuild | null) => {
      const was = failed.get(id) ?? null;
      const wasFirst = first.delete(id);
      if (fault === null || after) {
        failed.delete(id);
      } else {
        failed.set(id, fault);
      }
      if (wasFirst || was !== (failed.get(id) ?? null)) {
        deps.moved(id);
      }
      return after;
    };
    if ("refused" in said) {
      // Its machine away or its workspace gone: the build held stands, as the owner picked.
      return settled(said.refused, held);
    }
    if ("failed" in said) {
      console.warn(`[stage-builds] ${shortId(id)} (${why}): ${said.failed}`);
      return settled(said.failed, held);
    }
    lookedAt.set(id, Date.now());
    if ("fresh" in said) {
      return settled(null, held);
    }
    await pull(sheet.workspace, id, sheet.files, said.built);
    const now = keep(id, said.built);
    console.info(
      `[stage-builds] ${shortId(id)} built in ${said.built.ms} ms (${why}): ${Object.keys(said.built.files).length} files, key ${said.built.key}`
    );
    sweep();
    settled(null, now);
    if (held?.built.key !== now.built.key) {
      deps.moved(id);
    }
    return now;
  };

  /**
   * Artifact `id`'s build made current: joined with one running, and asked
   * of its machine unless it was looked at within {@link LOOK_MS}
   * (`force`: asked whatever). What the hub holds after; a build that
   * fails leaves the one held.
   */
  const ensure = (
    id: string,
    why: string,
    force = false
  ): Promise<HeldBuild | null> => {
    if (!force && Date.now() - (lookedAt.get(id) ?? 0) < LOOK_MS) {
      return Promise.resolve(heldBuild(id));
    }
    return running.runPromise(id, () =>
      buildNow(id, why).catch((error: unknown) => {
        const words = error instanceof Error ? error.message : String(error);
        console.warn(`[stage-builds] ${shortId(id)} (${why}): ${words}`);
        failed.set(id, words);
        deps.moved(id);
        return heldBuild(id);
      })
    );
  };

  // Each design graph an open page shows, looked at while it is open: an edit reaches its Previews.
  deps.lifetime.every("stage builds looked at", LOOK_MS, () => {
    for (const id of new Set(deps.shown())) {
      deps.lifetime.fork(
        "stage build looked at",
        Effect.promise(() => ensure(id, "a page showing it is open"))
      );
    }
  });

  return {
    ensure,
    /** Artifact `id`'s build made current and its stories as they stand: what a Preview's page is served from. */
    fresh: async (id: string): Promise<BuiltStories | null> =>
      (await ensure(id, "a Preview's page asked for"))?.built.stories ?? null,
    /** What a decision page's media says of artifact `id`'s build; none for an artifact the hub builds nothing of. */
    media: (id: string): MediaBuild | undefined => {
      if (!builtSheet(deps.row(id))) {
        return;
      }
      const held = heldBuild(id);
      if (held) {
        return { state: "built", stories: held.built.stories };
      }
      const why = failed.get(id);
      return why === undefined
        ? { state: "building" }
        : { state: "failed", why };
    },
  };
};
