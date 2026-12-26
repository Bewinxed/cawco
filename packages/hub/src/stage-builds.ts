/**
 * Design graphs built for the views that only show them (core
 * stage-build.ts), as the hub holds them: each artifact's build (its page
 * and each of its files' content hash) in `stage-builds/<artifact>.json`
 * under the artifacts root, and every file once by its content in
 * `stage-builds/blobs/<sha256>`, which the preview server answers on the
 * artifact's origin as `immutable` (preview-server/serve.ts `builtById`).
 * A view touches the hub alone: no machine is asked for a file, and the
 * last build stands while its machine is away.
 *
 * Neither brings back a workspace that retired (hub artifact-events.ts
 * `onStandingStage`): the build held stands while its tree is gone, as while
 * its machine is away, and the artifact changed from a live workspace builds
 * there again. A build in a session's own folder cuts that folder's stage
 * clone where none stands; a look reads the folder itself.
 *
 * A build is asked of the artifact's machine ({@link StageBuilds.changed})
 * as its agent works on it: when the artifact is made, changed or read, when
 * a decision page showing it goes out, and as a turn of its session's ends,
 * then in its machine's line where it neither waits on the person nor stands
 * on a screen ({@link StageBuilds.later}).
 * A person's view only looks ({@link StageBuilds.look}), as it opens and
 * every {@link LOOK_MS} while it stays open: the machine says how the files
 * the build held was built from stand, waking nothing, and an edit made
 * under an open view is built then, behind it, as is one found as a view
 * opens on a design whose files are its session's alone, and stays to be built until a
 * build has answered for it ({@link answeredFor}). A new build takes the place
 * of the one held only once its stories have drawn ({@link taken}): one that
 * compiles and throws is its session's to mend, and the person keeps the
 * last that drew. No view waits on a build of its files: a design is served the build held at once
 * (preview-server/serve.ts `builtById`), and a design with none yet is not
 * the person's until its first is held ({@link StageBuilds.standing}, which
 * the artifacts service waits on), nor a page, a quick pick or a reply's
 * design until the stories it shows are read at rest as well ({@link read}):
 * their read says the size each stands at and how it is drawn. The files the hub doesn't hold yet are read off the
 * machine ({@link pull}); then the pages showing it take their media again,
 * and each Preview whose stories' keys moved changes to the new build, the
 * old drawn until the new has.
 *
 * A build's files go once nothing can show them: as its artifact is deleted
 * ({@link remove}) the hub lets go of its record and every kept file no
 * other build names, and asks its machine to remove its copy (agent stage.ts
 * `dropStageBuild`), asked again every {@link DROP_MS} while that machine is
 * away; a build kept of an artifact the hub no longer holds goes the same
 * way at the next {@link sweep}. A workspace that retires takes its
 * machine's copies with its clone. While the artifact lives its last build
 * stands, on the hub and on its machine.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { makeJoin } from "@cawco/core/effect/join";
import { makeFolderSync } from "@cawco/core/folders";
import type { PageFaultReport } from "@cawco/core/page-faults";
import { storiesMissing } from "@cawco/core/reserved-shape";
import { shortId } from "@cawco/core/short-id";
import { BUILT_SINCE, fileStoryRef, storyRefOf } from "@cawco/core/stage";
import type {
  BuiltSheets,
  MediaBuild,
  StageBuild,
  StageBuildAnswer,
  StageBuildDrop,
  StageBuildDropped,
  StageBuildFiles,
  StageBuildFilesAsk,
  StageBuilt,
} from "@cawco/core/stage-build";
import {
  storiesHeld,
  storiesSteady,
  storiesUnread,
} from "@cawco/core/stage-build";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect, Option } from "effect";
import { graphBuildOf, sheetOf } from "./artifacts/served";
import type { ArtifactRow } from "./db/artifacts";
import type { HubLifetimeShape } from "./lifetime";
import {
  BLOBS,
  BUILDS,
  type BuiltAt,
  builtBlob,
  DROPPING,
  droppingOf,
  droppingPath,
  editsKept,
  type HeldBuild,
  heldBuild,
  heldPath,
  keepEdit,
  keepUnbuildable,
  unbuildable,
} from "./stage-builds-kept";

/** A hash the hub names a kept file by: sha256, hex. */
const HASH = /^[0-9a-f]{64}$/u;

/** When a build that never got to its design's code is asked again, each time longer: a machine too busy to install, a process killed under it. Ours. */
const AGAIN_MS = [30_000, 120_000, 600_000];
/** How often a build shown on an open page is looked at: an edit reaches its Previews within this and its build. Our call: the brief's "within seconds". */
const LOOK_MS = 2000;
/** A look asked this soon after the last was answered is of the same open: a view gone longer opened anew. Our call: five looks. */
const OPEN_MS = 5 * LOOK_MS;
/** How long after stories weren't read (no browser on their machine) a look at their build asks for them again: each ask tries to start one. Our call. */
const READ_AGAIN_MS = 60_000;

/** How long after a machine had no turn to walk a build's stories in a view of it asks again. Our call. */
const WALK_AGAIN_MS = 10 * 60_000;

/** How many bytes of files one read asks of a machine at most: base64 in one control reply. Our call, well under the wire's 512 MB. */
const PULL_BYTES = 24 * 1024 * 1024;

/** How old a kept file no build names must be before it is let go: a file pulled for a build whose record isn't written yet is younger. Our call. */
const UNNAMED_KEPT_MS = 10 * 60 * 1000;

/** How often a deleted artifact's build waiting on its machine is asked of it again, and the kept files are swept. Our call: a machine back is cleaned within a minute. */
const DROP_MS = 60 * 1000;

/** How a build is asked: `quiet`, in its machine's line, nobody waiting on it; `edited`, only where one of its files moved. */
interface AskedHow {
  edited?: boolean;
  quiet?: boolean;
}

/** How what a machine said of a build is kept: `edited`, as it was asked ({@link AskedHow}); its session `told` where its code is at fault, not where nobody is at work on it. */
interface CameHow {
  edited?: boolean;
  /** It was made where nobody waits on it, and so is what is read in it. */
  quiet?: boolean;
  told?: boolean;
}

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

/** What kept a build from being made: its machine or workspace `away`; something else than its code, as far as its machine says (`unstarted`: its project's install, its build's process); or its `code`. */
type Fault = "away" | "code" | "unstarted";

/** What kept the build its machine `said` this of from being made, and why; null where nothing did. */
const faultIn = (
  said: StageBuildAnswer | StageCallRefused
): { at: Fault; why: string } | null => {
  if ("refused" in said) {
    return { at: "away", why: said.refused };
  }
  if ("gone" in said) {
    // Its workspace retired, never cut again for a look.
    return { at: "away", why: said.gone };
  }
  if (!("failed" in said)) {
    return null;
  }
  if (said.routeless) {
    // Its machine's agent is older than such builds: nothing is said of its code, and it is asked again as a machine that comes back is.
    return { at: "away", why: artifactToolWords.machineTooOld };
  }
  return { at: said.inCode ? "code" : "unstarted", why: said.failed };
};

/** What one ask of a build came to: why none was made, null where one stands. */
export interface BuildRan {
  /** Its machine was away, or its workspace is gone: nothing was asked of its code. */
  away?: true;
  /** A quiet build its machine had no room for: nothing began. */
  busy?: true;
  fault: string | null;
  /** Its project didn't install, its build's process ended, or the asking failed: the fault says nothing of its code (core `StageBuildAnswer`). */
  unstarted?: true;
}

/**
 * How a design stands for a view that shows its build: `built`, one held
 * that has every story asked of it; else why none is, `away` where its
 * machine or workspace couldn't be asked.
 */
export type BuildStanding =
  | { built: true }
  | {
      away?: true;
      built: false;
      /** Nothing says its code is why ({@link Fault}): it is tried again by itself, and its session isn't woken for it. */
      unstarted?: true;
      why: string;
    };

/** What a view needs of a design's build. */
export interface BuildView {
  /** The stories it shows are read at rest first: a page's, a quick pick's, a reply's design's; a design graph's own view needs none. */
  read?: boolean;
  /** The stories it names, as a Preview does; none: every one. */
  stories?: readonly string[];
}

export interface StageBuildsDeps {
  /** The build asked of the artifact's machine (agent stage.ts `buildStage`), or the hub's refusal to reach it. */
  build: (
    at: string,
    ask: StageBuild
  ) => Promise<StageBuildAnswer | StageCallRefused>;
  /** A deleted artifact's build removed from its machine (agent stage.ts `dropStageBuild`); `{ dropped: false }` where its workspace is gone, never brought back for it; the refusal while its machine is away. */
  drop: (
    at: string,
    ask: StageBuildDrop
  ) => Promise<StageBuildDropped | StageCallRefused>;
  /** Artifact `id` can't be drawn as its session's last work on it left it, its code not building or a story of it throwing: `why`, or null once it can. */
  failing: (id: string, why: string | null) => void;
  /** Files of a build read off its machine (agent stage.ts `stageBuildFiles`). */
  files: (
    at: string,
    ask: StageBuildFilesAsk
  ) => Promise<StageBuildFiles | StageCallRefused>;
  /** Artifact `id`'s graph is drawn from build `key`, a new one. */
  graphed: (id: string, key: string) => void;
  lifetime: HubLifetimeShape;
  /** Artifact `id`'s build moved (a new one held, its first being made, or one failing): every page showing it takes its media again. */
  moved: (id: string) => void;
  row: (id: string) => ArtifactRow | undefined;
  /** The design graphs on a screen now: open in a panel, or shown by an open decision page. */
  shown: () => string[];
  /** How the files of artifact `id` stand now, as a look found them: `files`, the key of the build held while they are what it was made from, else a word for each other way; `edited`, an edit has moved them as a panel stood open on it. */
  stands: (id: string, files: string, edited: boolean) => void;
  /** A story of an artifact's build held threw as its machine drew it: told its session as one a person's page meets is (artifacts/service.ts `pageFault`). */
  threw: (report: PageFaultReport) => void;
}

export const createStageBuilds = (deps: StageBuildsDeps) => {
  makeFolderSync(BLOBS);
  makeFolderSync(DROPPING);
  /** Each build asked and not answered yet, by its artifact: an ask meanwhile joins it. */
  const running = makeJoin<string, BuildRan>();
  /** The designs whose files moved while a build of them ran, which may have read them before: built once more as it ends. */
  const buildAgain = new Set<string>();
  /** Each look asked and not answered yet, by its artifact. */
  const looking = makeJoin<string, void>();
  /** How each design's files stood as it was last looked at, by its artifact, and when: another answer in the looks of one open is an edit made under it. */
  const stoodAt = new Map<string, { at: number; how: string }>();
  /** Each design's stories being read ({@link read}), by its artifact. */
  const reading = makeJoin<string, void>();
  /** When each artifact's build was last looked at and found standing or made: a look within {@link LOOK_MS} of it asks nothing. */
  const lookedAt = new Map<string, number>();
  /** Why each artifact's last build failed, while it holds none its graph is drawn from, and what was at fault ({@link Fault}). */
  const failed = new Map<string, { at: Fault; why: string }>();
  /** Why each artifact's stories were last not read, and when: said once, and a look asks again {@link READ_AGAIN_MS} on. */
  const notRead = new Map<string, { at: number; why: string }>();
  /** Each story (`file:Story`) a view asked to have read of each artifact's build, kept so a look asks again for one that couldn't be: a page may name one its graph does not. */
  const askedFor = new Map<string, Set<string>>();
  /** The build of each artifact its machine was last asked to walk ({@link steadyAsked}), and, where it had no turn for it, when a view may ask again. */
  const walked = new Map<string, { again: number; key: string }>();
  /** The artifacts whose first build is being made. */
  const first = new Set<string>();
  /** The edit made under an open view of each design and not built yet, by its artifact: a new one for each, so a build asked before it was found doesn't answer for it ({@link answeredFor}). Kept beside the builds too, so one found before the hub was started again is asked for by the next look. */
  const edits = new Map(editsKept().map((id) => [id, Symbol(id)]));
  /** How often each artifact's build was asked again since anyone last asked it ({@link tryAgain}), and those whose next ask waits. */
  const tries = new Map<string, number>();
  const retrying = new Set<string>();
  /** The designs built where nobody waits on them, from when their files may have moved until that build is made ({@link later}); `viewed`, a view of one has it built at once instead. */
  const owed = new Map<string, { viewed: boolean }>();

  /** The design graph `row` names whose stories other views draw from its build: a project's states files, never a design folder's pages, which only its own graph shows. */
  const builtSheet = (row: ArtifactRow | undefined) => {
    const sheet = row ? sheetOf(row) : null;
    return sheet && workspaceIdKindOf(sheet.workspace) !== "design"
      ? sheet
      : null;
  };

  /** The design graph artifact `id` is, of states files or of a folder's pages: what the hub has built; null for any other. */
  const graphOf = (id: string) => {
    const row = deps.row(id);
    const sheet = row ? sheetOf(row) : null;
    return row && sheet ? { ...sheet, row } : null;
  };

  /** The stories artifact `id`'s graph names (core `CanvasSpec.named`), each as `file:Story`; none for one that loads whole files. */
  const graphNames = (id: string): string[] =>
    Object.entries(builtSheet(deps.row(id))?.spec.named ?? {}).flatMap(
      ([file, own]) => own.map((story) => fileStoryRef(file, story))
    );

  /** The stories a view of artifact `id` may show of `built`, each as `file:Story`: those its graph names, every one of a states file it names none of, those a view asked for ({@link askedFor}), and those read in the build `before` it. */
  const shownOf = (
    id: string,
    built: StageBuilt,
    before: StageBuilt | undefined
  ): Set<string> => {
    const named = builtSheet(deps.row(id))?.spec.named ?? {};
    const asked = askedFor.get(id);
    return new Set(
      storiesHeld(built.stories, []).flatMap(({ file, story }) => {
        const ref = fileStoryRef(file, story);
        const shown =
          (named[file]?.includes(story) ?? true) ||
          asked?.has(ref) ||
          before?.sizes?.[file]?.[story];
        return shown ? [ref] : [];
      })
    );
  };

  /** Whether the build held of design `id` is one its graph is drawn from, by this CawCo's canvas. */
  const drawsGraph = (id: string): boolean => {
    const row = deps.row(id);
    return row !== undefined && graphBuildOf(row) !== null;
  };

  /** Build `built` with the stories `shown` drawn in it: each never read, and, but at a turn's end that wrote nothing (`edited`), each known to throw once more, as what it threw may have passed. */
  const drawnFirst = async (
    id: string,
    at: BuiltAt,
    built: StageBuilt,
    shown: ReadonlySet<string>,
    { edited, quiet }: Pick<CameHow, "edited" | "quiet">
  ): Promise<StageBuilt> => {
    const left = [
      ...storiesUnread(built, []),
      ...(edited ? [] : Object.keys(built.threw ?? {})),
    ].filter((ref) => shown.has(ref));
    return left.length > 0 ? await readIn(id, at, built, left, quiet) : built;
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

  /** `built` kept as artifact `id`'s build, made at `at`, with the names of the build before it ({@link HeldBuild}). */
  const keep = (id: string, built: StageBuilt, at: BuiltAt): HeldBuild => {
    const before = heldBuild(id);
    // The same build with more of it read keeps the names it stands with: the one before it may still be open.
    const names =
      before?.built.key === built.key
        ? before.names
        : Object.fromEntries(
            [
              ...Object.entries(before?.built.files ?? {}),
              ...Object.entries(built.files),
            ].map(([name, file]) => [name, file.hash])
          );
    // Found by a walk that ended while another read of it was on its way.
    const steady =
      built.steady ??
      (before?.built.key === built.key ? before.built.steady : undefined);
    const held: HeldBuild = {
      at,
      built: { ...built, ...(steady ? { steady } : {}) },
      names,
    };
    writeFileSync(`${heldPath(id)}.part`, JSON.stringify(held));
    renameSync(`${heldPath(id)}.part`, heldPath(id));
    return held;
  };

  /** Artifact `id` has no edit to be built any more. */
  const dropEdit = (id: string): void => {
    edits.delete(id);
    keepEdit(id, false);
  };

  /**
   * Artifact `id`'s build let go on the hub: its record, its machine's copy
   * left to be removed ({@link DROPPING}, where it was made: `at`, else as
   * the record says), and every file of it named now in `released`, which
   * the sweep after lets go at once.
   */
  const letGo = (
    id: string,
    at: BuiltAt | undefined,
    released: Set<string>
  ): void => {
    const held = heldBuild(id);
    const made = held?.at ?? at;
    if (made) {
      writeFileSync(`${droppingPath(id)}.part`, JSON.stringify(made));
      renameSync(`${droppingPath(id)}.part`, droppingPath(id));
    }
    for (const hash of Object.values(held?.names ?? {})) {
      released.add(hash);
    }
    rmSync(heldPath(id), { force: true });
    keepUnbuildable(id, null);
    buildAgain.delete(id);
    lookedAt.delete(id);
    stoodAt.delete(id);
    dropEdit(id);
    failed.delete(id);
    notRead.delete(id);
    walked.delete(id);
    askedFor.delete(id);
    first.delete(id);
  };

  /**
   * Every kept file no artifact's build names let go: one a build let go
   * just named (`released`) at once, any other past {@link UNNAMED_KEPT_MS}
   * (a file pulled for a build whose record isn't written yet is younger);
   * and the build of an artifact the hub no longer holds, its machine's
   * copy left to be removed.
   */
  const sweep = (released = new Set<string>()): void => {
    const named = new Set<string>();
    for (const entry of readdirSync(BUILDS)) {
      if (!entry.endsWith(".json")) {
        continue;
      }
      const id = entry.slice(0, -".json".length);
      if (!deps.row(id)) {
        letGo(id, undefined, released);
        continue;
      }
      for (const hash of Object.values(heldBuild(id)?.names ?? {})) {
        named.add(hash);
      }
    }
    const now = Date.now();
    for (const blob of readdirSync(BLOBS)) {
      const path = join(BLOBS, blob);
      if (
        !named.has(blob) &&
        (released.has(blob) || now - statSync(path).mtimeMs > UNNAMED_KEPT_MS)
      ) {
        rmSync(path, { force: true });
      }
    }
  };

  /**
   * Each deleted artifact's build its machine still holds, asked of it to
   * remove ({@link DROPPING}): once a build running for it ends, so none is
   * written after; a record goes once the machine answered, whether a copy
   * stood or its workspace is gone, and stays for the next ask while the
   * machine is away.
   */
  const dropAway = async (): Promise<void> => {
    for (const entry of readdirSync(DROPPING)) {
      if (!entry.endsWith(".json")) {
        continue;
      }
      const id = entry.slice(0, -".json".length);
      const at = droppingOf(id);
      if (!at) {
        rmSync(join(DROPPING, entry), { force: true });
        continue;
      }
      await deps.lifetime.run(
        running.peek(id).pipe(Effect.orElseSucceed(() => Option.none()))
      );
      const said = await deps.drop(at.workspace, {
        artifact: id,
        files: at.files,
      });
      if ("refused" in said) {
        continue;
      }
      rmSync(droppingPath(id), { force: true });
      console.info(
        `[stage-builds] ${shortId(id)}'s build ${said.dropped ? "removed from" : "already gone from"} its machine`
      );
    }
  };

  /** Build `built` of artifact `id`, made at `at`, with `stories` (`file:Story`) of it read at rest (agent stage.ts `readNow`): as its machine answers it, or as it is where that couldn't. `quiet`: nobody waits on it. */
  const readIn = async (
    id: string,
    at: BuiltAt,
    built: StageBuilt,
    stories: string[],
    quiet = false
  ): Promise<StageBuilt> => {
    const said = await deps.build(at.workspace, {
      artifact: id,
      files: at.files,
      have: built.key,
      ...(quiet ? { quiet: true } : {}),
      read: stories,
    });
    const now =
      "built" in said && said.built.key === built.key ? said.built : built;
    // One its machine answers and says nothing of (its tree gone, another build standing there, an older daemon) waits as a refused one does, never asked again at every look.
    const why =
      ("refused" in said && said.refused) ||
      ("failed" in said && said.failed) ||
      ("gone" in said && said.gone) ||
      (storiesUnread(now, stories).length > 0 &&
        "its machine answered with some of them still unread.");
    if (why && notRead.get(id)?.why !== why) {
      console.warn(`[stage-builds] ${shortId(id)}'s stories not read: ${why}`);
    }
    if (why) {
      notRead.set(id, { at: Date.now(), why });
    } else {
      notRead.delete(id);
    }
    return now;
  };

  /** The stories a view of `stories` shows of artifact `id`'s build held that were never read (core `storiesUnread`); none where it holds no build. */
  const unread = (id: string, stories: readonly string[]): string[] => {
    const held = heldBuild(id);
    return held ? storiesUnread(held.built, stories) : [];
  };

  /**
   * The stories a view of `stories` shows of artifact `id`'s build held,
   * read at rest: one read of a design at a time, so a view that asks while
   * another's runs waits for that and asks what it left. Ends once each was
   * read, or a read couldn't be made, its own or the one it waited for, so
   * views opened together where no browser starts try one launch between
   * them: whoever waits goes on either way, and a story with no size is
   * shown in a frame. `quiet`: nobody waits on it.
   */
  const read = async (
    id: string,
    stories: readonly string[],
    quiet = false
  ): Promise<void> => {
    askedFor.set(
      id,
      new Set([...(askedFor.get(id) ?? []), ...unread(id, stories)])
    );
    for (let ended = false; !ended && unread(id, stories).length > 0;) {
      const own = !reading.isRunning(id);
      const key = heldBuild(id)?.built.key;
      await reading.runPromise(id, async () => {
        const held = heldBuild(id);
        const sheet = builtSheet(deps.row(id));
        const at = held?.at ?? sheet;
        if (!(held && at)) {
          return;
        }
        const now = await readIn(
          id,
          at,
          held.built,
          unread(id, stories),
          quiet
        );
        if (
          now !== held.built &&
          heldBuild(id)?.built.key === now.key &&
          deps.row(id)
        ) {
          keep(id, now, { workspace: at.workspace, files: at.files });
          deps.moved(id);
          tellThrown(id, held.built, now);
        }
      });
      // Its own read, of the build that still stands, is all there is to wait for.
      ended = notRead.has(id) || (own && heldBuild(id)?.built.key === key);
    }
  };

  /** What an ask of artifact `id`'s build came to, kept: `fault`, why none was made, and what was `at` fault, stands only while its graph is drawn from no build held ({@link drawsGraph}), so no look asks for the same failure again; the pages showing it told where that moved. */
  const settled = (
    id: string,
    fault: string | null,
    at: Fault = "code"
  ): BuildRan => {
    const was = failed.get(id)?.why;
    const wasFirst = first.delete(id);
    if (fault === null || drawsGraph(id)) {
      failed.delete(id);
    } else {
      failed.set(id, { at, why: fault });
    }
    if (wasFirst || was !== failed.get(id)?.why) {
      deps.moved(id);
    }
    return {
      fault,
      ...(at === "away" ? { away: true } : {}),
      ...(at === "unstarted" ? { unstarted: true } : {}),
    };
  };

  /** The stories artifact `id`'s graph names, those a view asked for ({@link askedFor}), and those an older build left with no size (core `StageBuilt.unsized`), read behind whoever asked, where any never was ({@link read}); one its machine couldn't read just now waits out {@link READ_AGAIN_MS}, or the next view opened ({@link opened}). `quiet`: nobody waits on it. */
  const readAsked = (id: string, quiet = false): void => {
    const asked = [
      ...graphNames(id),
      ...(askedFor.get(id) ?? []),
      ...(heldBuild(id)?.built.unsized ?? []),
    ];
    const waited = Date.now() - (notRead.get(id)?.at ?? 0) >= READ_AGAIN_MS;
    if (waited && asked.length > 0 && unread(id, asked).length > 0) {
      deps.lifetime.fork(
        "stage build's stories read",
        Effect.promise(() => read(id, asked, quiet))
      );
    }
  };

  /**
   * A frame drawing `stories` of artifact `id` was opened, on whatever page
   * holds it: each never read is asked for now, however lately its machine
   * couldn't read one. A story read at rest stands in the page itself, so an
   * open page asks this again only as it is opened again.
   */
  const opened = (id: string, stories: readonly string[]): void => {
    if (stories.length > 0 && unread(id, stories).length > 0) {
      deps.lifetime.fork(
        "stage build's stories read",
        Effect.promise(() => read(id, stories))
      );
    }
  };

  /** Which of `stories` of artifact `id`'s build its machine, `at`, found steady (`found.steady`, `ms` after it was asked) kept with the build, where that is still the one held. */
  const steadyFound = (
    id: string,
    at: BuiltAt,
    stories: readonly string[],
    { key, steady = {} }: StageBuilt,
    ms: number
  ): void => {
    const now = heldBuild(id);
    if (now?.built.key !== key || !deps.row(id)) {
      return;
    }
    keep(id, { ...now.built, steady }, at);
    const apart = stories.flatMap((ref) => {
      const is = steady[ref];
      return is && is !== true
        ? [`${ref}${is.after ? ` after ${is.after}` : ""}: ${is.apart}`]
        : [];
    });
    console.info(
      `[stage-builds] ${shortId(id)}: ${storiesSteady(steady).length} of ${stories.length} stories follow one another in one document (known ${Math.round(ms / 1000)} s after it was asked)${apart.length > 0 ? `; apart: ${apart.join("; ")}` : ""}`
    );
  };

  /**
   * Which stories of artifact `id`'s graph draw the same whichever stood
   * before (core `StageBuilt.steady`) asked of its machine, once for each
   * build: found behind whoever looks at it, by drawing them one after
   * another, and kept with the build, so the graph opens no more documents
   * than it needs from its next switch on. Its machine does it in what it has
   * to spare, and off its battery only for a design somebody has open
   * (`viewed`). Until then, and where it can't tell, each seeded story is
   * drawn in a document of its own, as ever.
   */
  const steadyAsked = (id: string, viewed: boolean): void => {
    const held = heldBuild(id);
    const at = held?.at;
    const last = walked.get(id);
    if (
      !(held && at && drawsGraph(id)) ||
      (last?.key === held.built.key && !(viewed && Date.now() >= last.again)) ||
      !held.built.page?.seeds.length
    ) {
      return;
    }
    const { key, steady } = held.built;
    const stories = [...shownOf(id, held.built, undefined)];
    if (stories.length < 2 || stories.every((ref) => steady?.[ref])) {
      return;
    }
    walked.set(id, { again: Number.POSITIVE_INFINITY, key });
    deps.lifetime.fork(
      "a design's stories walked",
      Effect.promise(async () => {
        const began = Date.now();
        const said = await deps.build(at.workspace, {
          artifact: id,
          files: at.files,
          have: key,
          ...(viewed ? {} : { quiet: true }),
          read: [],
          steady: stories,
        });
        if ("busy" in said) {
          // One that ran off its battery with no view open is asked again by the first; one too busy, by a view a while on.
          walked.set(id, {
            again: viewed ? Date.now() + WALK_AGAIN_MS : 0,
            key,
          });
        } else if ("built" in said && said.built.steady) {
          steadyFound(id, at, stories, said.built, Date.now() - began);
        } else if ("failed" in said) {
          console.warn(
            `[stage-builds] ${shortId(id)}'s stories not walked: ${said.failed}`
          );
        }
      })
    );
  };

  /** Artifact `id`'s session told of each story that threw as its build held was read, and hadn't in what was known of it (`before`). */
  const tellThrown = (
    id: string,
    before: StageBuilt,
    { key, threw = {} }: StageBuilt
  ): void => {
    const row = deps.row(id);
    for (const [ref, message] of Object.entries(threw)) {
      if (row && before.threw?.[ref] === undefined) {
        deps.threw({
          artifact: id,
          build: key,
          fault: {
            kind: "error",
            column: null,
            file: null,
            line: null,
            message,
            source: null,
            stories: [ref],
          },
          revision: row.revision,
        });
      }
    }
  };

  /**
   * Build `built` of artifact `id`, made at `at`, taken as the one held,
   * once it is known to draw: each story a view may show ({@link shownOf})
   * read in it first, so no view changes how one is drawn while its new
   * read comes, and one that throws keeps the build out ({@link brokenIn}):
   * the one held stands, and its session is told. A build with nothing to
   * keep in its place is taken at once and read behind: a design's first,
   * and one whose build held this CawCo's canvas can't draw. So is one its
   * machine has no browser to read: nothing says it throws.
   */
  const taken = async (
    id: string,
    why: string,
    at: BuiltAt,
    built: StageBuilt,
    { edited, quiet, told }: CameHow
  ): Promise<BuildRan> => {
    const held = heldBuild(id);
    const shown = shownOf(id, built, held?.built);
    const drawn = held
      ? await drawnFirst(id, at, built, shown, { edited, quiet })
      : built;
    const broken = held && drawsGraph(id) && brokenIn(held.built, drawn, shown);
    if (broken) {
      console.warn(
        `[stage-builds] ${shortId(id)} (${why}): build ${built.key} not taken, build ${held.built.key} stands: ${broken}`
      );
      if (told) {
        deps.failing(id, broken);
      }
      return settled(id, broken);
    }
    await pull(at.workspace, id, at.files, built);
    // Deleted while it built: nothing shows it, so nothing of it is kept (the sweep lets go of what was pulled).
    if (!deps.row(id)) {
      return { fault: null };
    }
    const now = keep(id, drawn, at);
    keepUnbuildable(id, null);
    deps.failing(id, null);
    if (built.canvas || built.pages) {
      deps.graphed(id, built.key);
    }
    console.info(
      `[stage-builds] ${shortId(id)} built in ${built.ms} ms (${why}): ${Object.keys(built.files).length} files, key ${built.key}`
    );
    sweep();
    const ran = settled(id, null);
    if (held?.built.key !== now.built.key) {
      deps.moved(id);
    }
    notRead.delete(id);
    readAsked(id, quiet);
    if (told) {
      steadyAsked(id, deps.shown().includes(id));
      if (!held) {
        opened(id, [...shown]);
      }
    }
    return ran;
  };

  /** What keeps build `drawn` from the place of build `held`, in its session's words: each of the stories `shown` that threw in it and isn't known to have in the one held, what it threw; null where none did. */
  const brokenIn = (
    held: StageBuilt,
    drawn: StageBuilt,
    shown: ReadonlySet<string>
  ): string | null => {
    const saying = new Map<string, string[]>();
    for (const [ref, message] of Object.entries(drawn.threw ?? {})) {
      const before =
        held.threw?.[ref] !== undefined || held.unreadable?.includes(ref);
      if (shown.has(ref) && !before) {
        saying.set(message, [
          ...(saying.get(message) ?? []),
          storyRefOf(ref).story,
        ]);
      }
    }
    return saying.size === 0
      ? null
      : [...saying]
          .map(([message, stories]) =>
            stageRenderWords.buildThrew(stories, message)
          )
          .join("\n");
  };

  /** Artifact `id`'s build, of the files at `at`, asked of its machine: `quiet`, in the machine's line; `edited`, only where one of them moved. */
  const asked = (
    id: string,
    at: BuiltAt,
    { edited = false, quiet = false }: AskedHow = {}
  ) => {
    const held = heldBuild(id);
    return deps.build(at.workspace, {
      artifact: id,
      files: at.files,
      ...(edited ? { edited } : {}),
      ...(held ? { have: held.built.key } : {}),
      ...(quiet ? { quiet } : {}),
    });
  };

  /** Artifact `id`'s build asked of its machine now, and what came of it ({@link came}). */
  const buildNow = async (
    id: string,
    why: string,
    edited = false
  ): Promise<BuildRan> => {
    const sheet = graphOf(id);
    if (!sheet) {
      return { fault: null };
    }
    if (!(heldBuild(id) || first.has(id))) {
      first.add(id);
      deps.moved(id);
    }
    return await came(id, why, sheet, await asked(id, sheet, { edited }), {
      edited,
    });
  };

  /** What artifact `id`'s machine `said` of its build, of the files at `sheet`, kept: its session told where its code doesn't build any more, whatever build stands. */
  const came = async (
    id: string,
    why: string,
    sheet: BuiltAt,
    said: Awaited<ReturnType<typeof asked>>,
    { edited = false, quiet = false, told = true }: CameHow = {}
  ): Promise<BuildRan> => {
    const held = heldBuild(id);
    if ("busy" in said) {
      return { busy: true, fault: null };
    }
    const fault = faultIn(said);
    if (fault) {
      const { at, why: words } = fault;
      if (at !== "away") {
        console.warn(`[stage-builds] ${shortId(id)} (${why}): ${words}`);
      }
      // Its session hears of its own code alone, and one nobody is at work on (`told` false) tells no one: its next view says so.
      if (at === "code" && held && told) {
        deps.failing(id, words);
      }
      if (at === "unstarted" && told) {
        tryAgain(id);
      }
      // The build held stands, as the owner picked.
      return settled(id, words, at);
    }
    lookedAt.set(id, Date.now());
    if (!("built" in said)) {
      deps.failing(id, null);
      // The one held stands. Its machine had no browser as it was built, and may have one now.
      readAsked(id);
      return settled(id, null);
    }
    return await taken(
      id,
      why,
      { workspace: sheet.workspace, files: sheet.files },
      said.built,
      { edited, quiet, told }
    );
  };

  /**
   * Artifact `id`'s build made current: joined with one running, and asked
   * of its machine unless it was looked at within {@link LOOK_MS}
   * (`force`: asked whatever). What came of it; a build that fails leaves
   * the one held.
   */
  const ensure = async (
    id: string,
    why: string,
    force = false
  ): Promise<BuildRan> => {
    if (!force && Date.now() - (lookedAt.get(id) ?? 0) < LOOK_MS) {
      return { fault: null };
    }
    return await joined(id, why, edits.get(id), () => buildNow(id, why));
  };

  /**
   * Artifact `id` built where nobody waits on it, its session `told` where
   * its code doesn't build. It
   * may stand in its machine's line for an hour, so until its answer comes
   * any other build of the design goes ahead of it; one under way then is
   * newer, and is the one taken.
   */
  const quietly = async (
    id: string,
    why: string,
    { edited = false, told }: { edited?: boolean; told: boolean }
  ): Promise<BuildRan> => {
    const sheet = graphOf(id);
    if (!sheet) {
      return { fault: null };
    }
    const edit = edits.get(id);
    const said = await asked(id, sheet, { edited, quiet: true }).catch(
      (error: unknown) => ({
        refused: error instanceof Error ? error.message : String(error),
      })
    );
    return await joined(id, why, edit, () =>
      came(id, why, sheet, said, { edited, quiet: true, told })
    );
  };

  /**
   * What a build of artifact `id` came to (`ran`), asked once `edit` had been
   * found: it is built, or its files are back as they were, or the build read
   * it and its code doesn't build or throws, which is its agent's to mend. Any
   * other end says nothing of it, and it stays to be built. A look never ends one:
   * its machine answers `fresh` too where it has no word of what the build
   * held was built from.
   */
  const answeredFor = (
    id: string,
    edit: symbol | undefined,
    ran: BuildRan
  ): void => {
    const unanswered = ran.busy || ran.away || ran.unstarted;
    if (edit && !unanswered && edits.get(id) === edit) {
      dropEdit(id);
    }
  };

  /** `run` as artifact `id`'s one build under way, or the one that is; its files having moved meanwhile, one more after it. `edit`: the one that stood to be built as it was asked. */
  const joined = async (
    id: string,
    why: string,
    edit: symbol | undefined,
    run: () => Promise<BuildRan>
  ): Promise<BuildRan> => {
    const ran = await running.runPromise(id, async () => {
      const ended = await run().catch((error: unknown): BuildRan => {
        const words = error instanceof Error ? error.message : String(error);
        console.warn(`[stage-builds] ${shortId(id)} (${why}): ${words}`);
        failed.set(id, { at: "unstarted", why: words });
        tryAgain(id);
        deps.moved(id);
        return { fault: words, unstarted: true };
      });
      answeredFor(id, edit, ended);
      return ended;
    });
    if (!ran.unstarted) {
      tries.delete(id);
    }
    if (buildAgain.delete(id)) {
      deps.lifetime.fork(
        "a design built again",
        Effect.promise(() => changed(id, "its files moved as it was built"))
      );
    }
    return ran;
  };

  /** Artifact `id`'s files have moved, or may have: its build made current as they stand now, one more made after any that was under way. */
  const changed = async (id: string, why: string): Promise<void> => {
    tries.delete(id);
    if (running.isRunning(id)) {
      buildAgain.add(id);
      return;
    }
    await ensure(id, why, true);
  };

  /** Of {@link owed}, those whose files may have moved since the build under way was asked. */
  const owedAgain = new Set<string>();
  /** Artifact `id`'s files may have moved, and nobody waits on it: built in its machine's line, once however often that is said before it begins. */
  const later = async (
    id: string,
    why: string,
    edited: boolean
  ): Promise<void> => {
    owedAgain.add(id);
    if (owed.has(id)) {
      return;
    }
    owed.set(id, { viewed: false });
    while (owedAgain.delete(id)) {
      const { busy } = await quietly(id, why, { edited, told: true });
      if (busy) {
        owedAgain.add(id);
      }
    }
    owed.delete(id);
  };

  /**
   * Artifact `id`'s session ended a turn: built where that moved one of its
   * files, or it has no build its graph is drawn from; one whose code failed
   * is tried again once something was written where its session works. Never
   * for a newer CawCo alone: a build of an older one draws as it did, and the first turn
   * after an update built every design its session ever made (2026-12-26:
   * twenty at once). `wanted`, by the person or a screen: at once, else
   * where nobody waits on it ({@link later}).
   */
  const turned = async (
    id: string,
    why: string,
    wanted: boolean
  ): Promise<void> => {
    const sheet = graphOf(id);
    if (!sheet) {
      return;
    }
    tries.delete(id);
    // One held that this CawCo's canvas can't draw is made anew, edited or not.
    const edited = !heldBuild(id) || graphBuildOf(sheet.row) !== null;
    if (!wanted) {
      await later(id, why, edited);
      return;
    }
    if (running.isRunning(id)) {
      buildAgain.add(id);
      return;
    }
    await joined(id, why, edits.get(id), () => buildNow(id, why, edited));
  };

  /**
   * When artifact `id`'s build that never got to its code is asked again. As
   * it fails: {@link AGAIN_MS} on, longer each time, and past the last not by
   * itself; its next edit, turn or page opened asks, and begins the count
   * anew. As a view `looks` at a design with an edit still to be built: at
   * once where no try has failed since (its machine was away and answers
   * now, or the hub was started again), and past the last wait that long
   * again, for as long as one looks.
   */
  const tryAgain = (id: string, looks = false): void => {
    const tried = tries.get(id) ?? 0;
    const looked = tried === 0 ? 0 : AGAIN_MS.at(-1);
    const wait = looks ? looked : AGAIN_MS[tried];
    if (wait === undefined || retrying.has(id)) {
      return;
    }
    if (!looks) {
      tries.set(id, tried + 1);
    }
    retrying.add(id);
    deps.lifetime.after("a design's build tried again", wait, () => {
      retrying.delete(id);
      deps.lifetime.fork(
        "a design's build tried again",
        Effect.promise(() => ensure(id, "its last build never ended", true))
      );
    });
  };

  /** The edit of artifact `id` that stands to be built ({@link edits}) built now, behind whoever found it or opened the design. */
  const buildEdit = (id: string, why: string): void => {
    deps.lifetime.fork(
      "an edited design built",
      Effect.promise(() => changed(id, why))
    );
  };

  /** Whether artifact `id`'s files are its session's alone (its workspace, or the folder the hub keeps of it), never a folder whose other sessions' commits move them too. */
  const ownFiles = (id: string): boolean => {
    const at = graphOf(id)?.workspace;
    return at !== undefined && workspaceIdKindOf(at) !== "place";
  };

  /**
   * How a look at artifact `id`'s build `key`, asked at `askedAt`, found the
   * files it was built from: `moved`, or null for as they were, which its
   * open pages are told ({@link StageBuildsDeps.stands}). Whether its
   * view stood open since the last look is told by when it was asked: its
   * machine may answer much later, as it cuts the clone again. Another answer than the last
   * look's of a view that stays open is an edit made under it, built now; one
   * still to be built, with no build under way, is asked for again
   * ({@link tryAgain}). Files that had moved before, found as the view opens,
   * after a hub started again or a machine that was away, are built too where
   * the workspace is the design's own: a build comes in behind the one that
   * stands, and starts no stage. In a folder others work in they are left,
   * and the page says it is an older version.
   */
  const stood = (
    id: string,
    key: string,
    moved: string | null,
    askedAt: number
  ): void => {
    const how = moved ?? key;
    const was = stoodAt.get(id);
    stoodAt.set(id, { at: Date.now(), how });
    const open = was !== undefined && askedAt - was.at < OPEN_MS;
    // A build its machine has made since is no edit, and one on its way here needs no other.
    const madeSince = moved?.startsWith(BUILT_SINCE) === true;
    const news =
      moved !== null &&
      was?.how !== how &&
      !(madeSince && running.isRunning(id));
    deps.stands(id, how, news && open && !madeSince);
    if (news && (open || ownFiles(id))) {
      edits.set(id, Symbol(id));
      keepEdit(id, true);
      buildEdit(
        id,
        open ? "edited while it was open" : "its files had moved on"
      );
    } else if (edits.has(id) && !running.isRunning(id)) {
      tryAgain(id, true);
    }
  };

  /**
   * A view of artifact `id` looks at its build: asked of its machine, which
   * builds nothing for it, how the files the build held was built from stand
   * now ({@link stood}). Nobody waits on what it finds: the build held is
   * drawn at once, and a newer one takes its place as it comes. One whose
   * build is {@link owed} has it made now. One whose workspace is gone stands
   * as its agent left it, with nothing newer to be. One with no build yet is
   * asked its first.
   */
  const look = async (
    id: string,
    why: string,
    force = false
  ): Promise<void> => {
    const held = heldBuild(id);
    const files = graphOf(id);
    if (!held || (files && graphBuildOf(files.row) === null)) {
      // None its graph is drawn from, so its stage draws it: built beside that. One whose code doesn't build is its agent's to mend: no view of it tries again; one its machine or workspace wasn't there for is, once they are ({@link reachable}).
      if (!failed.has(id) && unbuildable(id) === null) {
        await ensure(id, why, force);
      }
      return;
    }
    const waiting = owed.get(id);
    if (waiting?.viewed === false) {
      waiting.viewed = true;
      deps.lifetime.fork(
        "a design built for its view",
        Effect.promise(() => changed(id, why))
      );
    }
    if (!force && Date.now() - (lookedAt.get(id) ?? 0) < LOOK_MS) {
      return;
    }
    await looking.runPromise(id, async () => {
      const sheet = graphOf(id);
      if (!sheet) {
        return;
      }
      const { key } = held.built;
      const askedAt = Date.now();
      const said = await deps.build(sheet.workspace, {
        artifact: id,
        files: sheet.files,
        have: key,
        look: true,
      });
      lookedAt.set(id, Date.now());
      if ("fresh" in said) {
        readAsked(id);
        steadyAsked(id, true);
      } else if ("gone" in said) {
        deps.stands(id, key, false);
        return;
      } else if (!("moved" in said)) {
        return;
      }
      // Another took its place while the machine looked: the next look asks of that.
      if (heldBuild(id)?.built.key === key) {
        stood(id, key, "moved" in said ? said.moved : null, askedAt);
      }
    });
  };

  /**
   * The stories a view needs of artifact `id`'s build that the one held
   * lacks: those its graph names, a story of each states file it was given
   * since, and `stories` (as a Preview names them); null where it holds no
   * build at all, none for an artifact the hub builds nothing of.
   */
  const lacking = (id: string, stories: readonly string[]): string[] | null => {
    const sheet = builtSheet(deps.row(id));
    if (!sheet) {
      return [];
    }
    const held = heldBuild(id);
    if (!held) {
      return null;
    }
    const files = sheet.files.filter(
      (file) => held.at && !held.at.files.includes(file)
    );
    return [
      ...files,
      ...storiesMissing(held.built, [...graphNames(id), ...stories]),
    ];
  };

  /**
   * How artifact `id` stands for a view of `stories`, once it is known: at
   * once where the build held has them, a newer one being made or not; else
   * after the build asked now. One under way as it was asked may have read
   * the files before their last write, so where it leaves something out, one
   * begun after it is waited on too. Ends as a build does: made, failed, or
   * its machine or workspace gone. `read`: the stories it shows are waited
   * on until each is read at rest too ({@link read}), off the build its
   * machine stands at now; a read that fails or runs out of time keeps
   * nothing back.
   */
  const standing = async (
    id: string,
    why: string,
    view: BuildView = {}
  ): Promise<BuildStanding> => {
    const stands = await buildStanding(id, why, view.stories ?? []);
    if (stands.built && view.read && !shows(id, view)) {
      await ensure(id, why, true);
      await read(id, view.stories ?? []);
    }
    return stands;
  };

  /** Whether the build held of artifact `id` does for `view` as it is, asked of no machine. */
  const shows = (
    id: string,
    { read: asks, stories = [] }: BuildView
  ): boolean =>
    lacking(id, stories)?.length === 0 &&
    !(asks && unread(id, stories).length > 0);

  /** {@link standing}, of its build alone. */
  const buildStanding = async (
    id: string,
    why: string,
    stories: readonly string[]
  ): Promise<BuildStanding> => {
    if (lacking(id, stories)?.length === 0) {
      return { built: true };
    }
    tries.delete(id);
    const underWay = running.isRunning(id);
    let ran = await ensure(id, why, true);
    if (underWay && lacking(id, stories)?.length !== 0) {
      ran = await ensure(id, why, true);
    }
    const left = lacking(id, stories);
    if (left?.length === 0) {
      return { built: true };
    }
    return {
      built: false,
      why: ran.fault ?? artifactToolWords.buildLacks(left ?? []),
      ...(ran.away ? { away: true } : {}),
      ...(ran.unstarted ? { unstarted: true } : {}),
    };
  };

  /** Deleted artifacts' builds left on the hub and on away machines let go, and the edits still to be built of designs the hub no longer holds, as the hub starts and every {@link DROP_MS}. */
  const cleanUp = async (): Promise<void> => {
    sweep();
    for (const id of edits.keys()) {
      if (!deps.row(id)) {
        dropEdit(id);
      }
    }
    await dropAway();
  };
  deps.lifetime.fork("stage builds cleaned up", Effect.promise(cleanUp));
  deps.lifetime.every("stage builds cleaned up", DROP_MS, () => {
    deps.lifetime.fork("stage builds cleaned up", Effect.promise(cleanUp));
  });

  /** What a decision page's media says of artifact `id`'s build; none for an artifact the hub builds nothing of. */
  const media = (id: string): MediaBuild | undefined => {
    if (!builtSheet(deps.row(id))) {
      return;
    }
    const held = heldBuild(id);
    if (held) {
      return {
        state: "built",
        stories: held.built.stories,
        ...(held.built.page ? { page: held.built.page } : {}),
        ...(held.built.sizes ? { sizes: held.built.sizes } : {}),
        ...(held.built.widths ? { widths: held.built.widths } : {}),
      };
    }
    const fault = failed.get(id);
    return fault === undefined
      ? { state: "building" }
      : { state: "failed", why: fault.why };
  };

  // Each design graph an open page shows, looked at while it is open: an edit reaches its Previews. The timer is the pace, so each of its looks is made: the last one was answered a moment after its tick, less than LOOK_MS before the next.
  deps.lifetime.every("stage builds looked at", LOOK_MS, () => {
    for (const id of new Set(deps.shown())) {
      deps.lifetime.fork(
        "stage build looked at",
        Effect.promise(() => look(id, "it is on a screen", true))
      );
    }
  });

  /** Artifacts `ids`' machine or workspace came or went (server.ts `previewsMoved`): each whose first build met neither is asked it again by its next view ({@link look}), the person who opened it among them. */
  const reachable = (ids: Iterable<string>): void => {
    for (const id of ids) {
      if (failed.get(id)?.at === "away") {
        failed.delete(id);
      }
    }
  };

  return {
    changed,
    turned,
    reachable,
    /** Artifact `id`'s first build made for whoever opened it, unless its code is known not to build: that is its agent's to mend. */
    first: async (id: string): Promise<void> => {
      if (failed.get(id)?.at !== "code") {
        await ensure(id, "it was opened", true);
      }
    },
    /** Artifact `id`, which holds no build to open on, built in its turn of the pass over such designs (design-backfill.ts): `waited`, at once, else where nobody waits on it. */
    held: (id: string, waited: boolean): Promise<BuildRan> => {
      const why = "it had no build to open on";
      return waited ? ensure(id, why, true) : quietly(id, why, { told: false });
    },
    standing,
    shows,
    /** What the stylesheets of artifact `id`'s build held do to one another's drawings (core `BuiltSheets`): read by the hub alone, as it says which stories a page draws itself. */
    sheets: (id: string): BuiltSheets | undefined =>
      heldBuild(id)?.built.sheets,
    /**
     * Artifact `row`'s build let go as the artifact is deleted: its record
     * and every kept file no other build names at once, and its machine's
     * copy asked to go ({@link dropAway}).
     */
    remove: (row: ArtifactRow): void => {
      const sheet = sheetOf(row);
      const released = new Set<string>();
      letGo(
        row.id,
        sheet ? { workspace: sheet.workspace, files: sheet.files } : undefined,
        released
      );
      sweep(released);
      deps.lifetime.fork("stage build removed", Effect.promise(dropAway));
    },
    /**
     * What artifact `id`'s media say of its build now, its build made
     * current behind it: a reply's block showing it looks every
     * {@link LOOK_MS} as an open page is looked at, and its next look finds
     * an edit built.
     */
    looked: (id: string, why: string): MediaBuild | undefined => {
      deps.lifetime.fork(
        "stage build looked at",
        Effect.promise(() => look(id, why))
      );
      return media(id);
    },
    /** Artifact `id`'s build looked at as a page of it is asked for, drawing `stories`: settled once that is answered, and where it had none yet, once its first is made or can't be. An edit still to be built is built now, behind it. */
    current: async (id: string, stories: readonly string[]): Promise<void> => {
      if (edits.has(id) && !running.isRunning(id)) {
        buildEdit(id, "opened with an edit still to be built");
      }
      await look(id, "a page of it asked for");
      opened(id, stories);
    },
    media,
  };
};
