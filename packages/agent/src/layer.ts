/**
 * A folder workspace's private copy of the folder it was made from: how any
 * folder that is no git repository becomes a workspace (`/etc/nginx`,
 * `/root`, a home), on either OS. A git repository's workspace is a clone of
 * its own instead (clone.ts, workspace.ts `cutClone`), which this module
 * names as the `clone` form so every reader of a workspace's copy asks one
 * place ({@link layerOf}). The delegate's writes are
 * its own; the folder (`F`) is never written until its change set lands
 * (folder-landing.ts), by the agent on its machine, outside every wall.
 *
 * - Linux, `overlay`: the delegate sees F at its real path, through a
 *   kernel overlay whose lower layer is F itself, over a tmpfs of CawCo's
 *   stand-ins made in the view ({@link standInsOf}), and whose upper and
 *   work dirs are the workspace's own, on disk under its state dir
 *   (`~/.cawco/workspaces/<id>/layer/mounts/<n>`), never a tmpfs. The
 *   overlay is mounted once per workspace, in a mount namespace of its own
 *   (the view): the distro's bwrap makes the view's namespaces and one
 *   holder process keeps them ({@link ensureView}), a perl process of
 *   CawCo's joins them and mounts the overlay there with mount(2)
 *   ({@link MOUNTER}), on any bubblewrap and util-linux and on Linux 5.11 or
 *   later, and every process of the
 *   workspace (its sessions' harnesses, its boundary's srt host, the agent's
 *   own git there) enters that namespace by `nsenter` ({@link viewArgv}), so
 *   they all read and write through one mount: two overlay mounts sharing
 *   an upper are undefined (the kernel's overlayfs.rst, "Sharing and
 *   copying layers"). Each real filesystem mounted under F gets an overlay
 *   of its own at its mount point; pseudo filesystems (proc, a tmpfs) are
 *   the host's, and so are CawCo's and the harnesses' own homes when F holds
 *   them ({@link PASSTHROUGH}). A file the
 *   delegate wrote is its own from then on; every other is F's, as the
 *   overlay last looked its name up. What is written into a file in place
 *   shows at once, and so does what a folder lists. But the kernel keeps
 *   each name an overlay looked up, and asks an ordinary filesystem under it
 *   no more ("If the underlying filesystem is changed, the behavior of the
 *   overlay is undefined", overlayfs.rst): a file made after its name was
 *   not found stays not found, and one saved by a rename, as most editors
 *   save, stays the file before. So the names are let go at each message and
 *   when the delegate asks ({@link freshenView}).
 * - macOS, `copy`: an APFS clone of F at the workspace's path
 *   (`~/.worktrees/<name>-<id8>`, clonefile(2), tree-clone.ts), and a second one,
 *   the base, in its state dir: what F was at the start, which the change set
 *   is read against. Neither holds a credential store of F's, nor CawCo's own
 *   folders (kept-out.ts). The root `node_modules` is not cloned before the
 *   delegate starts: the clone's `node_modules` is a link to F's
 *   ({@link LINKED_MODULES}), and its own clone is made in the background
 *   and swapped in for the link in one step ({@link ownModules}). Until then
 *   the delegate reads F's installed dependencies, and a write there is
 *   refused: the boundary's Seatbelt profile judges the path a link resolves
 *   to, and F is not among its writable roots, and every harness's file
 *   tools are judged at their real path (core workspace-judge.ts
 *   `resolveReal`). The delegate does not see the person's edits made after
 *   the clone.
 *
 * A repository's clone (`~/.worktrees/<repo>-<id8>`, a git clone of its
 * own, its work in its git) has no layer record: it is the `clone` form,
 * known by its path ({@link layerOf}), and retires as a copy of its own does.
 *
 * Every Linux workspace has a view all the same, a clone's, a place's and a
 * design folder's as well as a folder's: the view lays an overlay over each
 * host package store the workspace reaches, at the store's own path, the
 * host's store its read-only lower layer and an upper of the workspace's
 * own its private layer (host-stores.ts, core workspace-stores.ts), and its
 * boundary's srt host runs in it (boundary/decisions.ts `viewOfBoundary`).
 * Only a folder's view lays one over the folder too, and only a folder's
 * view has the harnesses enter it ({@link enterSpawn}): every other
 * workspace's harnesses run on the host, where its file tools only read the
 * stores (core workspace-policy.ts `writeRoots`).
 *
 * The change set ({@link workOf}) is the upper on Linux and the clone's
 * differences from its base on the Mac, the root `node_modules`, every
 * path the boundary denies the delegate writing and every path a harness
 * writes for itself left out ({@link notCarried}): landing writes into F
 * only what the delegate wrote, and a path left out is F's own for the
 * workspace's whole life. A folder the delegate deleted takes only what
 * was in it at the start, as it was then ({@link takenWith}): what someone
 * put or changed there since stays. A file is as it was then only when each
 * folder it is in is too ({@link fileStands}). How a change set lands, and
 * what it does with a path F changed too, is folder-landing.ts's.
 */
import { dlopen, FFIType, ptr } from "bun:ffi";
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import {
  chmod,
  lstat,
  lutimes,
  open as openFile,
  readFile,
  rename,
  rm,
  stat,
  symlink,
} from "node:fs/promises";
import { constants, homedir, release } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { errnoCode, unlessGone } from "@cawco/core/absent";
import { cloneDenies } from "@cawco/core/clone-denies";
import { makeJoin } from "@cawco/core/effect/join";
import { lookUntil } from "@cawco/core/effect/poll";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { copiedFolderSync } from "@cawco/core/object-pool";
import { claudeHome } from "@cawco/core/paths/claude";
import { credentialStores, harnessHomes } from "@cawco/core/paths/host-policy";
import { cawcoHomeDir, xdgDataHome } from "@cawco/core/paths/roots";
import {
  workspacePolicyFile,
  workspacesDir,
} from "@cawco/core/paths/workspace";
import { commandLine } from "@cawco/core/process-identity";
import { hostEnvironment } from "@cawco/core/session-env";
import { shortId } from "@cawco/core/short-id";
import { listedPid, signal as signalPid } from "@cawco/core/signal";
import {
  placeStreamedFile,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { PolicySchema, WorkspaceKindSchema } from "@cawco/core/stored-shapes";
import { UI_MOCKS } from "@cawco/core/ui-mocks";
import { cutShort } from "@cawco/core/words/helpers";
import type {
  ChangedPath,
  WorkspaceKind,
} from "@cawco/core/workspace/controls";
import { type FolderLayer, resolveDenied } from "@cawco/core/workspace-judge";
import { systemProgram, trustedPath } from "@cawco/core/workspace-needs";
import { workspacePolicy } from "@cawco/core/workspace-policy";
import {
  readWorkspaceStores,
  type StoreMount,
} from "@cawco/core/workspace-stores";
import { namedAndMore } from "@cawco/providers/names";
import { Clock, Duration, Effect, Schedule, Schema } from "effect";
import { z } from "zod";
import { listNames, namesFile, namesListed, stopNames } from "./begun-names";
import {
  type Bytes,
  bytesOf,
  forEach,
  isNotThere,
  namesAt,
  onceOpen,
  onDisk,
  realPathOf,
  targetAt,
} from "./byte-names";
import {
  asItself,
  closedInCopies,
  hadMode,
  openedFor,
  openedWay,
  readable,
  whileRead,
} from "./closed-entries";
import { runPromise } from "./daemon-runtime";
import { tagsAt, tagsOver, tagsOwed } from "./entry-tags";
import type { FileAttribute } from "./file-attributes";
import { isLockedAt } from "./file-locks";
import { FRAMEWORK_NAMES } from "./folder-inventory";
import {
  forgetStores,
  hostStores,
  noteStoresSeen,
  viewStores,
  writeStores,
} from "./host-stores";
import { entryId, folded, keptOut, spelled } from "./kept-out";
import { type MountAt, mountPointsOf, mountsIn, nsOf } from "./mount-table";
import { fromPromise, type Rejected } from "./rejected";
import { removeTree } from "./remove-tree";
import {
  diskName,
  folderOf,
  leafOf,
  NUL,
  nameBytes,
  nameIn,
  wayFrom,
} from "./text-names";
import { type CloneTree, withCloner } from "./tree-clone";
import type { CloneSaid } from "./tree-clone-parts";
import { viewLaunch } from "./view-launch";

/**
 * How a workspace holds its private copy on its machine: a folder's view of
 * it (`overlay`, Linux) or APFS clone (`copy`, macOS), or a repository's git
 * clone of its own (`clone`).
 */
const LayerFormSchema = z.enum(["overlay", "copy", "clone"]);
export type LayerForm = z.infer<typeof LayerFormSchema>;

/** One overlay of a Linux view: a filesystem at or under F, its upper and work dirs. */
const LayerMountSchema = z.object({
  /** Where it is mounted in the view: F, or a mount point under F. */
  at: z.string(),
  upper: z.string(),
  work: z.string(),
});

const ChangedPathSchema = z.object({
  change: z.enum(["write", "delete"]),
  path: z.string(),
});

const ShownSchema = z.record(
  z.string(),
  z.object({
    delegate: z.string(),
    folder: z.string(),
    /** Nobody could change it there, which nothing told until a landing tried (core `WorkspaceConflict` `locked`). */
    refused: z.literal(true).optional(),
  })
);

/** An entry's tags (entry-tags.ts). */
const TagsSchema = z.array(z.tuple([z.string(), z.string()]));

/** What a workspace's landings did and what they told it (folder-landing.ts): kept with its carry too, for the workspace made again. */
const HISTORY = {
  /** What landed and its base could not take (a copy): taken from F before the change set is read again, or a later deletion of it would be no change. */
  behind: z.array(z.string()).optional(),
  /** The paths a landing is putting in F, on record before the first is touched: the next one counts what of them went when that one was cut short. */
  going: z.array(ChangedPathSchema).optional(),
  /** The files the delegate changed that F had, by path, as its last carry was written ({@link keepSince}): one that is gone from F since was deleted there. */
  had: z.array(z.string()).optional(),
  /** What the files that landing is putting there are called until each is whole ({@link stagingName}). */
  staging: z.string().optional(),
  /** The person's versions its landings replaced, each saved in a carry first, that no report the hub has named yet. */
  kept: z
    .array(z.object({ carry: z.string(), paths: z.array(z.string()) }))
    .optional(),
  /**
   * What its landings did that no report the hub has says yet
   * (folder-landing.ts): the paths they put in F, in order, the first `told`
   * of them in an answer that sent the rest back, and what they left; and
   * `back`, the files that someone had deleted in F and the delegate settled
   * to have there; `locked`, what stays as F has it, being locked there; and
   * `untagged`, those whose tags F has otherwise yet.
   */
  landings: z
    .object({
      back: z.array(z.string()).optional(),
      changed: z.array(ChangedPathSchema),
      left: z.array(z.string()),
      locked: z.array(z.string()).optional(),
      told: z.number(),
      untagged: z.array(z.string()).optional(),
    })
    .optional(),
  /**
   * The last landing's answer, until the next one hears whether the hub has
   * it: its id, whether it finished the landing, and the conflicts it
   * showed, which count as shown ({@link HISTORY.shown}) only then.
   */
  said: z
    .object({ finished: z.boolean(), id: z.string(), shown: ShownSchema })
    .optional(),
  /** The permissions F's folders had as the delegate's view of them began, or as its landings left them, by path ({@link foldersIn}): others are someone's own since. */
  modes: z.record(z.string(), z.number()).optional(),
  /** Their tags (entry-tags.ts), the same way: of those that had any; and those of each file and folder as a landing left it there. One that `landed` or `wrote` has and this has not was put there by a CawCo from before tags landed ({@link tagsBoth}). */
  tags: z.record(z.string(), TagsSchema).optional(),
  /**
   * Folders of F's known to be the ones the delegate's view is of, by path
   * ({@link placeOf}): F itself and each disk mounted in it, from the start,
   * and each folder a landing found the same before it wrote there, which
   * moves the times that told it.
   */
  places: z.record(z.string(), z.string()).optional(),
  /** Each conflict the delegate was shown, by path: F's version then ({@link stampOf}, {@link treeStamp}) and its own. Shown is not settled: folder-landing.ts `settled`. */
  shown: ShownSchema.optional(),
  /** When the delegate's view of F began (epoch ms): what F had then, as it was then, is the delegate's to change. */
  started: z.number(),
  /** What its landings wrote or made in F, by path, as they left it ({@link stampOf}): no one else's change while F has it so. */
  wrote: z.record(z.string(), z.string()).optional(),
};

/**
 * A workspace's layer, as `layer.json` in its state dir records it: written
 * before anything of the copy is made (`made` false), and again once it is
 * whole.
 */
const LayerSchema = z.object({
  /** Copy: the folder's start, an APFS clone the change set is read against. Absent for a clone. */
  base: z.string().optional(),
  /** Copy: when it and its base stood whole (epoch ms): what has not changed since is as the folder had it. None from an agent before it was noted. */
  cloned: z.number().optional(),
  /** The folder the workspace was made from, at its real path; none on record for a clone. */
  folder: z.string(),
  form: LayerFormSchema,
  /** `folder` for a layer, `repo` for a clone (core `WorkspaceKind`). */
  kind: WorkspaceKindSchema,
  /** The delegate's version of each path as it landed ({@link versionStamp}): the same since, it is no change of its again, whatever F has there by now. */
  landed: z.record(z.string(), z.string()).optional(),
  /** Whether the copy is whole: one that is not was cut short, and is cleared. */
  made: z.boolean(),
  /** Copy: whether the root `node_modules` is still F's, by a link ({@link LINKED_MODULES}). */
  modules: z.enum(["linked", "own"]).optional(),
  /** Overlay: each filesystem's layers. */
  mounts: z.array(LayerMountSchema).optional(),
  /** Overlay: the list of the files F had as the view began (begun-names.ts); none for a view an agent before it made. */
  names: z.string().optional(),
  /** Where the delegate works: F itself (overlay), or the clone (copy). */
  path: z.string(),
  ...HISTORY,
});
export type Layer = z.infer<typeof LayerSchema>;

/** The folder a workspace's layer keeps its own files in. */
export const layerDir = (id: string): string =>
  join(workspacesDir(), id, "layer");

const layerFile = (id: string): string =>
  join(workspacesDir(), id, "layer.json");

/** A layer's record from the moment its copy starts to go until all of it is gone ({@link removeLayer}). */
const goingFile = (id: string): string =>
  join(workspacesDir(), id, "layer-going.json");

/** The record of the view's holder: `<pid> <mount namespace> <user namespace>`. */
const viewFile = (id: string): string => join(layerDir(id), "view");

/** Workspace `id`'s layer, when it has one on record. */
export const readLayer = (id: string): Promise<Layer | undefined> =>
  readRecord(layerFile(id), LayerSchema);

/**
 * How workspace `id`'s folder tells what its delegate wrote from the
 * person's own files, as its policy hands the judge of its harness's file
 * tools (core workspace-judge.ts {@link FolderLayer}): the uppers its view
 * lays over the folder and over the host's stores, or its copy's base. None
 * for a repository's clone or a place.
 */
export const folderLayerOf = async (
  id: string
): Promise<FolderLayer | undefined> => {
  const layer = await readLayer(id);
  if (layer?.form === "overlay") {
    const stores = (await readWorkspaceStores(id))?.mounts ?? [];
    return {
      form: "overlay",
      mounts: [...(layer.mounts ?? []), ...stores].map(({ at, upper }) => ({
        at,
        upper,
      })),
    };
  }
  return layer?.form === "copy" && layer.base
    ? { form: "copy", base: layer.base }
    : undefined;
};

/**
 * Whether the copy that `layer` records is there: a made view's upper of F,
 * or a copy's folder. An agent of 0.1.19 or before deletes them ahead of the
 * record, so one ended in between leaves a record of a copy that is gone.
 */
const copyStands = async (layer: Layer): Promise<boolean> => {
  const at = layer.form === "overlay" ? layer.mounts?.[0]?.upper : layer.path;
  return (
    !(layer.made && at) ||
    (await lstat(at).catch(unlessGone(undefined))) !== undefined
  );
};

/**
 * Where workspace `id`'s copy was, when its removal began and never finished:
 * its archive finishes it (workspace.ts `closeCloneNow`). A record beside the
 * mark is of a copy made since. A clone, which has no record, left its path
 * (`cut`, where it was cut) and stands where it is deleted.
 */
export const removalBegun = async (
  id: string,
  cut?: string
): Promise<string | undefined> => {
  if (await readLayer(id)) {
    return;
  }
  const going = await readRecord(goingFile(id), LayerSchema);
  if (going || !(cut && clonePath(id, cut))) {
    return going?.path;
  }
  const [stands, removing] = await Promise.all(
    [cut, removingOf(cut)].map((path) =>
      lstat(path).catch(unlessGone(undefined))
    )
  );
  return removing && !stands ? cut : undefined;
};

/** Writes workspace `id`'s layer record. */
export const writeLayer = (id: string, layer: Layer): Promise<void> =>
  writeStateFile(layerFile(id), `${JSON.stringify(layer, null, 2)}\n`);

/**
 * Workspace `id`'s layer: a folder's record, a damaged one thrown (it may
 * name what a delegate wrote, so its workspace is never taken for one with
 * nothing of its own), or, for a tree of its own with
 * no record (a folder where workspace `id`'s clone is cut:
 * `~/.worktrees/<repo>-<id8>`, and nowhere else, so a person's own folder is
 * never taken for one), the `clone` form, with no base: a repository's
 * clone, with no folder of origin on record; or a stage clone's
 * copy of a folder in no repository (core object-pool.ts `copiedFolderSync`),
 * a folder that holds no repository, with that folder as its origin. Every
 * other clone held a repository; one whose `.git` was deleted since is read
 * as a husk (stand-ins.ts `straysIn`). None for a copy that is gone, or whose
 * removal began ({@link removalBegun}): what is left of it is no workspace.
 */
export const layerOf = async (
  id: string,
  path: string
): Promise<Layer | undefined> => {
  const layer = await readLayer(id);
  if (layer) {
    return (await copyStands(layer)) ? layer : undefined;
  }
  if (!clonePath(id, path) || (await removalBegun(id))) {
    return;
  }
  const there = await lstat(path).catch(() => undefined);
  if (!there?.isDirectory()) {
    return;
  }
  const copies = copiedFolderSync(id);
  return {
    folder: copies ?? "",
    form: "clone",
    kind: copies ? "folder" : "repo",
    made: true,
    path,
    started: 0,
  };
};

/** Workspace `id`'s layer record, read synchronously; none when it has none whole. */
const layerSync = (id: string): Layer | undefined => {
  try {
    return LayerSchema.parse(JSON.parse(readFileSync(layerFile(id), "utf8")));
  } catch {
    // No record, or one cut short: no layer on record.
  }
};

/** CawCo's own folder in a toolchain root. */
const CAWCO_FOLDER_NAME = ".cawco";

/**
 * What a stage clone's copy of a folder in no repository
 * (stage-clone.ts `copyCut`) leaves out, by name at any depth, and never
 * counts as its own: what the project's install or its toolchain makes again
 * in the copy (stage-install.ts), and CawCo's own (`.cawco`, a stage's host:
 * stage.ts `writeHost`; the mock files beside it, core ui-mocks.ts, are
 * mirrored by name, stage-clone.ts `filesIn`). Never the author's own work. The copy leaves out
 * any repository's store inside the folder too (stage-clone.ts `LEFT_OUT`).
 */
export const REMADE_IN_COPY: ReadonlySet<string> = new Set([
  CAWCO_FOLDER_NAME,
  "node_modules",
  ...FRAMEWORK_NAMES,
]);

/** Whether path `rel` lies in what a copy of a folder leaves out ({@link REMADE_IN_COPY}): of CawCo's own folder, all but the mock files, which are the author's. */
const remadeInCopy = (rel: string): boolean =>
  rel.split("/").some((part, at, parts) => {
    if (part !== CAWCO_FOLDER_NAME) {
      return REMADE_IN_COPY.has(part);
    }
    const inside = parts[at + 1];
    return inside !== undefined && inside !== UI_MOCKS;
  });

/** Whether workspace `id` is a Linux view of its folder (read from its record, synchronously). */
export const overlaySync = (id: string): boolean =>
  layerSync(id)?.form === "overlay";

/**
 * Whether `path` is where workspace `id`'s clone is cut ({@link layerOf}),
 * `~/.worktrees/<repo>-<id8>`, or where a place's stage clone is cut
 * (stage-clone.ts `stageCloneOf`, `<repo>-stage-<id8>` there): a git clone
 * of the workspace's own, never a person's folder.
 */
const clonePath = (id: string, path: string): boolean =>
  dirname(path) === join(homedir(), ".worktrees") &&
  basename(path).endsWith(`-${shortId(id)}`);

/**
 * Whether workspace `id`'s `path` is a folder of its own (read from its
 * record, synchronously): a copy (macOS), or a repository's clone or a
 * stage clone ({@link clonePath}), so whatever runs or stands there is
 * the workspace's. Never for a Linux view, whose path is the person's folder,
 * nor for a workspace whose layer is gone or was never made and whose path
 * is no clone of its own: its path names the person's folder, where the
 * person's own sessions and every other view's run. Whatever finds a
 * workspace's processes or files by its path asks this first.
 */
export const ownFolderSync = (id: string, path: string): boolean => {
  const layer = layerSync(id);
  return layer
    ? layer.form === "copy" && layer.path !== layer.folder
    : clonePath(id, path);
};

/**
 * Whether workspace `id` is a copy of a folder that is no repository (read
 * from its records, synchronously, as {@link layerSync} reads: one that
 * can't be read names none): a delegate's layer of one, or a stage clone's
 * copy of one (core object-pool.ts `copiedFolderSync`).
 */
export const folderSync = (id: string): boolean => {
  if (layerSync(id)?.kind === "folder") {
    return true;
  }
  try {
    return copiedFolderSync(id) !== undefined;
  } catch {
    // A damaged record: no copy on record, as layerSync reads one.
    return false;
  }
};

// ---------------------------------------------------------------- Linux view

/**
 * Filesystems whose files are a folder's own: each under F gets an overlay
 * of its own. Every other mount under F (proc, sysfs, a tmpfs, devpts, a
 * network or FUSE mount, a squashfs) is the host's, bound into the view as
 * it is.
 */
const LAYERED_TYPES = new Set([
  "ext2",
  "ext3",
  "ext4",
  "xfs",
  "btrfs",
  "zfs",
  "f2fs",
  "bcachefs",
  "jfs",
  "reiserfs",
  "vfat",
  "exfat",
  "ntfs3",
]);

const within = (path: string, root: string): boolean =>
  root === "/" || path === root || path.startsWith(`${root}/`);

/** The mounts strictly under `folder` on this host: those layered, and those bound as the host has them. */
const mountsUnder = (
  folder: string
): { bound: string[]; layered: string[] } => {
  const bound: string[] = [];
  const layered: string[] = [];
  for (const { at, type } of mountsIn("self")) {
    if (at !== folder && within(at, folder)) {
      (LAYERED_TYPES.has(type) ? layered : bound).push(at);
    }
  }
  const depth = (path: string) => path.split("/").length;
  const order = (a: string, b: string) => depth(a) - depth(b);
  return {
    bound: [...new Set(bound)].sort(order),
    layered: [...new Set(layered)].sort(order),
  };
};

/**
 * The filesystem `path` lies on, as this host's mount table has it: the
 * type of the deepest mount that holds it.
 */
const fsTypeOf = (path: string): string | undefined => {
  let found: MountAt | undefined;
  for (const mount of mountsIn("self")) {
    if (
      within(path, mount.at) &&
      (!found || mount.at.length >= found.at.length)
    ) {
      found = mount;
    }
  }
  return found?.type;
};

/**
 * Whether a host store at `path` can be a view's lower layer: on a
 * filesystem whose files are its own ({@link LAYERED_TYPES}) or a tmpfs. A
 * store on any other (a network or FUSE mount) is left out of the view, said
 * in the log, so its refused mount never refuses the workspace's view whole.
 */
const storeLayerable = (path: string): boolean => {
  const type = fsTypeOf(path);
  const layerable =
    type !== undefined && (LAYERED_TYPES.has(type) || type === "tmpfs");
  if (!layerable) {
    console.warn(
      `[stores] the host store at ${path} is on ${type ?? "no filesystem this host names"}, which a view does not lay an overlay over, so no workspace reaches it`
    );
  }
  return layerable;
};

/** The host's state dir as a harness on this machine reads it: `XDG_STATE_HOME`, else `~/.local/state`. */
const hostStateDir = (): string =>
  process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state");

/** `paths` with each one that lies under another of them gone. */
const outermost = (paths: readonly string[]): string[] =>
  [...new Set(paths)].filter(
    (path) => !paths.some((other) => other !== path && within(path, other))
  );

/**
 * What every process of the view reaches as the host has it, never layered,
 * where F holds it: CawCo's home (the workspace's own state, its upper among
 * it, its sessions' accounts, Codex's homes, OpenCode's view homes) and each
 * harness's own homes, caches and logs, whose transcripts and settings the
 * agent reads on the host. Read from each harness's code and from a start of
 * each in a scratch home, every path listed:
 * - Claude Code: its config dir ({@link claudeHome}; an account's is under
 *   `.cawco`), and its cache, env-paths' `claude-cli` (`$XDG_CACHE_HOME`, else
 *   `~/.cache`, on macOS `~/Library/Caches`, then `claude-cli-nodejs`), where
 *   it logs each MCP server of each folder (`<folder>/mcp-logs-<server>/`).
 * - OpenCode: its config, data, state and cache dirs (a view's server keeps
 *   its data under `.cawco` instead, core paths/harnesses.ts
 *   `opencodeViewHome`).
 * - pi: `.pi`, and its agent dir wherever `PI_CODING_AGENT_DIR` puts it (core
 *   paths/harnesses.ts `piAgentDir`). pi runs in the agent itself, on the
 *   host; only its tools run in the view.
 * - Codex: its homes are under `.cawco` (core paths/harnesses.ts
 *   `codexAccountHome`), and the machine's own `~/.codex` is a credential
 *   store the boundary denies ({@link leftOutOf}).
 * What a harness writes into another program's place stays in the view
 * instead ({@link HARNESS_FILES}).
 */
const PASSTHROUGH = (): string[] =>
  outermost([cawcoHomeDir(), ...harnessHomes()]);

/** The name of Claude Code's manifest for its browser extension's native host. */
const CLAUDE_BROWSER_MANIFEST =
  "com.anthropic.claude_code_browser_extension.json";

/**
 * Where Claude Code writes {@link CLAUDE_BROWSER_MANIFEST}, under the home:
 * each Chromium browser's `NativeMessagingHosts` folder it knows, made if
 * absent and written whenever the manifest there differs from its own (its
 * `nativeMessagingPath`s for Chrome, Brave, Arc, Edge, Chromium, Vivaldi
 * and Opera, Claude Code 2.1.330). The manifest names the account's own
 * launcher, so a session on another account than the host's last rewrites
 * every one.
 */
const CLAUDE_BROWSER_HOSTS =
  process.platform === "darwin"
    ? [
        "Google/Chrome",
        "BraveSoftware/Brave-Browser",
        "Arc/User Data",
        "Microsoft Edge",
        "Chromium",
        "Vivaldi",
        "com.operasoftware.Opera",
      ].map((name) => join("Library", "Application Support", name))
    : [
        "google-chrome",
        "BraveSoftware/Brave-Browser",
        "microsoft-edge",
        "chromium",
        "vivaldi",
        "opera",
      ].map((name) => join(".config", name));

/**
 * What a harness writes under the home for itself that is no home of its
 * own, but another program's place or the person's: kept in the view, where
 * the harness reads it back, and never in the change set
 * ({@link leftOutOf}), so a workspace never rewrites the host's copy. Not
 * passed through either: the delegate's shell may write the folder, and
 * through a bind it would write the host's own.
 * - Claude Code's browser-extension manifests ({@link CLAUDE_BROWSER_HOSTS}).
 * - Claude Code's native install, which its updater writes at start: its
 *   versions (`$XDG_DATA_HOME/claude/versions`, else `~/.local/share`), their
 *   locks (`$XDG_STATE_HOME/claude/locks`) and the launcher it links
 *   (`~/.local/bin/claude`).
 */
const HARNESS_FILES = (): string[] => [
  ...CLAUDE_BROWSER_HOSTS.map((host) =>
    join(homedir(), host, "NativeMessagingHosts", CLAUDE_BROWSER_MANIFEST)
  ),
  join(xdgDataHome(), "claude"),
  join(hostStateDir(), "claude"),
  join(homedir(), ".local", "bin", "claude"),
];

/**
 * One stand-in of an overlay's stand-ins layer ({@link standInsOf}): a
 * folder or a file at `path` in that layer, with its mode and, for a file,
 * its text. A folder above a stand-in is one of its own, made first.
 */
interface StandIn {
  kind: "dir" | "file";
  mode: number;
  path: string;
  text: string;
}

/**
 * One mount of a view: an overlay of `overlay` (F or a mount under it: its
 * top lower dir and mount point) over its stand-ins layer, a tmpfs the
 * mounter makes at `standIns` and fills with `standInsMade`
 * ({@link standInsOf}), or `bind` bound onto itself from the host's tree.
 */
type ViewMount =
  | {
      overlay: string;
      standIns: string;
      standInsMade: readonly StandIn[];
      upper: string;
      work: string;
    }
  | { bind: string }
  /** The overlay mounted at this path, its looked-up names let go ({@link freshenView}). */
  | { fresh: string };

/**
 * Where one overlay of a view mounts its stand-ins layer: beside its upper
 * and work dirs, CawCo's own. On the host it stays an empty folder, the
 * mount point.
 */
const standInsDir = (mount: { upper: string }): string =>
  join(dirname(mount.upper), "stand-ins");

/**
 * What stands in for each path the workspace's boundary denies that F lacks,
 * for each overlay of the view, in `layer.mounts`' order: each overlay's
 * lowest layer, so the view shows each where F has none, F's own wins
 * wherever it has one, and none is ever in an upper, the change set. srt
 * binds each deny path onto itself as it finds it, which leaves nothing in
 * the view; one it found absent would get a mount point (an empty 0444 file,
 * `makeableMountPoint` in srt's linux-sandbox-utils.js) made through the
 * overlay, into the upper, and landed in F as if the delegate wrote it.
 *
 * Two lists stand in, both read where the boundary reads them: CawCo's and
 * srt's own paths at F (core clone-denies.ts `cloneDenies`), each as its
 * entry says, and every other path the workspace's policy denies reading or
 * writing (core workspace-policy.ts `workspacePolicy`: the credential stores
 * among them, core paths/host-policy.ts `credentialStores`), each as srt's
 * own mount point would show it: an empty file with no write bits, or, where
 * another deny path lies under it, an empty folder with none (srt's
 * `denyPathAncestors`). Each folder above a stand-in that F lacks is made a
 * plain folder of its own, so the delegate's own work beside a deny path
 * (`.cargo/bin` beside `.cargo/credentials`) is written as F's folder would
 * take it. `.git/config`, which a clone always has and so never gets a
 * stand-in, gets an empty one here: F is no repository, and with
 * `.git/hooks` standing in it would be the one absent deny path. Nothing is
 * made under a path F holds as anything but a folder, nor under what the
 * view binds from the host ({@link hostTrees}): srt's mount point there is
 * made in the host's own tree, never in an upper.
 *
 * The layer is a tmpfs the mounter mounts in the view ({@link MOUNTER}),
 * never a folder of the host's: CawCo's state dir lies under F whenever F
 * holds the home (a delegate from `~`, `/home`, `/`), and overlayfs refuses
 * a lower layer that lies under another of the same mount with ELOOP
 * (fs/overlayfs/super.c `ovl_check_layer`: "if (is_lower &&
 * ovl_lookup_trap_inode(sb, parent)) { err = -ELOOP; pr_err("overlapping
 * %s path\n", name);"). A tmpfs's root has no parent to walk to F by.
 */
const standInsOf = async (id: string, layer: Layer): Promise<StandIn[][]> => {
  const mounts = layer.mounts ?? [];
  const host = hostTrees(layer);
  const clone = cloneDenies(layer.folder);
  const policy = await workspacePolicy({ id, path: layer.path });
  const denied = [...new Set([...policy.denyRead, ...policy.denyWrite])].filter(
    (path) => !clone.some((deny) => deny.path === path)
  );
  const all = [...clone.map((deny) => deny.path), ...denied];
  const made = mounts.map(() => new Map<string, StandIn>());
  const place = async (
    path: string,
    leaf: (rel: string, above: boolean) => StandIn
  ): Promise<void> => {
    const n = mounts.findLastIndex((each) => within(path, each.at));
    const mount = mounts[n];
    const into = made[n];
    if (
      !(mount && into) ||
      host.some((tree) => within(path, tree)) ||
      !(await absentUnderFolders(mount.at, path))
    ) {
      return;
    }
    const rel = relative(mount.at, path);
    const parts = rel.split("/");
    for (let depth = 1; depth < parts.length; depth += 1) {
      const dir = parts.slice(0, depth).join("/");
      if (!into.has(dir)) {
        into.set(dir, { kind: "dir", mode: 0o755, path: dir, text: "" });
      }
    }
    into.set(
      rel,
      leaf(
        rel,
        all.some((other) => other.startsWith(`${path}/`))
      )
    );
  };
  for (const path of denied) {
    await place(path, (rel, above) =>
      above
        ? { kind: "dir", mode: 0o555, path: rel, text: "" }
        : { kind: "file", mode: 0o444, path: rel, text: "" }
    );
  }
  for (const deny of clone) {
    await place(deny.path, (rel) =>
      deny.empty.kind === "dir"
        ? {
            kind: "dir",
            mode: deny.empty.readOnly ? 0o555 : 0o755,
            path: rel,
            text: "",
          }
        : {
            kind: "file",
            mode:
              deny.empty.kind === "file" && deny.empty.readOnly ? 0o444 : 0o644,
            path: rel,
            text: deny.empty.kind === "file" ? deny.empty.text : "",
          }
    );
  }
  return made.map((each) => [...each.values()]);
};

/** Whether `path` is absent from the host's tree and each folder above it, up to `root`, is a folder or absent. */
const absentUnderFolders = async (
  root: string,
  path: string
): Promise<boolean> => {
  if (await lstat(path).catch(() => undefined)) {
    return false;
  }
  for (let dir = dirname(path); within(dir, root); dir = dirname(dir)) {
    const info = await lstat(dir).catch(() => undefined);
    if (info && !info.isDirectory()) {
      return false;
    }
    if (dir === root) {
      break;
    }
  }
  return true;
};

/**
 * The mounts of workspace `id`'s view, in the order the mounter
 * ({@link MOUNTER}) makes them: each overlay of its folder `layer` when it
 * is a folder's view, shallowest first; then each overlay over a host store
 * (`stores`, host-stores.ts `viewStores`), over an empty stand-ins layer of
 * its own; then what under F is the host's again, then its mark
 * ({@link viewMarked}). Each later mount goes on top of the overlays it
 * lies under: a store under F is laid over the host's store itself, opened
 * before the first mount, and what passes through to the host
 * ({@link PASSTHROUGH}) is bound over both.
 */
const viewPlan = (
  id: string,
  layer: Layer | undefined,
  standIns: readonly (readonly StandIn[])[],
  stores: readonly StoreMount[]
): ViewMount[] => [
  ...(layer?.mounts ?? []).map((mount, n) => ({
    overlay: mount.at,
    standIns: standInsDir(mount),
    standInsMade: standIns[n] ?? [],
    upper: mount.upper,
    work: mount.work,
  })),
  ...stores.map((mount) => ({
    overlay: mount.at,
    standIns: standInsDir(mount),
    standInsMade: [],
    upper: mount.upper,
    work: mount.work,
  })),
  ...[...(layer ? hostTrees(layer) : []), layerDir(id)].map((path) => ({
    bind: path,
  })),
];

/**
 * What under F the view binds from the host as the host has it, over its
 * overlays: every mount under F that is not layered, and what passes
 * through ({@link PASSTHROUGH}) where F holds it.
 */
const hostTrees = (layer: Layer): string[] => [
  ...mountsUnder(layer.folder).bound,
  ...PASSTHROUGH().filter(
    (path) => within(path, layer.folder) && existsSync(path)
  ),
];

/** What the agent tells a view's holder once its view is mounted ({@link HOLDER}). */
const VIEW_MOUNTED = "mounted";

/**
 * The holder of a view: it writes its pid and its namespaces where the
 * agent reads them ({@link viewFile}), then waits for the agent to say its
 * view is mounted on its stdin, and holds it from then on. Without that word
 * (the mount refused, the agent gone) it ends, and the namespaces with it.
 * Every process of the view may hold it as well: the view lives while any
 * does.
 */
const HOLDER = `printf '%s %s %s\\n' "$$" "$(readlink /proc/self/ns/mnt)" "$(readlink /proc/self/ns/user)" > "$1.tmp" && mv -f "$1.tmp" "$1" && read -r said && [ "$said" = ${VIEW_MOUNTED} ] && exec sleep 2147483647 < /dev/null`;

interface ViewRecord {
  mnt: string;
  pid: number;
  user: string;
}

const readViewRecord = (id: string): ViewRecord | undefined => {
  try {
    const [pid, mnt, user] = readFileSync(viewFile(id), "utf8")
      .trim()
      .split(" ");
    return pid && mnt && user ? { pid: Number(pid), mnt, user } : undefined;
  } catch {
    // No record: no view was started, or its record was taken away with it.
  }
};

const NUMERIC = /^\d+$/u;

/** Every live process in mount namespace `mnt`. */
const membersOf = (mnt: string): number[] =>
  readdirSync("/proc")
    .filter((name) => NUMERIC.test(name))
    .map(Number)
    .filter((pid) => nsOf(pid, "mnt") === mnt);

/**
 * Whether the mount namespace of `pids` (all in one) is workspace `id`'s
 * view, or one made from it (a sandbox its boundary starts there): its mark
 * is mounted there, the workspace's layer dir bound onto itself
 * ({@link viewPlan}), a mount point no other namespace has. A view's
 * record names its namespace by inode number, which names it only while it
 * lives: the kernel frees the number with the namespace and hands it to a
 * later one (include/linux/proc_ns.h `proc_alloc_inum`, `proc_free_inum`).
 * So a record its view outlived (the holder ended by an agent restart under
 * systemd, then its last session; a reboot) can name a namespace that is
 * nothing of the workspace's: another view's, a sandbox's, a snap's. Read
 * off the first of `pids` whose mount table still reads; false when none's
 * does (they are gone).
 */
const viewMarked = (id: string, pids: readonly number[]): boolean => {
  const mark = layerDir(id);
  for (const pid of pids) {
    // None: gone since it was listed, and the next one answers.
    const points = mountPointsOf(pid);
    if (points) {
      return points.has(mark);
    }
  }
  return false;
};

/** Every live process of workspace `id`'s view named by `record`: none when its namespace is no longer the view ({@link viewMarked}). */
const viewMembers = (id: string, record: ViewRecord): number[] => {
  const members = membersOf(record.mnt);
  return viewMarked(id, members) ? members : [];
};

/**
 * Every live process that holds workspace `id`'s view: each one in a mount
 * namespace its mark is mounted in ({@link viewMarked}), the view's own or
 * one made from it (a sandbox its boundary starts there, whose copy of the
 * view's mounts keeps its overlays as the view does). Read off the mark
 * alone, whatever the record says, and never the agent's own namespace.
 * None but on Linux: a Mac's workspace is a copy, with no view to hold.
 */
const viewHolders = (id: string): number[] => {
  if (process.platform !== "linux") {
    return [];
  }
  const mark = layerDir(id);
  const marked = new Map<string, boolean>();
  const own = nsOf(process.pid, "mnt");
  if (own) {
    marked.set(own, false);
  }
  return readdirSync("/proc")
    .filter((name) => NUMERIC.test(name))
    .map(Number)
    .filter((pid) => {
      const space = nsOf(pid, "mnt");
      if (!space) {
        return false;
      }
      const known = marked.get(space);
      if (known !== undefined) {
        return known;
      }
      const points = mountPointsOf(pid);
      if (points) {
        marked.set(space, points.has(mark));
      }
      return points?.has(mark) === true;
    });
};

/**
 * A live process of workspace `id`'s view, to enter it by: its holder, or,
 * with the holder gone (an agent restart under systemd ends it), any process
 * still in its mount namespace. None when the view is gone, its namespace
 * gone with it or its number another's ({@link viewMarked}).
 */
export const viewMember = (
  id: string
): { mnt: string; pid: number; user: string } | undefined => {
  const record = readViewRecord(id);
  if (!record) {
    return;
  }
  if (nsOf(record.pid, "mnt") === record.mnt && viewMarked(id, [record.pid])) {
    return record;
  }
  const [pid] = viewMembers(id, record);
  return pid === undefined ? undefined : { ...record, pid };
};

/**
 * Whether workspace `id`'s view runs nothing but its holder: no boundary,
 * sandbox, session or command of the workspace holds it
 * ({@link viewHolders}), so it may be ended and mounted again with nothing
 * lost. True when it is not running.
 */
export const viewIdle = (id: string): boolean => {
  const record = readViewRecord(id);
  return viewHolders(id).every((pid) => pid === record?.pid);
};

/**
 * Whether process `pid` runs in workspace `id`'s view: in a mount namespace
 * its mark is mounted in ({@link viewMarked}), the view's own or one made from
 * it (a sandbox started there). The one test of a process being the view's,
 * since its path is the person's folder, where the person's own processes and
 * every other view's run at the same path. None is once the view has ended,
 * and none but on Linux, which alone has views.
 */
export const inView = (id: string, pid: number): boolean =>
  process.platform === "linux" && viewMarked(id, [pid]);

/** Each workspace's view starting: whatever ensures it meanwhile shares the one start. */
const viewing = makeJoin<string, number, ViewRefused | Rejected>();

/** Each workspace's view starting or ending, one at a time: a start waits for the end under way, and never answers a member that end is killing. */
const viewTurns = makeKeyedLock();

/** How long a view's holder has to name its namespace. */
const VIEW_START_MS = 10_000;

/** How often {@link startView} looks whether the holder has named its namespace. */
const VIEW_LOOK_MS = 20;

/** A view that could not be started: its words name the workspace, its folder and why. */
export class ViewRefused extends Schema.TaggedError<ViewRefused>()(
  "ViewRefused",
  {
    message: Schema.String,
    /** Whether what refused it passes by itself ({@link PASSING}), so a start tried again may go. */
    passes: Schema.Boolean,
  }
) {}

/**
 * How long one ask for a view tries again while what refuses it passes
 * ({@link PASSING}) before it is refused so. A session's start asks again
 * for as long as it passes (session.ts `#boundaryForStart`).
 */
const VIEW_PASSES_MS = VIEW_START_MS;

/** The longest wait between two tries at a view, each twice the one before from {@link VIEW_LOOK_MS} on. */
const VIEW_AGAIN_MS = 500;

/**
 * Workspace `id`'s view, running: a live member's pid. With none, the
 * holder starts it, detached from the agent, and the mounter
 * ({@link mountView}) mounts it there once, only when the kernel holds no
 * earlier mount of the same uppers ({@link MOUNTER}): the last process of a
 * view that ended is gone before its overlays are. Every Linux workspace has
 * one: it lays an overlay over each host store the workspace reaches
 * (host-stores.ts), and, for a folder's view (`layer`), over the folder
 * itself. A start that something passing refused is tried again
 * ({@link VIEW_PASSES_MS}); a {@link ViewRefused} says which it was.
 */
export const ensureView = (id: string, layer?: Layer): Promise<number> => {
  const member = viewTurns.isBusy(id) ? undefined : viewMember(id);
  if (member) {
    return Promise.resolve(member.pid);
  }
  // The promise edge of the view's start, shared by every caller while it runs.
  return runPromise(
    viewing.run(id, viewTurns.withLock(id, openView(id, layer)))
  );
};

/** {@link ensureView}, in its workspace's turn ({@link viewTurns}): the member an earlier turn left, or a start. */
const openView = Effect.fnUntraced(function* (
  id: string,
  layer: Layer | undefined
): Effect.fn.Return<number, ViewRefused | Rejected> {
  const member = viewMember(id);
  if (member) {
    return member.pid;
  }
  return yield* startView(id, layer).pipe(
    Effect.retry({
      schedule: Schedule.exponential(VIEW_LOOK_MS).pipe(
        Schedule.modifyDelay(({ duration }) =>
          Effect.succeed(Duration.min(duration, Duration.millis(VIEW_AGAIN_MS)))
        ),
        Schedule.upTo({ duration: VIEW_PASSES_MS })
      ),
      while: (error) => error._tag === "ViewRefused" && error.passes,
    })
  );
});

/** What the holder has done so far, as {@link startView} looks: named its namespace, or exited. */
type HolderLook =
  | { readonly kind: "named"; readonly record: ViewRecord }
  | { readonly kind: "exited"; readonly code: number };

/** What a view's start is of: a folder's view, or the view of a workspace whose own tree lies outside it. */
const viewWhat = (id: string, layer: Layer | undefined): string =>
  layer
    ? `workspace ${id}'s view of ${layer.folder}`
    : `workspace ${id}'s view`;

const startView = Effect.fnUntraced(function* (
  id: string,
  layer: Layer | undefined
) {
  // Each program the view runs on, found before anything of it is made.
  systemProgram("bwrap");
  const perl = systemProgram("perl");
  systemProgram("nsenter");
  const { standIns, stores } = yield* fromPromise(async () => {
    const planned = viewStores(
      id,
      (await hostStores()).filter(
        (store) => store.readOnly || storeLayerable(store.host)
      )
    );
    for (const mount of [...(layer?.mounts ?? []), ...planned.mounts]) {
      await makeFolder(mount.upper, { mode: 0o700 });
      await makeFolder(mount.work, { mode: 0o700 });
      // The stand-ins layer's mount point, empty: what an earlier agent made
      // there on the host goes.
      await removeTree(standInsDir(mount));
      await makeFolder(standInsDir(mount), { mode: 0o700 });
    }
    // Its mark's mount point ({@link viewMarked}).
    await makeFolder(layerDir(id), { mode: 0o700 });
    const made = layer ? await standInsOf(id, layer) : [];
    await rm(viewFile(id), { force: true });
    await forgetStores(id);
    return { standIns: made, stores: planned };
  });
  const env = { ...hostEnvironment(), PATH: trustedPath() };
  // The holder outlives this start and the agent: the view is the
  // workspace's, ended by its archive ({@link endView}), or here once refused.
  const holder = Bun.spawn(
    viewLaunch([systemProgram("sh"), "-c", HOLDER, "cawco-view", viewFile(id)]),
    { env, stdin: "pipe", stdout: "ignore", stderr: "pipe", detached: true }
  );
  holder.unref();
  const refuse = (why: string, passes = false) =>
    fromPromise(async () => {
      // The holder reads the end of its stdin and leaves; bwrap, if it never
      // got as far, is killed.
      await holder.stdin.end();
      signalPid(listedPid(holder.pid), "SIGKILL");
      await rm(viewFile(id), { force: true });
    }).pipe(
      Effect.andThen(
        new ViewRefused({
          message: `${viewWhat(id, layer)} ${why}`,
          passes,
        })
      )
    );
  const looked = yield* lookUntil(
    { every: VIEW_LOOK_MS, deadlineMs: VIEW_START_MS },
    Effect.sync((): HolderLook | undefined => {
      const record = readViewRecord(id);
      if (record && nsOf(record.pid, "mnt") === record.mnt) {
        return { kind: "named", record };
      }
      return holder.exitCode === null
        ? undefined
        : { kind: "exited", code: holder.exitCode };
    })
  );
  if (looked.kind === "deadline") {
    return yield* refuse(
      `did not name its namespace within ${VIEW_START_MS / 1000} s`,
      true
    );
  }
  const seen = looked.value;
  if (seen.kind === "exited") {
    const said = (yield* Effect.promise(() =>
      new Response(holder.stderr).text()
    )).trim();
    return yield* refuse(
      `did not start: bwrap exited ${seen.code}${said ? `: ${said}` : ""}`
    );
  }
  const { record } = seen;
  const refused = yield* mountView(
    record,
    viewPlan(id, layer, standIns, stores.mounts),
    env,
    perl
  );
  if (refused?.held) {
    return yield* refuse(yield* heldWords(id, refused.said), true);
  }
  if (refused) {
    return yield* refuse(`was not mounted: ${refused.said}`, refused.passes);
  }
  yield* fromPromise(async () => {
    // What each store held as the view laid over it, then the record that
    // names them: the boundary reaches a store only once both are written.
    await noteStoresSeen(id, stores.stores);
    await writeStores(id, stores);
    holder.stdin.write(`${VIEW_MOUNTED}\n`);
    await holder.stdin.end();
    await openWorkDirs([...(layer?.mounts ?? []), ...stores.mounts]);
  });
  return record.pid;
});

/** What still holds an earlier view of workspace `id`, whose overlay the kernel says is in use (`said`): each process by its pid and command, or the kernel alone. */
const heldWords = Effect.fnUntraced(function* (id: string, said: string) {
  const holders = viewHolders(id);
  const named = yield* fromPromise(() =>
    Promise.all(
      holders.map(
        async (pid) =>
          `pid ${pid} (${cutShort((await commandLine(pid)) ?? "unknown", 200)})`
      )
    )
  );
  return `was not mounted: its last one is still closing${named.length > 0 ? `, held by ${namedAndMore(named)}` : ""}: ${said}`;
});

/**
 * The setns(2) and mount(2) syscall numbers of each architecture CawCo
 * runs on: x86_64's `arch/x86/entry/syscalls/syscall_64.tbl` ("308 common
 * setns", "165 common mount") and the generic table aarch64 uses,
 * `include/uapi/asm-generic/unistd.h` (`__NR_setns 268`, `__NR_mount 40`).
 * The mounter ({@link MOUNTER}) is handed them and knows no architecture.
 */
const SYSCALLS: Readonly<
  Record<"x64" | "arm64", { mount: number; setns: number }>
> = {
  x64: { setns: 308, mount: 165 },
  arm64: { setns: 268, mount: 40 },
};

/**
 * The view's mounter: one single-threaded perl process (perl-base, which
 * the Linux boundary runs on already) that joins the holder's user and
 * mount namespaces with setns(2) and makes every mount of the plan with
 * mount(2) itself, then exits. It never execs: joining a user namespace
 * grants every capability in it (kernel/user_namespace.c
 * `set_cred_user_ns`), and an exec by a uid that is not 0 there clears
 * them (capabilities(7)), so the process that joined is the one that
 * mounts. The agent cannot join itself: a multithreaded process may not
 * setns into a user namespace (setns(2)).
 *
 * Its words: the setns and mount numbers ({@link SYSCALLS}), the holder's
 * pid, then the namespaces it joins (`user`, when the view's is not the
 * agent's own, then `mnt`). Its stdin: the plan as NUL-separated words,
 * `overlay AT STAND-INS UPPER WORK N` and its N stand-ins as `KIND MODE
 * PATH TEXT` each ({@link StandIn}, MODE in octal, PATH in the layer),
 * `bind PATH`, or `fresh PATH`, the mount there remounted as it is
 * ({@link freshenView}). First each overlay's UPPER is asked of the kernel:
 * whether an overlay still has it. An overlay goes only once nothing holds
 * it, some time after the last process of its view has: the kernel marks its
 * upper and work dirs in use when it is mounted and lets them go when it is
 * freed (fs/overlayfs/super.c `ovl_get_upper`, `ovl_inuse_trylock`;
 * `ovl_free_fs`, the work dir before the upper). A second overlay over one
 * in use is refused with EBUSY where overlayfs keeps an index
 * (CONFIG_OVERLAY_FS_INDEX, Arch's kernel), and elsewhere mounted with a
 * warning, "accessing files from both mounts will result in undefined
 * behavior" (`ovl_report_in_use`, Debian's). So the ask is a mount with
 * `index=on`, which answers EBUSY on both, and its work dir the upper
 * itself, which every kernel refuses with EINVAL right after that check
 * (`ovl_get_workdir`, "workdir and upperdir must be separate subtrees"): it
 * mounts nothing and writes nothing. One in use is answered as `held`.
 * Then each overlay's stand-ins layer is made: a tmpfs
 * mounted at STAND-INS in the view and filled ({@link standInsOf}). Then
 * every source is opened
 * (`O_PATH`) in the view before the first mount and named by its
 * `/proc/self/fd/<n>`, so it is the host's tree it names: an overlay at F
 * hides what is mounted under F. Targets resolve as the view stands at
 * each mount. Answers nothing on success; a mount refused, one line
 * `ERRNO KIND AT` on stdout (errno as its number) and exit 1; a join, an
 * open or a stand-in that fails, its own words on stderr.
 */
const MOUNTER = String.raw`
use strict; use warnings; use POSIX ();
my ($setns, $mount, $pid, @join) = @ARGV;
my %flag = (user => 0x1000_0000, mnt => 0x0002_0000);
my ($O_PATH, $O_CLOEXEC, $MS_REMOUNT, $MS_BIND, $MS_REC) = (0x20_0000, 0x8_0000, 32, 4096, 16_384);
local $/ = "\0";
my @word = map { chomp; $_ } <STDIN>;
my @plan;
while (@word) {
  my $kind = shift @word;
  if ($kind eq "overlay") {
    my @overlay = splice @word, 0, 5;
    my $n = pop @overlay;
    push @plan, [$kind, @overlay, [map { [splice @word, 0, 4] } 1 .. $n]];
  } else {
    push @plan, [$kind, shift @word];
  }
}
for my $ns (@join) {
  my $fd = POSIX::open("/proc/$pid/ns/$ns", $O_CLOEXEC);
  defined $fd or die "/proc/$pid/ns/$ns could not be opened: $!\n";
  syscall($setns, $fd, $flag{$ns}) == 0 or die "joining the view's $ns namespace failed: $!\n";
}
my $source = sub {
  my $fd = POSIX::open($_[0], $O_PATH | $O_CLOEXEC);
  defined $fd or die "$_[0] could not be opened in the view: $!\n";
  "/proc/self/fd/$fd";
};
for my $p (grep { $_->[0] eq "overlay" } @plan) {
  my ($at, $upper) = ($p->[1], $source->($p->[3]));
  my @asked = ("overlay", $at, "overlay", 0, "lowerdir=$upper,upperdir=$upper,workdir=$upper,index=on,userxattr");
  if (syscall($mount, @asked) != 0 && $! == POSIX::EBUSY) {
    print $! + 0, " held $at\n";
    exit 1;
  }
}
for my $p (grep { $_->[0] eq "overlay" } @plan) {
  my ($under, $made) = @$p[2, 5];
  my @tmpfs = ("tmpfs", $under, "tmpfs", 0, "mode=0700");
  if (syscall($mount, @tmpfs) != 0) {
    print $! + 0, " tmpfs $under\n";
    exit 1;
  }
  for my $s (@$made) {
    my ($kind, undef, $path, $text) = @$s;
    if ($kind eq "dir") {
      mkdir "$under/$path" or die "the stand-in $under/$path could not be made in the view: $!\n";
    } else {
      open my $fh, ">", "$under/$path" or die "the stand-in $under/$path could not be made in the view: $!\n";
      print $fh $text;
      close $fh or die "the stand-in $under/$path could not be written in the view: $!\n";
    }
  }
  for my $s (@$made) {
    chmod oct($s->[1]), "$under/$s->[2]" or die "the stand-in $under/$s->[2] could not be given its mode in the view: $!\n";
  }
}
my @call = map {
  my ($kind, $at, $under, $upper, $work) = @$_;
  $kind eq "fresh"
    ? [$kind, $at, 0, $at, 0, $MS_REMOUNT, 0]
    : $kind eq "overlay"
    ? [$kind, $at, "overlay", $at, "overlay", 0, "lowerdir=" . $source->($at) . ":" . $source->($under) . ",upperdir=" . $source->($upper) . ",workdir=" . $source->($work) . ",userxattr"]
    : [$kind, $at, $source->($at), $at, 0, $MS_BIND | $MS_REC, 0];
} @plan;
for my $c (@call) {
  my ($kind, $at, @args) = @$c;
  next if syscall($mount, @args) == 0;
  print $! + 0, " $kind $at\n";
  exit 1;
}
`;

/** The first Linux that mounts an overlay in a user namespace: "allows non-privileged users to make use of Overlayfs" (kernelnewbies.org/Linux_5.11). */
const USERNS_OVERLAY: readonly [number, number] = [5, 11];

const kernelBelowFloor = (): boolean => {
  const [major = 0, minor = 0] = release().split(".").map(Number);
  const [floorMajor, floorMinor] = USERNS_OVERLAY;
  return major < floorMajor || (major === floorMajor && minor < floorMinor);
};

/** The mounter's one line for a refused mount ({@link MOUNTER}). */
const REFUSED = /^(\d+) (overlay|bind|tmpfs|fresh|held) (.+)$/su;

/** What the mounter mounts, as {@link REFUSED} names it. */
const MountKindSchema = z.enum(["overlay", "bind", "tmpfs", "fresh", "held"]);
type MountKind = z.infer<typeof MountKindSchema>;

const MOUNT_WORDS: Readonly<Record<MountKind, string>> = {
  overlay: "an overlay",
  bind: "a bind",
  tmpfs: "a tmpfs",
  fresh: "the overlay as it is, again,",
  held: "an overlay",
};

/**
 * The errnos of a mount that pass by themselves: an earlier overlay not let
 * go yet ({@link MOUNTER}), and a kernel short of memory for a moment. Any
 * other says something of the machine or the folder that stays so.
 */
const PASSING: ReadonlySet<number> = new Set([
  constants.errno.EBUSY,
  constants.errno.ENOMEM,
  constants.errno.EAGAIN,
  constants.errno.EINTR,
]);

/** Why the mounter did not mount: its words, whether that passes by itself ({@link PASSING}), and whether an earlier overlay is why. */
interface MountRefused {
  held: boolean;
  passes: boolean;
  said: string;
}

/** A file's text, or "" where it cannot be read: an unread file names no fact. */
const textOf = (path: string): string => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

/** The `Seccomp:` line of /proc/self/status (proc(5)). */
const SECCOMP_MODE = /^Seccomp:\s*(\d)/mu;
/** overlayfs among modules.dep's modules, compressed or not. */
const OVERLAY_MODULE = /(^|\/)overlay\.ko(\.[a-z]+)?:/mu;

/**
 * What this machine says of the mount's other gates, each read now and
 * named only as read: the security modules its kernel runs ("A list of
 * the active security modules can be found by reading
 * /sys/kernel/security/lsm", docs.kernel.org/admin-guide/LSM) and whether a
 * seccomp filter holds the agent (`Seccomp: 2` in /proc/self/status,
 * proc(5)). The mounter is the agent's child and inherits its filter ("any
 * child processes will be constrained to the same system call filters as
 * the parent", man7.org seccomp(2)).
 */
const gatesRead = (): string[] => {
  const facts: string[] = [];
  const lsm = textOf("/sys/kernel/security/lsm").trim();
  if (lsm) {
    facts.push(
      `its kernel runs the security modules ${lsm.split(",").join(", ")}`
    );
  }
  const seccomp = SECCOMP_MODE.exec(textOf("/proc/self/status"))?.[1];
  if (seccomp === "2") {
    facts.push("a seccomp filter holds the agent and the mounter it starts");
  }
  return facts;
};

/**
 * Whether this kernel can load overlayfs as a module: modules.dep names
 * every module the running kernel was built with (modules.dep(5)).
 */
const overlayLoadable = (): boolean =>
  OVERLAY_MODULE.test(textOf(join("/lib/modules", release(), "modules.dep")));

/**
 * The sentence for mount(2)'s `errno` at `at`: the call, the errno, the
 * path and the kernel, then only what was read beside them. EPERM has
 * several gates (a kernel before 5.11 for an overlay of the user's own, a
 * security module, a seccomp filter); none is named as the cause.
 */
const refusal = (at: string, code: number, kind: MountKind): string => {
  const overlay = kind === "overlay";
  const errno =
    Object.entries(constants.errno).find(([, value]) => value === code)?.[0] ??
    `errno ${code}`;
  const call = `mount(2) of ${MOUNT_WORDS[kind]} at ${at} in the view's user namespace said ${errno} on Linux ${release()}`;
  if (errno === "EPERM" && overlay && kernelBelowFloor()) {
    return `${at} could not be layered: ${call}, and Linux before ${USERNS_OVERLAY.join(".")} mounts no overlay of a user's own. Upgrade the kernel.`;
  }
  if (errno === "EPERM") {
    const facts = gatesRead();
    return `${at} could not be mounted in the view: ${call}${facts.length > 0 ? `; ${facts.join(", and ")}` : ""}.`;
  }
  if (errno === "ENODEV" && overlay) {
    return overlayLoadable()
      ? `${at} could not be layered: ${call}, so the kernel has no overlay filesystem loaded, and it can load one. Load it with \`sudo modprobe overlay\` (and name \`overlay\` in /etc/modules-load.d to keep it).`
      : `${at} could not be layered: ${call}, so the kernel has no overlay filesystem, and none is among its modules. Run a kernel built with overlayfs.`;
  }
  return `${at} could not be mounted in the view: ${call}.`;
};

/** One mount as the mounter reads it ({@link MOUNTER}). */
const mountWords = (mount: ViewMount): string[] => {
  if ("bind" in mount) {
    return ["bind", mount.bind];
  }
  if ("fresh" in mount) {
    return ["fresh", mount.fresh];
  }
  return [
    "overlay",
    mount.overlay,
    mount.standIns,
    mount.upper,
    mount.work,
    String(mount.standInsMade.length),
    ...mount.standInsMade.flatMap((standIn) => [
      standIn.kind,
      standIn.mode.toString(8),
      standIn.path,
      standIn.text,
    ]),
  ];
};

/**
 * `mounts` made in the view `record` names, by the mounter
 * ({@link MOUNTER}) joined to its holder: the process inside the view that
 * wrote the record, never bwrap's own, which stays in the host's
 * namespaces. Why it refused when it did ({@link MountRefused}), nothing
 * when all are made.
 */
const mountView = Effect.fnUntraced(function* (
  record: ViewRecord,
  mounts: readonly ViewMount[],
  env: Record<string, string>,
  perl: string
): Effect.fn.Return<MountRefused | undefined> {
  const stays = (why: string): MountRefused => ({
    held: false,
    passes: false,
    said: why,
  });
  const numbers =
    process.arch === "x64" || process.arch === "arm64"
      ? SYSCALLS[process.arch]
      : undefined;
  if (!numbers) {
    return stays(
      `CawCo mounts a view on x86_64 and aarch64 only, and this machine is ${process.arch}`
    );
  }
  const words = mounts.flatMap(mountWords);
  // Killed if the start is let go before it exits.
  const [code, said, failed] = yield* Effect.acquireUseRelease(
    Effect.sync(() =>
      Bun.spawn(
        [
          perl,
          "-e",
          MOUNTER,
          String(numbers.setns),
          String(numbers.mount),
          String(record.pid),
          ...(record.user === nsOf(process.pid, "user") ? [] : ["user"]),
          "mnt",
        ],
        {
          env,
          stdin: new Blob(words.flatMap((word) => [nameBytes(word), NUL])),
          stdout: "pipe",
          stderr: "pipe",
        }
      )
    ),
    (mounter) =>
      Effect.promise(() =>
        Promise.all([
          mounter.exited,
          new Response(mounter.stdout).text(),
          new Response(mounter.stderr).text(),
        ])
      ),
    (mounter) =>
      Effect.sync(() => {
        if (mounter.exitCode === null) {
          mounter.kill("SIGKILL");
        }
      })
  );
  if (code === 0) {
    return;
  }
  const refused = REFUSED.exec(said.slice(0, -1));
  if (refused) {
    const [, errno = "0", named, at = ""] = refused;
    const kind = MountKindSchema.parse(named);
    return {
      held: kind === "held",
      passes: PASSING.has(Number(errno)),
      said: refusal(at, Number(errno), kind),
    };
  }
  return stays(failed.trim() || `the mounter exited ${code}`);
});

/** How long {@link freshenView} waits for its remounts: a file system that answers none holds up no message. */
const FRESHEN_MS = VIEW_START_MS;

/**
 * Workspace `id`'s view of its folder read again: each overlay of it
 * remounted as it is, by the mounter ({@link MOUNTER}), which lets go of
 * every name the kernel keeps for it that nothing is using (fs/super.c
 * `reconfigure_super` calls `shrink_dcache_sb`, on every kernel from
 * {@link USERNS_OVERLAY} on, and overlayfs ignores a remount's options). The
 * next look at a file is then at F's own as it is. Nothing running there is
 * disturbed, and what a process holds open stays as it has it. Answers false
 * when the workspace has no such view, or it isn't running: one started
 * later starts fresh. Throws, with why, when it could not be.
 */
export const freshenView = async (id: string): Promise<boolean> => {
  const layer = layerSync(id);
  const view = layer?.form === "overlay" ? viewMember(id) : undefined;
  if (!(layer && view)) {
    return false;
  }
  // The promise edge of the remounts.
  const refused = await runPromise(
    mountView(
      view,
      (layer.mounts ?? []).map(({ at }) => ({ fresh: at })),
      { ...hostEnvironment(), PATH: trustedPath() },
      systemProgram("perl")
    ).pipe(
      Effect.timeoutOrElse({
        duration: FRESHEN_MS,
        orElse: () =>
          Effect.succeed({ said: `no answer within ${FRESHEN_MS / 1000} s` }),
      })
    )
  );
  if (refused) {
    throw new Error(refused.said);
  }
  return true;
};

/**
 * Moves into its first word, inside the view, and runs the rest in place of
 * itself. nsenter's own `--wd=DIR` opens DIR before it enters the namespace
 * (util-linux nsenter.c `open_target_fd`), so the working directory would
 * be the person's folder beneath the view, not the view.
 */
const VIEW_CD = 'cd -- "$1" || exit 125; shift; exec "$@"';

/**
 * Each overlay's own `work/work` given back to its owner (0700) once the
 * view is mounted: the kernel makes it with no mode bits at all
 * (overlayfs `ovl_workdir_create`), which leaves the workspace's state dir
 * a folder its owner's tools cannot read or remove (a walk, `du`, a
 * scratch fleet's collection: EACCES). The overlay itself works in it as
 * the mounter, its owner.
 */
const openWorkDirs = async (
  mounts: readonly { work: string }[]
): Promise<void> => {
  await Promise.all(
    mounts.map((mount) =>
      chmod(join(mount.work, "work"), 0o700).catch(() => undefined)
    )
  );
};

/**
 * `argv` run in workspace `id`'s view, in `cwd` there: `nsenter` into its
 * member `pid`'s mount namespace (which starts it at the namespace's root),
 * and its user namespace when that is not ours (an agent run as root makes
 * none), keeping our uid (`--preserve-credentials`); then `cwd` is entered
 * as the view has it ({@link VIEW_CD}) and `argv` replaces that shell.
 */
export const viewArgv = (
  pid: number,
  cwd: string,
  argv: readonly string[]
): string[] => [
  systemProgram("nsenter"),
  "-t",
  String(pid),
  ...(nsOf(pid, "user") === nsOf(process.pid, "user") ? [] : ["-U"]),
  "-m",
  "--preserve-credentials",
  "--",
  systemProgram("sh"),
  "-c",
  VIEW_CD,
  "cawco-view",
  cwd,
  ...argv,
];

/**
 * `path` in workspace `id`'s view as this process reaches it, through its
 * member `pid`'s root (proc(5) `/proc/[pid]/root`): for reading and writing
 * files only. Never a working directory or a real path: getcwd(2) and
 * realpath(3) there answer the host's.
 */
export const viewPath = (pid: number, path: string): string =>
  `/proc/${pid}/root${path}`;

/** How long the processes of a view have to leave once killed. */
const VIEW_END_MS = 5000;

/** A process a view's end killed: its pid and command line. */
export interface ViewProcess {
  command: string;
  pid: number;
}

/**
 * Ends workspace `id`'s view: every process that holds it (the holder, its
 * sessions, its boundary and the sandboxes that made, anything they left:
 * {@link viewHolders}), SIGKILLed until none is left. Its overlays go some
 * time after, and the next start waits for that ({@link ensureView}).
 * Answers the processes it ended besides the holder, each
 * with its command line as it was read before its kill, and those that
 * would not go.
 */
export const endView = (
  id: string
): Promise<{ ended: ViewProcess[]; left: number[] }> =>
  // The promise edge of the view's end (workspace.ts's archive).
  runPromise(viewTurns.withLock(id, endViewNow(id)));

/** How long {@link endViewNow} gives what it killed before it reads the view's members again. */
const VIEW_KILL_SETTLE_MS = 50;

const endViewNow = Effect.fnUntraced(function* (
  id: string
): Effect.fn.Return<{ ended: ViewProcess[]; left: number[] }, Rejected> {
  const record = readViewRecord(id);
  const started = yield* Clock.currentTimeMillis;
  const ended = new Map<number, string>();
  // Read again each round, mark and all: once its last process is gone, the
  // namespace's number may be another's within the same round.
  const round = Effect.fnUntraced(function* (members: readonly number[]) {
    const named = yield* fromPromise(() =>
      Promise.all(
        members
          .filter((pid) => !ended.has(pid))
          .map(async (pid) => [pid, (await commandLine(pid)) ?? ""] as const)
      )
    );
    for (const [pid, command] of named) {
      ended.set(pid, command);
    }
    for (const pid of members) {
      signalPid(listedPid(pid), "SIGKILL");
    }
    yield* Effect.sleep(VIEW_KILL_SETTLE_MS);
    return viewHolders(id);
  });
  const first = viewHolders(id);
  const left =
    first.length === 0
      ? first
      : yield* round(first).pipe(
          Effect.repeat({
            while: (members) =>
              Clock.currentTimeMillis.pipe(
                Effect.map(
                  (now) => members.length > 0 && now - started < VIEW_END_MS
                )
              ),
          })
        );
  if (left.length === 0) {
    yield* fromPromise(async () => {
      await rm(viewFile(id), { force: true });
      // Nothing lays over the host's stores any more.
      await forgetStores(id);
    });
  }
  return {
    ended: [...ended]
      .filter(([pid]) => pid !== record?.pid && !left.includes(pid))
      .map(([pid, command]) => ({ pid, command })),
    left,
  };
});

// ----------------------------------------------------------------- the copy

/**
 * macOS: `renamex_np(2)` with `RENAME_SWAP`, which swaps two paths in one
 * step: the clone's `node_modules` link and its own clone of F's trade
 * places with no moment where neither is there.
 */
const RENAME_SWAP = 0x2;

const openDarwin = () =>
  dlopen("libSystem.B.dylib", {
    renamex_np: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.u32] as const,
      returns: FFIType.i32,
    },
  });
let darwin: ReturnType<typeof openDarwin> | undefined;
const swapPaths = (a: string, b: string): void => {
  darwin ??= openDarwin();
  const from = Buffer.from(`${a}\0`);
  const to = Buffer.from(`${b}\0`);
  if (darwin.symbols.renamex_np(ptr(from), ptr(to), RENAME_SWAP) !== 0) {
    throw new Error(`${a} and ${b} could not be swapped`);
  }
};

/** The one dependency tree that is linked, not cloned, as a copy starts. */
const LINKED_MODULES = "node_modules";

/** What a clone could not read or make, thrown: a copy that lacks a file of the folder's would read as the delegate's deletion of it. */
const allCloned = ({ refused }: CloneSaid, into: string): void => {
  if (refused.length > 0) {
    throw new Error(
      `${namedAndMore(refused)} could not be cloned into ${into}`
    );
  }
};

/** Those of `folders` that stand as folders, as bytes. */
const standing = async (folders: readonly string[]): Promise<Bytes[]> => {
  const found = await Promise.all(
    folders.map(async (path) =>
      (await lstat(path).catch(() => undefined))?.isDirectory()
        ? [bytesOf(path)]
        : []
    )
  );
  return found.flat();
};

/** Each path of `paths` in the base `base` made what the tree `from` has there now: cloned from it, or gone; `folders`, those there without what they hold. Every one is tried, in the base's own closed folders too, and those that could not be are answered. */
export const basedOn = async (
  base: string,
  from: string,
  paths: readonly string[],
  folders: readonly string[]
): Promise<string[]> => {
  const failed: string[] = [];
  const each = async (
    path: string,
    act: (into: string) => Promise<void>
  ): Promise<void> => {
    const parts = path.split("/");
    try {
      await onceOpen({
        act: () => act(join(base, path)),
        folders: await standing(
          parts.map((_, at) => join(base, ...parts.slice(0, at)))
        ),
      });
    } catch (error) {
      failed.push(path);
      console.warn(
        `[workspace] ${path} landed and is not in ${base} yet: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };
  const cloned = async (clone: CloneTree, path: string): Promise<void> => {
    await each(path, async (into) => {
      const above = path.split("/").slice(0, -1);
      for (const [at] of above.entries()) {
        const over = join(base, ...above.slice(0, at + 1));
        // A link there leads out of the base: nothing goes through it.
        if (
          (await lstat(over).catch(() => undefined))?.isDirectory() === false
        ) {
          await rm(over);
        }
      }
      await removeTree(into);
      if (await heldAt(from, path)) {
        await makeFolder(dirname(into));
        allCloned(await clone({ from: join(from, path), into }), into);
        const had = hadMode(join(from, path));
        if (had !== undefined) {
          await chmod(diskName(into), had);
        }
      }
    });
  };
  if (paths.length > 0) {
    await withCloner(async (clone) => {
      for (const path of paths) {
        await cloned(clone, path);
      }
    });
  }
  for (const path of folders) {
    if (
      (await heldAt(from, path)) &&
      (await lstat(join(from, path))).isDirectory()
    ) {
      await each(path, (into) => makeFolder(into));
    }
  }
  return failed;
};

/**
 * The clone of `folder` at `path`, its root `node_modules` a link to
 * `folder`'s, and the same clone again at `base`, with no `node_modules`:
 * neither holds what kept-out.ts names, so the change set reads the
 * folder's own of each as untouched.
 */
const cloneFolder = async (
  folder: string,
  path: string,
  base: string
): Promise<boolean> => {
  // The folder the copies are cut in first (`~/.worktrees`, which a machine
  // that never had a workspace has not got), then the copy itself, which
  // must not be there already.
  await makeFolder(dirname(path), { mode: 0o755 });
  await makeFolder(path, { mode: 0o755, exclusive: true });
  await makeFolder(base, { mode: 0o700 });
  const kept = await keptOut();
  await closedInCopies(folder, [path, base], () =>
    withCloner(async (clone) => {
      for (const into of [path, base]) {
        allCloned(
          await clone({
            from: folder,
            into,
            isMade: true,
            kept,
            skip: [LINKED_MODULES],
          }),
          into
        );
      }
    })
  );
  const modules = await lstat(join(folder, LINKED_MODULES)).catch(
    () => undefined
  );
  if (!modules?.isDirectory()) {
    return false;
  }
  await symlink(join(folder, LINKED_MODULES), join(path, LINKED_MODULES));
  return true;
};

/** Each workspace's own clone of its modules being made: one at a time, shared by whoever asks meanwhile. */
const owning = makeJoin<string, void>();

/**
 * The copy's own clone of F's root `node_modules`, made beside the link and
 * swapped in for it in one step ({@link swapPaths}), then the link removed.
 * Once per workspace at a time; again after an agent restart cut one short
 * (its partial clone is removed first).
 */
export const ownModules = (id: string): Promise<void> =>
  // The promise edge of the clone, shared by every caller while it runs.
  owning.runPromise(id, async () => {
    const layer = await readLayer(id);
    if (!(layer?.form === "copy" && layer.modules === "linked")) {
      return;
    }
    const linked = join(layer.path, LINKED_MODULES);
    const cloning = join(layer.path, `.${LINKED_MODULES}.cawco-cloning`);
    await removeTree(cloning);
    await makeFolder(cloning, { mode: 0o755, exclusive: true });
    const source = join(layer.folder, LINKED_MODULES);
    allCloned(
      await withCloner((clone) =>
        clone({ from: source, into: cloning, isMade: true })
      ),
      cloning
    );
    const link = await lstat(linked).catch(() => undefined);
    if (link?.isSymbolicLink()) {
      swapPaths(cloning, linked);
      await rm(cloning, { force: true });
    } else {
      // The delegate replaced the link itself: its own tree stands.
      await removeTree(cloning);
    }
    await writeLayer(id, { ...layer, modules: "own" });
    console.info(
      `[workspace] ${id}: its own clone of ${source} is in place of the link`
    );
  });

// --------------------------------------------------------------- the making

/** Each folder of `at`, F's own or a disk mounted in it, as it is now, by its path from F ({@link placeOf}). */
const placesAt = async (
  folder: string,
  at: readonly string[]
): Promise<Record<string, string>> =>
  Object.fromEntries(
    await Promise.all(
      at.map(async (path) => [
        wayFrom(folder, path),
        placeOf(await lstat(diskName(path), { bigint: true })),
      ])
    )
  );

/**
 * Workspace `id`'s layer of `folder`, made: on Linux its view's dirs and
 * record, nothing copied, and its view mounted; on macOS the clone at
 * `path` and its base. Recorded unmade before anything is made; the create
 * marks it made once all of it is whole ({@link markMade}).
 */
export const makeLayer = async (
  id: string,
  folder: string,
  path: string
): Promise<Layer> => {
  const kind: WorkspaceKind = "folder";
  const started = Date.now();
  if (process.platform === "linux") {
    const dir = layerDir(id);
    const mounts = [folder, ...mountsUnder(folder).layered].map((at, n) => ({
      at,
      upper: join(dir, "mounts", String(n), "upper"),
      work: join(dir, "mounts", String(n), "work"),
    }));
    const layer: Layer = {
      folder,
      form: "overlay",
      kind,
      made: false,
      mounts,
      names: namesFile(dir),
      path: folder,
      places: await placesAt(
        folder,
        mounts.map(({ at }) => at)
      ),
      started,
    };
    await writeLayer(id, layer);
    await ensureView(id, layer);
    const { denied } = await leftOutOf(id, layer);
    listNames(namesFile(dir), folder, {
      at: mounts.map(({ at }) => at),
      left: [LINKED_MODULES, ...denied].filter((one) => one !== ""),
    });
    return layer;
  }
  const base = join(layerDir(id), "base");
  const layer: Layer = {
    base,
    folder,
    form: "copy",
    kind,
    made: false,
    path,
    started,
  };
  await writeLayer(id, layer);
  const linked = await cloneFolder(folder, path, base);
  const made: Layer = {
    ...layer,
    cloned: Date.now(),
    ...(linked ? { modules: "linked" as const } : {}),
  };
  await writeLayer(id, made);
  if (linked) {
    ownModules(id).catch((error: unknown) =>
      console.warn(
        `[workspace] ${id}: its own clone of ${join(folder, LINKED_MODULES)} was not made, so it reads that folder's through the link: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }
  return made;
};

/**
 * Workspace `id`'s layer whole: its create finished (workspace.ts
 * `createWorkspace`), so it is never cleared as one cut short.
 */
export const markMade = async (id: string): Promise<void> => {
  const layer = await readLayer(id);
  if (layer && !layer.made) {
    await writeLayer(id, { ...layer, made: true });
  }
};

/**
 * Removes workspace `id`'s layer: its view's processes ended and its layer
 * dir gone (Linux; F is never touched), or the clone and its base (macOS,
 * and a repository's clone). Throws, nothing removed, when a process of
 * the view will not end.
 *
 * It begins with one rename, before anything is deleted: a copy or a clone
 * goes from its path first, whichever it is, so what stands there once the
 * removal is on record is someone's since; and the record becomes the mark
 * that says so ({@link goingFile}). An agent that ends before the first
 * leaves the workspace whole, and one that ends after leaves what no reader
 * takes for the workspace ({@link layerOf}) and {@link finishRemoval} takes
 * away.
 *
 * A copy (macOS) takes a step more before that, for an agent of 0.1.22 or
 * before, which knows no such mark and takes a copy that stands with no
 * record for a folder of loose files: its record says it was never made,
 * which every build clears as it starts. With both gone, that agent answers
 * what this archive did.
 */
export const removeLayer = async (id: string, layer: Layer): Promise<void> => {
  // Every Linux workspace's view, a clone's too: its layer dir holds the
  // uppers its overlays write.
  const { left } = await endView(id);
  if (left.length > 0) {
    throw new Error(
      `workspace ${id}'s view still holds pid ${left.join(", ")} after SIGKILL, so its layer was not removed`
    );
  }
  await stopNames(layer.names);
  if (hasOwnPath(layer)) {
    const removing = removingOf(layer.path);
    await removeTree(removing);
    if (await readLayer(id)) {
      await writeLayer(id, { ...layer, made: false });
    }
    await rename(layer.path, removing).catch(unlessGone(undefined));
  }
  await placeStreamedFile(layerFile(id), goingFile(id)).catch(
    unlessGone(undefined)
  );
  await takeAway(id, layer);
};

/** Whether `layer`'s copy is a folder of its own, and not the person's. */
const hasOwnPath = ({ folder, form, path }: Layer): boolean =>
  form !== "overlay" && path !== folder;

/** The uppers workspace `id`'s state has with no record of what they are of: none while a removal goes on, whose mark says so. */
export const uppersAlone = async (id: string): Promise<string[]> => {
  if (await readRecord(goingFile(id), LayerSchema)) {
    return [];
  }
  const mounts = join(layerDir(id), "mounts");
  const names = await namesAt(mounts);
  const uppers: string[] = [];
  for (const name of names) {
    const upper = join(mounts, name, "upper");
    if (await lstat(upper).catch(unlessGone(undefined))) {
      uppers.push(upper);
    }
  }
  return uppers;
};

/** What {@link removeLayer} has left to do of workspace `id`, whose copy was at `path`, when its agent ended in it. */
export const finishRemoval = async (
  id: string,
  path: string
): Promise<void> => {
  const going = await readRecord(goingFile(id), LayerSchema);
  if (going) {
    // The copy went from its path before the mark was written: what stands there is someone's since.
    if (
      hasOwnPath(going) &&
      (await lstat(going.path).catch(unlessGone(undefined)))
    ) {
      console.warn(
        `[workspace] ${id}: ${going.path} was made again since its copy went from there, so it is left as it is`
      );
    }
    await takeAway(id, going);
    return;
  }
  if (clonePath(id, path)) {
    await removeTree(removingOf(path));
  }
  await removeTree(layerDir(id));
  await rm(layerFile(id), { force: true });
};

/** Where a copy or clone at `path` is deleted: beside it, on its disk. */
const removingOf = (path: string): string => `${path}.cawco-removing`;

/** The files of workspace `id`'s `layer` deleted, then its mark. */
const takeAway = async (id: string, layer: Layer): Promise<void> => {
  if (hasOwnPath(layer)) {
    await removeTree(removingOf(layer.path));
  }
  await removeTree(layerDir(id));
  await rm(goingFile(id), { force: true });
};

// ----------------------------------------------------------- the change set

const openLibc = () =>
  dlopen("libc.so.6", {
    lgetxattr: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u64] as const,
      returns: FFIType.i64,
    },
  });
let libc: ReturnType<typeof openLibc> | undefined;

/**
 * Whether the upper dir `path` is opaque: it replaced the lower dir of its
 * name whole (made where a deleted one was), so nothing of F's dir shows
 * through it. overlayfs marks it `overlay.opaque` = `y`, in the `user.`
 * namespace when mounted in a user namespace (`userxattr`), else
 * `trusted.` (overlayfs.rst, "Whiteouts and opaque directories").
 */
const isOpaque = (path: string): boolean => {
  libc ??= openLibc();
  const lib = libc;
  const file = Buffer.concat([nameBytes(path), NUL]);
  const value = Buffer.alloc(4);
  return ["user.overlay.opaque", "trusted.overlay.opaque"].some((name) => {
    const key = Buffer.from(`${name}\0`);
    const got = Number(
      lib.symbols.lgetxattr(ptr(file), ptr(key), ptr(value), value.length)
    );
    return got >= 1 && value[0] === "y".charCodeAt(0);
  });
};

/**
 * Whether the upper dir `path` was copied up from a lower one, which the
 * delegate then only wrote in: overlayfs notes where such a dir came from
 * (`overlay.origin`), and one the delegate made came from nowhere.
 */
export const isCopiedUp = (path: string): boolean => {
  libc ??= openLibc();
  const lib = libc;
  const file = Buffer.concat([nameBytes(path), NUL]);
  return ["user.overlay.origin", "trusted.overlay.origin"].some((name) => {
    const key = Buffer.from(`${name}\0`);
    // Asked its size alone: a filesystem with no file handles leaves it empty.
    return Number(lib.symbols.lgetxattr(ptr(file), ptr(key), null, 0)) >= 0;
  });
};

/** What a change set leaves out ({@link leftOutOf}). */
interface LeftOut {
  denied: string[];
  places: string[];
}

/**
 * What workspace `id`'s change set never carries: `denied`, each by its path
 * from F, and `places`, the full paths among them the boundary refuses,
 * which no landing writes by any other name either ({@link refuser}). A path
 * is left out, written or deleted ({@link notCarried}, {@link sparing}):
 * - each one its boundary denies the delegate writing, read from the one
 *   list the boundary is built from: its policy's write denies (core
 *   workspace-policy.ts `workspacePolicy`), as the boundary last ran with
 *   them (its `policy.json`) and as they stand now, each credential store as
 *   named and as resolved (core paths/host-policy.ts `credentialStores`,
 *   which the policy denies already, so a store the policy gains or loses
 *   since is denied either way), and CawCo's and srt's own paths at F (core
 *   clone-denies.ts `cloneDenies`). Not the policy's read denies: they hold
 *   the home itself, which the policy reads back where the workspace works.
 *   Whatever is there is the sandbox's own mount point, a stand-in, or its
 *   removal, and F's own for the workspace's whole life.
 * - each one under F a harness writes for itself: its homes, caches and
 *   logs ({@link PASSTHROUGH}), the host's own where the host has them, the
 *   view's alone where it has not, and what it writes into another
 *   program's place ({@link HARNESS_FILES}), the view's alone. Not where F
 *   is one of them or lies in one: a workspace of `~/.config/opencode` is
 *   the delegate's work on it.
 * A copy's (macOS) clone-side paths are read at the copy, F's at F. `""`
 * when F itself lies in one.
 */
export const leftOutOf = async (id: string, layer: Layer): Promise<LeftOut> => {
  const [then, now] = await Promise.all([
    readRecord(workspacePolicyFile(id), PolicySchema),
    workspacePolicy({ id, path: layer.path }),
  ]);
  const paths = [
    ...(then?.denyWrite ?? []),
    ...now.denyWrite,
    ...credentialStores().flatMap((store) => [store, resolveDenied(store)]),
    ...cloneDenies(layer.folder).map((deny) => deny.path),
  ];
  const roots = [...new Set([layer.folder, layer.path, now.clone])];
  const left = new Set<string>();
  for (const path of paths) {
    for (const root of roots) {
      if (within(root, path)) {
        left.add("");
      } else if (within(path, root)) {
        left.add(relative(root, path));
      }
    }
  }
  for (const path of [...PASSTHROUGH(), ...HARNESS_FILES()]) {
    if (path !== layer.folder && within(path, layer.folder)) {
      left.add(relative(layer.folder, path));
    }
  }
  return { denied: [...left], places: paths };
};

/** A path by its own name alone. */
const asWritten = (rel: string): string => rel;

/**
 * The paths the change set never carries, written or deleted, at or under
 * each: every path the boundary denies the delegate writing and every path a
 * harness writes for itself ({@link leftOutOf}: whatever is there in the
 * upper or the copy is the sandbox's own mount point, a stand-in, its
 * removal, or the harness's own, never the delegate's work), and the linked
 * tree; however each is {@link spelled}, or as `read` has it.
 */
const notCarried = (
  denied: readonly string[],
  read: (rel: string) => string = spelled
): ((rel: string) => boolean) => {
  const left = [LINKED_MODULES, ...denied].map(read);
  return (rel) => {
    const at = read(rel);
    return (
      at.startsWith(`.${LINKED_MODULES}.cawco-`) ||
      left.some(
        (path) => path === "" || at === path || at.startsWith(`${path}/`)
      )
    );
  };
};

/**
 * Whether F holds its `rel` at its own path: it is there, and each folder
 * from F down to it is a folder, no link, so that a change at one of those
 * folders reaches it.
 */
export const heldAt = async (folder: string, rel: string): Promise<boolean> => {
  if (!(await lstat(diskName(nameIn(folder, rel))).catch(() => undefined))) {
    return false;
  }
  const parts = rel.split("/");
  for (let depth = 1; depth < parts.length; depth += 1) {
    const info = await lstat(
      diskName(nameIn(folder, parts.slice(0, depth).join("/")))
    ).catch(() => undefined);
    if (!info?.isDirectory()) {
      return false;
    }
  }
  return true;
};

/** What F has at its own `rel` ({@link heldAt}); undefined when it has nothing there, whatever a link on the way leads to: that is no file of F's. */
export const entryIn = async (folder: string, rel: string) => {
  const path = nameIn(folder, rel);
  const info = (await heldAt(folder, rel))
    ? await lstat(diskName(path), { bigint: true }).catch(() => undefined)
    : undefined;
  return info && asItself(path, info);
};

/** What {@link entryIn} reads of an entry. */
type Found = NonNullable<Awaited<ReturnType<typeof entryIn>>>;

/** What a folder's {@link stampOf} begins with. */
const FOLDER_STAMP = "folder:";

/** An entry of F as it stands, told from the same path once anyone changed it: a file or link by what every write moves, a folder by when it was made, since what it holds moves the rest. */
export const stampOf = (info: Found): string =>
  info.isDirectory()
    ? `${FOLDER_STAMP}${info.birthtimeNs}`
    : `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;

/** Whether an upper holds a whiteout there: the delegate deleted the path by name. */
export const isWhiteout = (info: Found): boolean =>
  info.isCharacterDevice() && info.rdev === 0n;

/**
 * `changes` with nothing that would take from F a path left out that it
 * holds ({@link leftOutOf}): a delete of a folder above one becomes the deletes of
 * everything else in it, the denied path and the folders down to it kept;
 * a write there, a file or link put in place of that folder
 * ({@link putOne}), is left out.
 */
const sparing = async (
  folder: string,
  changes: readonly ChangedPath[],
  denied: readonly string[],
  skip: (rel: string) => boolean
): Promise<ChangedPath[]> => {
  const held: string[] = [];
  for (const rel of denied) {
    if (rel && (await heldAt(folder, rel))) {
      held.push(rel);
    }
  }
  const holds = (rel: string): boolean =>
    held.some((path) => spelled(path).startsWith(`${spelled(rel)}/`));
  const around = async (dir: string): Promise<ChangedPath[]> => {
    const out: ChangedPath[] = [];
    for (const name of await namesAt(nameIn(folder, dir)).catch(() => [])) {
      const rel = nameIn(dir, name);
      if (skip(rel)) {
        continue;
      }
      if (holds(rel)) {
        out.push(...(await around(rel)));
      } else {
        out.push({ path: rel, change: "delete" });
      }
    }
    return out;
  };
  const spared: ChangedPath[] = [];
  for (const change of changes) {
    if (!holds(change.path)) {
      spared.push(change);
    } else if (change.change === "delete") {
      spared.push(...(await around(change.path)));
    }
  }
  return spared;
};

/**
 * An entry the delegate gave another spelling of its name, where F's disk
 * takes both for one, as APFS takes `readme` and `README`: `path`, by the
 * delegate's names; `was`, its last name as the delegate began with it.
 */
export interface Respelled {
  isFolder: boolean;
  path: string;
  was: string;
}

/** Of the entries `same` that a disk opens for the name `name`, the one that is it: one alone, or among hard links the one that reads as it. */
const asOne = (same: readonly string[], name: string): string | undefined =>
  same.length > 1
    ? (same.find((one) => folded(one) === folded(name)) ?? same[0])
    : same[0];

/** The names of the folder `dir` that are there, by the entry each opens. */
const opensAt = async (
  dir: string,
  names: readonly string[]
): Promise<Map<string, string[]>> => {
  const opened = new Map<string, string[]>();
  await forEach(names, async (name) => {
    const info = await lstat(diskName(nameIn(dir, name)), {
      bigint: true,
    }).catch(() => undefined);
    if (info) {
      const id = entryId(info);
      opened.set(id, [...(opened.get(id) ?? []), name]);
    }
  });
  return opened;
};

/**
 * Each of `fresh` that the disk of the folder `dir` takes for one of `gone`,
 * with that one: it opens one entry for both, and lists but one of them. Two
 * it lists are two, however they read, and so are two it opens nothing for.
 */
const spelledAnew = async (
  dir: string,
  fresh: readonly string[],
  gone: readonly string[]
): Promise<Map<string, string>> => {
  const pairs = new Map<string, string>();
  const opened = await opensAt(dir, gone);
  if (opened.size === 0) {
    return pairs;
  }
  const listed = new Set(await namesAt(dir));
  for (const [id, names] of await opensAt(dir, fresh)) {
    for (const name of names) {
      const was = asOne(
        (opened.get(id) ?? []).filter(
          (one) => !(listed.has(one) && listed.has(name))
        ),
        name
      );
      if (was !== undefined) {
        pairs.set(name, was);
      }
    }
  }
  return pairs;
};

/** What the tree `tree` itself calls its entry at `rel`, which its disk may open by other names; undefined when nothing is there. */
export const nameAt = async (
  tree: string,
  rel: string
): Promise<string | undefined> => {
  const dir = nameIn(tree, folderOf(rel));
  const name = leafOf(rel);
  const listed = await namesAt(dir);
  if (listed.includes(name)) {
    return name;
  }
  const [id] = (await opensAt(dir, [name])).keys();
  return id === undefined
    ? undefined
    : asOne((await opensAt(dir, listed)).get(id) ?? [], name);
};

/** Whether the tree `tree` has an entry at `rel` by those very names, each folder's too, and not only one its disk opens for them. */
const isCalled = async (tree: string, rel: string): Promise<boolean> => {
  for (let at = rel; at; at = folderOf(at)) {
    if ((await nameAt(tree, at)) !== leafOf(at)) {
      return false;
    }
  }
  return true;
};

/** A path by the names the delegate began with, each name in it that is one of `respelled` as it was. */
const begunAs = (
  respelled: readonly Respelled[]
): ((rel: string) => string) => {
  const names = new Map(respelled.map(({ path, was }) => [path, was]));
  return (rel) =>
    names.size === 0
      ? rel
      : rel
          .split("/")
          .map(
            (name, at, parts) =>
              names.get(parts.slice(0, at + 1).join("/")) ?? name
          )
          .join("/");
};

/** One entry of a tree, as the change set compares it. */
interface Entry {
  /** When anything of it changed last, its tags among it; none in a record of one. */
  ctimeNs?: bigint;
  kind: "file" | "link" | "dir" | "other";
  mode: number;
  mtimeNs: bigint;
  size: number;
}

const entryAt = async (path: string): Promise<Entry | undefined> => {
  const info = await lstat(diskName(path), { bigint: true }).catch(
    () => undefined
  );
  if (!info) {
    return;
  }
  asItself(path, info);
  let kind: Entry["kind"] = "other";
  if (info.isSymbolicLink()) {
    kind = "link";
  } else if (info.isDirectory()) {
    kind = "dir";
  } else if (info.isFile()) {
    kind = "file";
  }
  return {
    ctimeNs: info.ctimeNs,
    kind,
    // biome-ignore lint/suspicious/noBitwiseOperators: a mode's permission bits
    mode: Number(info.mode & 0o7777n),
    mtimeNs: info.mtimeNs,
    size: Number(info.size),
  };
};

/** A file or link of a copy, and when anything of it changed last. */
interface CopiedFile {
  ctimeNs: bigint | undefined;
  path: string;
}

/** Whether nothing of an entry of the delegate's, changed last at `ctimeNs`, has changed since its copy stood whole; false where that is not noted. */
const isUntouched = ({ cloned }: Layer, ctimeNs: bigint | undefined): boolean =>
  cloned !== undefined &&
  ctimeNs !== undefined &&
  Number(ctimeNs) / 1e6 < cloned;

/** What the file or link at `path` says: a link's target, a file's bytes hashed; undefined for anything else, or what can't be read. */
const contentAt = async (path: string): Promise<string | undefined> => {
  try {
    const info = await lstat(diskName(path));
    if (info.isSymbolicLink()) {
      return await targetAt(path);
    }
    if (!info.isFile()) {
      return;
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(diskName(path))) {
      hash.update(chunk);
    }
    return hash.digest("hex");
  } catch {
    // Unread, it is told the same as nothing.
  }
};

/** Whether the files or links at `path` and `other` say the same; false where either can't be read. */
const saysSame = async (
  path: string,
  other: string | undefined
): Promise<boolean> => {
  const says = await contentAt(path);
  return says !== undefined && says === other;
};

/** Where one tree walk of the change set stands: F, the walk's root, and the paths it never carries. */
interface Walk {
  changes: ChangedPath[];
  folder: string;
  /** Each folder gone into, but for the walk's own. */
  folders: string[];
  /** What F has in a folder the delegate made anew, and that folder lacks: no mark of its own says it was deleted ({@link hiddenIn}). */
  hidden: string[];
  skip: (rel: string) => boolean;
}

/** What of F an upper dir holding `names` takes from F at `lower`: a file or link the dir took the place of, or, where it `hides` F's own, what F's dir there has besides. */
const lowerDeletes = async (
  walk: Walk,
  lower: string,
  names: readonly string[],
  hides: boolean
): Promise<void> => {
  const there = await lstat(diskName(lower)).catch(() => undefined);
  if (there && !there.isDirectory()) {
    walk.changes.push({ path: wayFrom(walk.folder, lower), change: "delete" });
    return;
  }
  if (!(there && hides)) {
    return;
  }
  for (const name of await namesAt(lower)) {
    const rel = wayFrom(walk.folder, nameIn(lower, name));
    if (!(names.includes(name) || walk.skip(rel))) {
      walk.hidden.push(rel);
    }
  }
};

/**
 * `hidden` ({@link Walk}) as the delegate of workspace `id` sees it: what
 * is gone from its own view it deleted. What its view shows all the same, or
 * can't say, is no deletion, whatever an upper's marks read as, and stays.
 */
const hiddenIn = async (
  id: string,
  layer: Layer,
  hidden: readonly string[]
): Promise<{ deleted: ChangedPath[]; stays: string[] }> => {
  const deleted: ChangedPath[] = [];
  const stays: string[] = [];
  if (hidden.length === 0) {
    return { deleted, stays };
  }
  const pid = await ensureView(id, layer);
  await forEach(hidden, async (path) => {
    const at = viewPath(pid, nameIn(layer.folder, path));
    const seen = await lstat(diskName(at)).then(
      () => true,
      (error: unknown) => !isNotThere(error)
    );
    if (seen) {
      stays.push(path);
    } else {
      deleted.push({ change: "delete", path });
    }
  });
  return { deleted, stays };
};

/**
 * The upper dir `upper` of a view's overlay at `at`, as changes to F's
 * paths: each file and link it holds is written, each whiteout (a character
 * device 0:0) deleted, an opaque dir's F entries that it does not hold
 * deleted too, and a file or link of F's that a dir took the place of.
 */
const upperChanges = async (
  id: string,
  folder: string,
  at: string,
  upper: string,
  skip: (rel: string) => boolean
): Promise<Pick<Walk, "changes" | "folders" | "hidden">> => {
  const walk: Walk = { changes: [], folder, folders: [], hidden: [], skip };
  /** `over`, whether a folder above `dir` hides F's own: then so does `dir`, whose own mark overlayfs leaves out. */
  const down = async (dir: string, over: boolean): Promise<void> => {
    // One it can't read holds work it can't say: that throws, and lands nothing.
    const names = await namesAt(nameIn(upper, dir));
    const hides = over || (dir !== "" && isOpaque(nameIn(upper, dir)));
    if (dir) {
      const rel = wayFrom(folder, nameIn(at, dir));
      walk.folders.push(rel);
      await openedWay(id, folder, rel);
      await lowerDeletes(walk, nameIn(at, dir), names, hides);
    }
    for (const name of names) {
      const inner = nameIn(dir, name);
      const rel = wayFrom(folder, nameIn(at, inner));
      if (skip(rel)) {
        continue;
      }
      const info = await lstat(diskName(nameIn(upper, inner)), {
        bigint: true,
      });
      await openedFor(id, nameIn(upper, inner), info);
      if (info.isDirectory()) {
        await down(inner, hides);
      } else if (isWhiteout(info)) {
        walk.changes.push({ path: rel, change: "delete" });
      } else if (info.isFile() || info.isSymbolicLink()) {
        walk.changes.push({ path: rel, change: "write" });
      }
    }
  };
  await down("", false);
  return walk;
};

/** Whether `now` and `then` are the same entry by kind, size, time and mode. */
const sameEntry = (now: Entry | undefined, then: Entry | undefined): boolean =>
  now !== undefined &&
  then !== undefined &&
  now.kind === then.kind &&
  now.size === then.size &&
  now.mtimeNs === then.mtimeNs &&
  now.mode === then.mode;

/**
 * The copy at `path` against its `base`, as changes to F's paths: each file
 * or link whose kind, size, time or mode differs, or that the base lacks, is
 * written; each the copy lacks is deleted. Where the copy has a folder in
 * place of a link, the base has nothing under it: what the link leads to is
 * no part of either. `files` is every file and link the copy has: one the
 * same by all that may have another tag.
 *
 * A name that differs from the base's only as a disk takes two spellings for
 * one entry is no deletion of one and a new other. Where the disk of F, at
 * `folder`, has them as one, it is {@link Respelled}, a file written under its
 * name now. Where only the copy's disk does, F has two names: the one goes
 * and the other is new.
 */
const copyChanges = async (
  id: string,
  path: string,
  { base, folder }: { base: string; folder: string },
  skip: (rel: string) => boolean
): Promise<
  Pick<Walk, "changes" | "folders"> & {
    files: CopiedFile[];
    respelled: Respelled[];
  }
> => {
  const changes: ChangedPath[] = [];
  const files: CopiedFile[] = [];
  const folders: string[] = [];
  const respelled: Respelled[] = [];
  /** The change at `rel`, `then` its path in the base when that has its folder, whose last name is `was` where it is respelled; what stands there in the copy, and the base's folder there when it has one too. */
  const one = async (
    rel: string,
    basedAt: string | undefined,
    was: string | undefined
  ): Promise<{ basedAt?: string; ctimeNs?: bigint; isFolder: boolean }> => {
    const [now, then] = await Promise.all([
      entryAt(nameIn(path, rel)),
      basedAt === undefined ? undefined : entryAt(nameIn(base, basedAt)),
    ]);
    const isFolder = now?.kind === "dir";
    const isRespelled =
      was !== undefined && isFolder === (then?.kind === "dir");
    if (isRespelled) {
      respelled.push({ isFolder, path: rel, was });
    }
    if (isFolder) {
      await readable(id, nameIn(path, rel), now);
      folders.push(rel);
      if (then && then.kind !== "dir") {
        changes.push({ path: rel, change: "delete" });
      }
      return { isFolder, ...(then?.kind === "dir" ? { basedAt } : {}) };
    }
    if (
      (now?.kind === "file" || now?.kind === "link") &&
      (isRespelled || !sameEntry(now, then))
    ) {
      await readable(id, nameIn(path, rel), now);
      changes.push({ path: rel, change: "write" });
    }
    return { ctimeNs: now?.ctimeNs, isFolder };
  };
  /** The names of the copy's folder `dir` that spell one of `gone` anew, each with that one and whether F's disk has the two apart. */
  const anewIn = async (
    dir: string,
    fresh: readonly string[],
    gone: readonly string[]
  ): Promise<Map<string, { isApart: boolean; was: string }>> => {
    const anew = new Map<string, { isApart: boolean; was: string }>();
    if (fresh.length === 0 || gone.length === 0) {
      return anew;
    }
    const inFolder = await spelledAnew(nameIn(folder, dir), fresh, gone);
    const inCopy = await spelledAnew(nameIn(path, dir), fresh, gone);
    for (const [name, was] of new Map([...inCopy, ...inFolder])) {
      const isApart =
        !inFolder.has(name) && (await nameAt(folder, nameIn(dir, was))) === was;
      anew.set(name, { isApart, was });
    }
    return anew;
  };
  /** The copy's names in its folder `dir`, whose own in the base is `based`, each with its path there and what it was called; what is gone from there is noted. */
  const namesOf = async (
    dir: string,
    based: string
  ): Promise<{ basedAt?: string; name: string; was?: string }[]> => {
    const mine = await namesAt(nameIn(path, dir));
    const had = new Set(await namesAt(nameIn(base, based)));
    const has = new Set(mine);
    const gone = [...had].filter(
      (name) => !(has.has(name) || skip(nameIn(dir, name)))
    );
    const fresh = mine.filter((name) => !had.has(name));
    const anew = await anewIn(dir, fresh, gone);
    const kept = new Set<string>();
    const named = mine.map((name) => {
      const spelling = anew.get(name);
      if (!spelling) {
        return { basedAt: nameIn(based, name), name };
      }
      const { isApart, was } = spelling;
      if (isApart) {
        return { name };
      }
      kept.add(was);
      return { basedAt: nameIn(based, was), name, was };
    });
    for (const name of gone) {
      if (!kept.has(name)) {
        changes.push({ path: nameIn(dir, name), change: "delete" });
      }
    }
    return named;
  };
  const down = async (
    dir: string,
    based: string | undefined
  ): Promise<void> => {
    const names: { basedAt?: string; name: string; was?: string }[] =
      based === undefined
        ? (await namesAt(nameIn(path, dir))).map((name) => ({ name }))
        : await namesOf(dir, based);
    for (const { basedAt, name, was } of names) {
      const rel = nameIn(dir, name);
      if (skip(rel)) {
        continue;
      }
      const entry = await one(rel, basedAt, was);
      if (entry.isFolder) {
        await down(rel, entry.basedAt);
      } else {
        files.push({ ctimeNs: entry.ctimeNs, path: rel });
      }
    }
  };
  await down("", "");
  return { changes, files, folders, respelled };
};

/** The mount of a view whose upper has what the delegate wrote at `target`: the deepest that holds it. */
const mountHolding = (layer: Layer, target: string) =>
  [...(layer.mounts ?? [])].reverse().find((each) => within(target, each.at));

/** Where the delegate's version of `rel` is read on the host: the upper that holds it, or the copy. */
export const delegateFile = (layer: Layer, rel: string): string | undefined => {
  if (layer.form !== "overlay") {
    return nameIn(layer.path, rel);
  }
  const target = nameIn(layer.folder, rel);
  const mount = mountHolding(layer, target);
  return mount ? nameIn(mount.upper, wayFrom(mount.at, target)) : undefined;
};

/** Paths of F the delegate wrote, by the tree on the host that has them: `from`, that tree; `under`, where F has it; `paths`, each from there. */
export interface WrittenFrom {
  from: string;
  paths: string[];
  under: string;
}

/** `written`, paths of F the delegate wrote, each where its version is read on the host ({@link delegateFile}): what a carry copies (workspace.ts `carryChanged`). */
export const writtenFrom = (
  layer: Layer,
  written: readonly string[]
): WrittenFrom[] => {
  if (layer.form !== "overlay") {
    return [{ from: layer.path, paths: [...written], under: "" }];
  }
  const trees = new Map<string, WrittenFrom>();
  for (const rel of written) {
    const target = nameIn(layer.folder, rel);
    const mount = mountHolding(layer, target);
    if (!mount) {
      throw new Error(`${target} is in no layer of the workspace's view`);
    }
    const tree = trees.get(mount.at) ?? {
      from: mount.upper,
      paths: [],
      under: wayFrom(layer.folder, mount.at),
    };
    tree.paths.push(wayFrom(mount.at, target));
    trees.set(mount.at, tree);
  }
  return [...trees.values()];
};

/**
 * What a folder workspace's conflicts are read against, kept in its carry
 * while it is away: its landings' history, when its view of F began among it,
 * and what its base had at each path it changed (a copy), and in each folder
 * it deleted. A change the person made there meanwhile is then the conflict,
 * or what stays, that it would have been.
 */
const SinceSchema = z.object({
  ...HISTORY,
  /** The entries it spelled anew ({@link Respelled}). */
  respelled: z
    .array(
      z.object({ isFolder: z.boolean(), path: z.string(), was: z.string() })
    )
    .optional(),
  was: z
    .record(
      z.string(),
      z.object({
        kind: z.enum(["file", "link", "dir", "other"]),
        mode: z.number(),
        mtimeNs: z.string(),
        size: z.number(),
        /** A file's or link's {@link contentAt}. */
        content: z.string().optional(),
      })
    )
    .optional(),
});
type Was = NonNullable<z.infer<typeof SinceSchema>["was"]>;

/** Every path in the folder `rel` of the tree `tree`, a folder before what it holds. */
const pathsUnder = async (tree: string, rel: string): Promise<string[]> => {
  const out: string[] = [];
  for (const name of await namesAt(nameIn(tree, rel))) {
    const path = nameIn(rel, name);
    out.push(path);
    if ((await lstat(diskName(nameIn(tree, path)))).isDirectory()) {
      out.push(...(await pathsUnder(tree, path)));
    }
  }
  return out;
};

/** What the carry of workspace `layer`, whose changes are `changed`, keeps for its conflicts, written to `file`. */
export const keepSince = async (
  file: string,
  layer: Layer,
  { changed, respelled }: Pick<ChangeSet, "changed" | "respelled">
): Promise<void> => {
  const { base, going, kept, landings, modes, places, said } = layer;
  const scan = scanOf(layer, respelled);
  const had: string[] = [];
  for (const { change, path } of changed) {
    if (
      change === "write" &&
      ((await entryIn(layer.folder, path)) || (await stoodThere(scan, path)))
    ) {
      had.push(path);
    }
  }
  const { shown, staging, started, tags, wrote } = layer;
  const was: Was = {};
  for (const { path } of base ? changed : []) {
    const tree = base ?? "";
    const entry = await entryAt(nameIn(tree, path));
    const paths =
      entry?.kind === "dir"
        ? [path, ...(await pathsUnder(tree, path))]
        : [path];
    for (const one of paths) {
      const then = await entryAt(nameIn(tree, one));
      if (then) {
        was[one] = {
          ...then,
          content: await contentAt(nameIn(tree, one)),
          mtimeNs: String(then.mtimeNs),
        };
      }
    }
  }
  await writeStateFile(
    file,
    JSON.stringify({
      going,
      had,
      kept,
      landings,
      modes,
      places,
      said,
      shown,
      staging,
      started,
      tags,
      wrote,
      ...(respelled.length > 0 ? { respelled } : {}),
      ...(base ? { was } : {}),
    } satisfies z.infer<typeof SinceSchema>)
  );
};

/** What F's folders had for tags as the work `file` was written of began. */
export const tagsBegun = async (
  file: string
): Promise<Record<string, FileAttribute[]>> =>
  (await readRecord(file, SinceSchema))?.tags ?? {};

/** The entries `file` keeps as spelled anew ({@link keepSince}), a folder before what is in it. */
export const respelledSince = async (file: string): Promise<Respelled[]> =>
  (await readRecord(file, SinceSchema))?.respelled ?? [];

/** Whether `now`, at `path` in a base cloned from F as it is now, is what the base before it `was` there. */
const isAsBefore = async (
  path: string,
  now: Entry,
  was: Was[string] | undefined
): Promise<boolean> =>
  sameEntry(now, was && { ...was, mtimeNs: BigInt(was.mtimeNs) }) &&
  (await saysSame(path, was?.content));

/**
 * Workspace `id`'s layer, made again of F as it is now with its `changed`
 * paths put back, reading its conflicts against what `file` kept
 * ({@link keepSince}). With none kept (a carry of a build before 2026-12-25)
 * each path F has is a conflict once, both versions shown, and nothing in a
 * folder it deleted goes; so is each a copy's record holds with no content.
 */
export const readSince = async (
  id: string,
  file: string,
  changed: readonly string[]
): Promise<void> => {
  const layer = await readLayer(id);
  if (!layer) {
    return;
  }
  const {
    respelled = [],
    was,
    ...history
  } = (await readRecord(file, SinceSchema)) ?? { started: 0 };
  // A record with none says nothing of F's folders, and those of F as it is now are no start.
  await writeLayer(id, { ...layer, places: undefined, ...history });
  for (const path of layer.base ? changed : []) {
    await asBefore(layer.base ?? "", path, was);
  }
  // A name someone else gave one since is then no name the delegate began with.
  for (const { path, was: name } of layer.base ? respelled : []) {
    await calledIn(layer.base ?? "", nameIn(folderOf(path), name));
  }
};

/** When the work of the carry whose record is `file` began ({@link HISTORY.started}): a workspace made again of it goes on from there, in every build; undefined with none kept. */
export const startedAt = async (file: string): Promise<number | undefined> =>
  (await readRecord(file, SinceSchema))?.started;

/** Whether F, seen by workspace `id` made of it now, has at a path what it had there as the work began that `file` tells of ({@link keepSince}): nobody has changed that since. */
export const asItBegan = async (
  id: string,
  file: string
): Promise<(rel: string) => Promise<boolean>> => {
  const [layer, since] = await Promise.all([
    readLayer(id),
    readRecord(file, SinceSchema),
  ]);
  if (!(layer && since)) {
    return () => Promise.resolve(false);
  }
  const { respelled = [], was, ...history } = since;
  const then: Layer = { ...layer, places: undefined, ...history };
  const scan = scanOf(then, respelled);
  return async (rel) => {
    if (then.base) {
      const at = nameIn(then.base, rel);
      const now = await entryAt(at);
      const before = was?.[rel];
      if (!now || now.kind === "dir") {
        return now?.kind === before?.kind;
      }
      return await isAsBefore(at, now, before);
    }
    const info = await entryIn(layer.folder, rel);
    if (!info) {
      return !then.had?.includes(rel);
    }
    return info.isDirectory()
      ? await isBegun(scan, rel)
      : (await fileStands(scan, rel, info)) !== "other";
  };
};

/** What F's folders had for permissions as the work began that `file` tells of, by path. */
export const modesBegun = async (
  file: string
): Promise<Readonly<Record<string, number>>> =>
  (await readRecord(file, SinceSchema))?.modes ?? {};

/** The entry of the tree `tree` that its disk opens for `rel` called that; whether it was called otherwise. */
export const calledIn = async (tree: string, rel: string): Promise<boolean> => {
  const name = await nameAt(tree, rel);
  if (name === undefined || name === leafOf(rel)) {
    return false;
  }
  await rename(
    diskName(nameIn(tree, nameIn(folderOf(rel), name))),
    diskName(nameIn(tree, rel))
  );
  return true;
};

/** `rel` of the base `base`, cloned from F as it is now, so that what F has there otherwise than the base before it `was` reads as changed since. */
const asBefore = async (
  base: string,
  rel: string,
  was: Was | undefined
): Promise<void> => {
  const now = await entryAt(nameIn(base, rel));
  if (now?.kind !== "dir") {
    if (now && !(await isAsBefore(nameIn(base, rel), now, was?.[rel]))) {
      // No entry of F has this time.
      await lutimes(diskName(nameIn(base, rel)), 0, 0);
    }
    return;
  }
  // What came into the folder since is no part of what the delegate deleted.
  for (const one of await pathsUnder(base, rel)) {
    const at = await entryAt(nameIn(base, one));
    const then = was?.[one];
    if (
      at &&
      (at.kind === "dir"
        ? then?.kind !== "dir"
        : !(await isAsBefore(nameIn(base, one), at, then)))
    ) {
      await removeTree(nameIn(base, one));
    }
  }
};

/** What a path of F is on the disk now, asked just before it is written: whether that is no delegate's to write. */
export type Refuses = (rel: string) => Promise<boolean>;

/**
 * Whether a write or a delete at a path of the folder `folder` would reach
 * one of `places`, each a path the boundary refuses the delegate (a login,
 * CawCo's own), by another name than its own: by what the path is on the
 * disk, and not by how it is spelled. The entry there, the folders down to
 * it as the system follows them, a link's target among them, and those above
 * that are held to `places` by device and inode. So a folder of F's that is
 * a link to `~/.aws` is `~/.aws`, and so is `.AWS` on APFS; one that is not
 * there yet is told by its name ({@link spelled}). `known` holds each folder
 * looked at, for as long as nothing is written.
 */
export const refuser = async (
  folder: string,
  { denied, places }: LeftOut,
  known: Map<string, boolean> | undefined
): Promise<Refuses> => {
  const named = notCarried(denied);
  const out = new Set<string>();
  const above = new Set<string>();
  const all = new Set(places.flatMap((path) => [path, resolveDenied(path)]));
  for (const path of all) {
    const found = await lstat(diskName(path), { bigint: true }).catch(
      () => undefined
    );
    if (found) {
      out.add(entryId(found));
      for (let at = folderOf(path); at !== folderOf(at); at = folderOf(at)) {
        above.add(entryId(await stat(diskName(at), { bigint: true })));
      }
    }
  }
  /** Whether the folder at the real path `at`, or one above it, is one of them. */
  const isIn = async (at: string): Promise<boolean> => {
    const held = known?.get(at);
    if (held !== undefined) {
      return held;
    }
    const found = await lstat(diskName(at), { bigint: true });
    const inOne =
      out.has(entryId(found)) ||
      (folderOf(at) !== at && (await isIn(folderOf(at))));
    known?.set(at, inOne);
    return inOne;
  };
  return async (rel) => {
    if (named(rel)) {
      return true;
    }
    const target = nameIn(folder, rel);
    const there = await lstat(diskName(target), { bigint: true }).catch(
      () => undefined
    );
    if (there && (out.has(entryId(there)) || above.has(entryId(there)))) {
      return true;
    }
    // The deepest folder above it that is there, every link on the way followed.
    let real: string | undefined;
    for (let at = folderOf(target); !real; at = folderOf(at)) {
      real = await realPathOf(at).catch(() => undefined);
    }
    return await isIn(real);
  };
};

/** A workspace's change set, and what the delegate changed that no landing carries, as it would reach a place the boundary refuses by another name ({@link refuser}). */
export interface ChangeSet {
  changed: ChangedPath[];
  /** The folders F has too whose permissions the delegate changed. */
  folders: FolderMode[];
  /** What stays in F of the folders the delegate deleted: put or changed there since the start ({@link takenWith}). */
  left: string[];
  /** The folders the delegate made that hold nothing it wrote, the innermost of each: F has none there. */
  made: string[];
  /** What F's folders had for permissions as the view began, of those the delegate has something in ({@link HISTORY.modes}). */
  modes: Record<string, number>;
  /** Each folder of F's found to be the one it was as those were read ({@link Scan.places}). */
  places: Record<string, string>;
  refused: string[];
  /** What the delegate spelled anew: a file is in `changed` too. */
  respelled: Respelled[];
  /** The files and folders F has too that the delegate tagged, each with the tags to set there: what a file says is as F has it. */
  tagged: Tagged[];
  /** What F's files and folders had for tags as the view began ({@link HISTORY.tags}). */
  tags: Record<string, FileAttribute[]>;
  /** Folders with other permissions in F than the delegate's, where nothing tells who changed them, or that are locked there: F's stay. */
  unsure: string[];
  /** Entries whose tags F has otherwise than the delegate, and keeps (entry-tags.ts `tagsOwed`). */
  untagged: string[];
}

/** An entry of F, and tags of the delegate's to set on it. */
export interface Tagged {
  path: string;
  tags: FileAttribute[];
}

/** `candidates` as they may land in `folder`: a file or link that a folder took the place of stays when anything in that folder is refused. */
const parted = async (
  candidates: readonly ChangedPath[],
  refuses: Refuses
): Promise<Pick<ChangeSet, "changed" | "refused">> => {
  const refused = new Set<string>();
  for (const { path } of candidates) {
    if (await refuses(path)) {
      refused.add(path);
    }
  }
  const above = new Set(
    [...refused].flatMap((path) => {
      const parts = path.split("/");
      return parts.slice(1).map((_, at) => parts.slice(0, at + 1).join("/"));
    })
  );
  for (const { path } of candidates) {
    if (above.has(path)) {
      refused.add(path);
    }
  }
  return {
    changed: candidates.filter(({ path }) => !refused.has(path)),
    refused: [...refused].sort(),
  };
};

/**
 * Workspace `id`'s `layer` with what landed and its base could not take
 * ({@link HISTORY.behind}) taken now, from F, as the delegate may have changed
 * or deleted its own since: but only what F still has as the landing left it,
 * since the base says what of F's the delegate knows. What still can't be stays
 * on record. It writes the record, so only what no landing runs beside asks:
 * a landing, and a close (workspace.ts `landing`).
 */
export const caughtUp = async (id: string, layer: Layer): Promise<Layer> => {
  const { base, behind, folder } = layer;
  if (!(base && behind?.length)) {
    return layer;
  }
  const files: string[] = [];
  const folders: string[] = [];
  for (const path of behind) {
    const info = await entryIn(folder, path);
    if (!info || stampOf(info) === layer.wrote?.[path]) {
      (info?.isDirectory() ? folders : files).push(path);
    }
  }
  const left = await basedOn(base, folder, files, folders);
  const now: Layer = { ...layer, behind: left.length > 0 ? left : undefined };
  await writeLayer(id, now);
  return now;
};

/**
 * Workspace `id`'s change set: every path of F the delegate wrote or
 * deleted, read on the host from its upper dirs (Linux) or its copy against
 * the base (macOS), or for a stage clone's or pin's copy of F what it wrote
 * against F itself, with nothing at, under or holding a path its boundary
 * denies the delegate writing or a harness writes for itself
 * ({@link leftOutOf}, {@link notCarried}, {@link sparing}). What reaches
 * such a path by another name is `refused`, and said: it is the delegate's
 * own doing, where what stands at the path itself is the sandbox's.
 */
export const changeSetOf = (id: string, layer: Layer): Promise<ChangeSet> =>
  whileRead(id, () => readChangeSet(id, layer));

const readChangeSet = async (id: string, layer: Layer): Promise<ChangeSet> => {
  const left = await leftOutOf(id, layer);
  const { denied } = left;
  const skip = notCarried(denied, asWritten);
  let candidates: ChangedPath[];
  let folders: string[] = [];
  let respelled: Respelled[] = [];
  let files: CopiedFile[] = [];
  const stays: string[] = [];
  if (layer.form === "overlay") {
    const all = await Promise.all(
      (layer.mounts ?? []).map((mount) =>
        upperChanges(id, layer.folder, mount.at, mount.upper, skip)
      )
    );
    const hidden = await hiddenIn(
      id,
      layer,
      all.flatMap((one) => one.hidden)
    );
    candidates = [...all.flatMap(({ changes }) => changes), ...hidden.deleted];
    folders = all.flatMap((one) => one.folders);
    stays.push(...hidden.stays);
  } else if (layer.base) {
    ({
      changes: candidates,
      files,
      folders,
      respelled,
    } = await copyChanges(
      id,
      layer.path,
      { base: layer.base, folder: layer.folder },
      skip
    ));
    candidates.push(...(await inTheWay(layer, candidates)));
  } else if (layer.kind === "folder") {
    // A stage clone's or pin's copy of a folder ({@link layerOf}), read
    // against the folder itself: what ran in it wrote that the folder lacks
    // or has otherwise. What the folder has that it lacks is the folder's
    // own, which the copy mirrors (stage-clone.ts), and no change of its.
    candidates = (
      await copyChanges(
        id,
        layer.path,
        { base: layer.folder, folder: layer.folder },
        (rel) => skip(rel) || remadeInCopy(rel)
      )
    ).changes.filter((change) => change.change === "write");
  } else {
    throw new Error(
      `${layer.path} is a repository's clone, which lands by git, with no base to read changes against`
    );
  }
  for (const over of new Set(
    [...candidates.map(({ path }) => folderOf(path)), ...folders].sort()
  )) {
    await openedWay(id, layer.folder, over);
  }
  const spared = await sparing(
    layer.folder,
    candidates,
    denied,
    notCarried(denied)
  );
  const since = await Promise.all(
    spared.map(
      async ({ path }) =>
        layer.landed?.[path] !== undefined &&
        layer.landed[path] === (await versionStamp(layer, path))
    )
  );
  const own = spared.filter((_, at) => !since[at]);
  const scan = scanOf(layer, respelled);
  const anew = new Set(respelled.map(({ path }) => path));
  const differ = await Promise.all(
    own.map(async (change) => {
      if (change.change === "delete") {
        const deleted = await deletedIn(scan, change.path);
        stays.push(...deleted.stays);
        return deleted.isOwed;
      }
      return (
        (anew.has(change.path) &&
          (await nameAt(layer.folder, change.path)) !== leafOf(change.path)) ||
        (await differsFromFolder(layer, change.path))
      );
    })
  );
  const refuses = await refuser(layer.folder, left, new Map());
  const { changed, refused } = await parted(
    own.filter((_, at) => differ[at]),
    refuses
  );
  const rewritten = new Set([...changed.map(({ path }) => path), ...refused]);
  const same = [
    ...own.map(({ path }) => path),
    // What landed is no change of its again, but for tags no landing dealt with.
    ...spared.flatMap(({ change, path }, at) =>
      since[at] && change === "write" && !layer.tags?.[path] ? [path] : []
    ),
    ...files.flatMap(({ ctimeNs, path }) =>
      isUntouched(layer, ctimeNs) ? [] : [path]
    ),
  ].filter((path) => !rewritten.has(path));
  return {
    changed,
    refused,
    respelled,
    ...(await foldersIn(id, scan, folders, refuses)),
    ...(await taggedIn(id, scan, [...new Set([...folders, ...same])], refuses)),
    made: await emptyIn(layer, folders, changed, refuses),
    left: stays.sort(),
  };
};

/** The tags of F's entry at `path`; undefined where its owner has closed it. */
export const readableTags = (path: string): FileAttribute[] | undefined => {
  try {
    return tagsAt(bytesOf(path));
  } catch (error) {
    if (String(error).endsWith(`errno ${EACCES}`)) {
      return;
    }
    throw error;
  }
};
/** What the system answers of an entry one may not read (errno(3)). */
const EACCES = 13;

/** Whether a landing put the file, or made the folder, that F has or had at `rel`. */
const isPutThere = ({ landed, wrote }: Layer, rel: string): boolean =>
  landed?.[rel] !== undefined ||
  Boolean(wrote?.[rel]?.startsWith(FOLDER_STAMP));

/** What the delegate's and F's file or folder at `rel`, `info` in F, have for tags, and what it had as the delegate began: noted by a landing; none, where a landing from before tags landed put it and it is as that left it; or a copy's base's, or F's own while that is unchanged. Undefined where the two are no such pair. */
const tagsBoth = async (id: string, scan: Scan, rel: string, info: Found) => {
  const { begun, layer } = scan;
  const from = delegateFile(layer, rel);
  const found = from
    ? await lstat(diskName(from), { bigint: true }).catch(() => undefined)
    : undefined;
  if (
    !(from && found && (info.isFile() || info.isDirectory())) ||
    isUntouched(layer, found.ctimeNs) ||
    found.isDirectory() !== info.isDirectory() ||
    found.isFile() !== info.isFile()
  ) {
    return;
  }
  await openedFor(id, from, found);
  const mine = tagsAt(bytesOf(from));
  const theirs = readableTags(nameIn(layer.folder, rel));
  if (!theirs) {
    return;
  }
  const noted = layer.tags?.[rel];
  if (!noted && isPutThere(layer, rel)) {
    const began = isWrote(scan, rel, info) ? [] : undefined;
    return { isSame: false, mine, began, theirs };
  }
  if (layer.base) {
    const had = nameIn(layer.base, begun(rel));
    const then = await lstat(diskName(had), { bigint: true }).catch(
      () => undefined
    );
    return {
      isSame: then !== undefined && then.birthtimeNs === found.birthtimeNs,
      mine,
      began: noted ?? (then && tagsAt(bytesOf(had))),
      theirs,
    };
  }
  const isBegunWith = info.isDirectory()
    ? !isSince(layer, info.ctimeNs)
    : (await fileStands(scan, rel, info)) !== "other";
  return {
    isSame: layer.form === "overlay" && isCopiedUp(from),
    mine,
    began: noted ?? (isBegunWith ? theirs : undefined),
    theirs,
  };
};

/** Of `paths`, entries the delegate has something at, those F has too that it tagged and may write ({@link ChangeSet} `tagged`, `untagged`), and what each had for tags as the view began. */
const taggedIn = async (
  id: string,
  scan: Scan,
  paths: readonly string[],
  refuses: Refuses
): Promise<Pick<ChangeSet, "tagged" | "tags" | "untagged">> => {
  const tagged: Tagged[] = [];
  const tags: ChangeSet["tags"] = {};
  const untagged: string[] = [];
  const { folder, going = [], tags: noted } = scan.layer;
  const put = new Set(
    going.flatMap(({ change, path }) => (change === "write" ? [path] : []))
  );
  /** Whether a landing cut short had put F's entry there, or made it: it had no tags of its own. */
  const isCut = async (path: string, info: Found): Promise<boolean> =>
    info.isDirectory()
      ? !noted?.[path] && (await isMadeByCut(id, scan.layer, path, info))
      : put.has(path);
  for (const path of paths) {
    const info = await entryIn(folder, path);
    const found = info && (await tagsBoth(id, scan, path, info));
    if (!found || found.mine.length + found.theirs.length === 0) {
      continue;
    }
    const both = (await isCut(path, info))
      ? { ...found, isSame: false, began: [] }
      : found;
    if (both.began && info.isDirectory()) {
      tags[path] = [...both.began];
    }
    const { owed, stays } = tagsOwed(both);
    if (owed.length + Number(stays) === 0 || (await refuses(path))) {
      continue;
    }
    if (owed.length > 0) {
      tagged.push({ path, tags: owed });
    }
    if (stays) {
      untagged.push(path);
    }
  }
  return { tagged, tags, untagged };
};

/** The tags F's file at `rel` has once the delegate's is in its place ({@link tagsOver}). */
export const tagsToBe = async (
  id: string,
  scan: Scan,
  rel: string
): Promise<FileAttribute[]> => {
  const info = await entryIn(scan.layer.folder, rel);
  const both = info && (await tagsBoth(id, scan, rel, info));
  if (both) {
    return tagsOver(both);
  }
  const from = delegateFile(scan.layer, rel);
  return from ? tagsAt(bytesOf(from)) : [];
};

/** The folders of `respelled` that F still has by another name, each a path the delegate wrote: what is in one is no part of that. */
export const foldersAnew = async (
  { folder }: Layer,
  respelled: readonly Respelled[]
): Promise<ChangedPath[]> => {
  const owed: ChangedPath[] = [];
  for (const { isFolder, path } of respelled) {
    if (
      isFolder &&
      (await entryIn(folder, path))?.isDirectory() &&
      (await nameAt(folder, path)) !== leafOf(path)
    ) {
      owed.push({ change: "write", path });
    }
  }
  return owed;
};

/** A folder with the permissions the delegate's has. */
export interface FolderMode {
  mode: number;
  path: string;
}

/** The permission bits of `info`, chmod(2)'s whole range. */
const modeOf = (info: Found): number => Number(info.mode % 0o1_0000n);

/** The permissions the delegate's own folder at `rel` has; undefined when it has none there. */
export const delegateMode = async (
  layer: Layer,
  rel: string
): Promise<number | undefined> => {
  const from = delegateFile(layer, rel);
  const info = from
    ? await lstat(diskName(from), { bigint: true }).catch(() => undefined)
    : undefined;
  return from && info?.isDirectory() ? modeOf(asItself(from, info)) : undefined;
};

/** Whether the delegate made its folder at `rel`: it is no copy of one F had. */
export const isDelegates = async (
  layer: Layer,
  rel: string
): Promise<boolean> => {
  if (layer.form !== "overlay") {
    return (
      layer.base !== undefined &&
      (await entryAt(nameIn(layer.base, rel)))?.kind !== "dir"
    );
  }
  const mine = delegateFile(layer, rel);
  return mine !== undefined && !isCopiedUp(mine);
};

/** Of the delegate's `folders`, those it made with nothing in them that it wrote (`changed`): F has none there, or a file that goes. One that a landing made in F and that is gone from there is someone's own deletion since. */
const emptyIn = async (
  layer: Layer,
  folders: readonly string[],
  changed: readonly ChangedPath[],
  refuses: Refuses
): Promise<string[]> => {
  const written = changed.flatMap(({ change, path }) =>
    change === "write" ? [path] : []
  );
  const gone = new Set(
    changed.flatMap(({ change, path }) => (change === "delete" ? [path] : []))
  );
  const isMade = async (path: string): Promise<boolean> => {
    const theirs = await entryIn(layer.folder, path);
    if (
      (theirs && !gone.has(path)) ||
      layer.wrote?.[path]?.startsWith(FOLDER_STAMP) ||
      (await refuses(path))
    ) {
      return false;
    }
    return await isDelegates(layer, path);
  };
  const made: string[] = [];
  // The innermost come last: those over one of them are made with it.
  for (const path of folders.toReversed()) {
    const holds = [...written, ...made].some((one) =>
      one.startsWith(`${path}/`)
    );
    if (!holds && (await isMade(path))) {
      made.push(path);
    }
  }
  return made.toReversed();
};

/**
 * Of the delegate's `folders`, those F has with other permissions which the
 * delegate changed, with the ones it gave each; and what every one of them had
 * in F as the view began, where that is known. A folder's permissions are the
 * person's own once they are others than those: from then on they stay. They
 * are known from what a landing noted, a copy's base, or, on Linux, F's folder
 * itself while nothing in it or of it changed since the start. Where nothing
 * tells, they are taken for the person's, and the folder is `unsure`.
 */
const foldersIn = async (
  id: string,
  scan: Scan,
  folders: readonly string[],
  refuses: Refuses
): Promise<Pick<ChangeSet, "folders" | "modes" | "places" | "unsure">> => {
  const { layer } = scan;
  const changed: FolderMode[] = [];
  const unsure: string[] = [];
  const modes: Record<string, number> = {};
  for (const path of folders) {
    const theirs = await entryIn(layer.folder, path);
    if (!theirs?.isDirectory()) {
      continue;
    }
    const [mode, then] = await Promise.all([
      delegateMode(layer, path),
      modeThen(layer, path, theirs),
    ]);
    if (then !== undefined) {
      modes[path] = then;
    }
    const owed = await modeOwed(id, scan, { mode, path, then, theirs });
    if (owed === "unsure") {
      unsure.push(path);
    } else if (
      mode !== undefined &&
      owed === "owed" &&
      !(await refuses(path))
    ) {
      // One an older landing had made is noted, for a landing after this one is cut short too.
      modes[path] = then ?? modeOf(theirs);
      changed.push({ mode, path });
    }
  }
  return { folders: changed, modes, places: scan.places, unsure };
};

/** Whether F's folder `path`, `theirs`, is owed the permissions `mode` the delegate's has, `then` what it had as the view began: `unsure` where someone else changed them too, where nothing tells who did, or where it is locked. */
const modeOwed = async (
  id: string,
  scan: Scan,
  {
    mode,
    path,
    then,
    theirs,
  }: {
    mode: number | undefined;
    path: string;
    then: number | undefined;
    theirs: Found;
  }
): Promise<"owed" | "same" | "unsure"> => {
  const { layer } = scan;
  const now = modeOf(theirs);
  if (mode === undefined || mode === now || mode === then) {
    return "same";
  }
  if (isLockedAt(onDisk(bytesOf(nameIn(layer.folder, path))))) {
    return "unsure";
  }
  if (then === undefined) {
    return (await isMadeByOlder(id, layer, path, theirs)) ? "owed" : "unsure";
  }
  if (now !== then) {
    return "unsure";
  }
  return (await isBegun(scan, path)) || (await isCutShort(id, layer, path))
    ? "owed"
    : "same";
};

/** Whether F's folder `rel` may be the one the view is of: told by a copy's base, else as any folder on the way to a file ({@link foldersTo}). */
const isBegun = async (scan: Scan, rel: string): Promise<boolean> =>
  !scan.mounted || (await foldersTo(scan, rel)).stands !== "other";

/** What a landing calls the file `name` beside its place in F until it is whole, `staging` that landing's own ({@link HISTORY.staging}). */
export const stagingName = (name: string, staging: string): string =>
  `.${name}.cawco-${staging}`;

/** A {@link stagingName}, and the name it is of. */
const STAGING = /^\.(?<leaf>.+)\.cawco-[0-9a-f]{8}$/su;

/**
 * What a landing cut short left in F of files it had not yet renamed into
 * their places, by path; with `over`, only those in that folder. Such a file
 * is known by the name on record. An agent of 0.1.22 or before put none there:
 * then one with a name of that form is the landing's only if what it holds
 * says so ({@link isBeginning}), and any other is someone's own and stays.
 */
export const halvesOf = async (
  id: string,
  layer: Layer,
  over?: string
): Promise<string[]> => {
  const { folder, staging } = layer;
  const writes = new Set(
    (layer.going ?? []).flatMap(({ change, path }) =>
      change === "write" && (over ?? folderOf(path)) === folderOf(path)
        ? [path]
        : []
    )
  );
  const halves: string[] = [];
  if (staging !== undefined) {
    for (const path of writes) {
      const half = nameIn(folderOf(path), stagingName(leafOf(path), staging));
      halves.push(...((await heldAt(folder, half)) ? [half] : []));
    }
    return halves;
  }
  for (const parent of new Set([...writes].map(folderOf))) {
    if (parent !== "" && !(await heldAt(folder, parent))) {
      continue;
    }
    for (const name of await namesAt(nameIn(folder, parent))) {
      const path = nameIn(parent, STAGING.exec(name)?.groups?.leaf ?? "");
      const half = nameIn(parent, name);
      if (
        writes.has(path) &&
        !writes.has(half) &&
        (await isBeginning(id, layer, half, path))
      ) {
        halves.push(half);
      }
    }
  }
  return halves;
};

/** How much of two files is read at once to compare them. */
const COMPARED_BYTES = 1024 * 1024;

/**
 * Whether F's `half` is the delegate's file at `path`, whole or cut off
 * ({@link writtenOf}), or the same link. Only one made after the work began
 * can be the landing's. One with nothing of the file in it says nothing, so
 * it is the landing's only if it was made after the landing's record was last
 * written. What can't be read, or was made nobody knows when, is not known to
 * be.
 */
const isBeginning = async (
  id: string,
  layer: Layer,
  half: string,
  path: string
): Promise<boolean> => {
  const theirs = delegateFile(layer, path);
  if (theirs === undefined) {
    return false;
  }
  const ours = nameIn(layer.folder, half);
  const [had, has] = await Promise.all(
    [ours, theirs].map((at) =>
      lstat(diskName(at), { bigint: true }).catch(() => undefined)
    )
  );
  const isSinceBegun =
    had !== undefined &&
    had.birthtimeNs > 0n &&
    layer.started > 0 &&
    isSince(layer, had.birthtimeNs);
  if (!isSinceBegun) {
    return false;
  }
  if (had.isSymbolicLink() && has?.isSymbolicLink()) {
    return (await targetAt(ours)) === (await targetAt(theirs));
  }
  if (!(had.isFile() && has?.isFile()) || had.size > has.size) {
    return false;
  }
  const written = await writtenOf(ours, theirs, Number(had.size));
  if (written === 0) {
    const noted = await lstat(layerFile(id), { bigint: true });
    return had.birthtimeNs > noted.mtimeNs;
  }
  return written !== undefined;
};

/**
 * How many bytes of the file at `whole` the one at `half`, `size` bytes long,
 * begins with, where it has nothing but zeros after them: a big file is given
 * its size before it is written, so one cut off ends in them. Undefined where
 * it has something else, or one of the two can't be read.
 */
const writtenOf = async (
  half: string,
  whole: string,
  size: number
): Promise<number | undefined> => {
  const files = await Promise.all(
    [half, whole].map((at) =>
      openFile(diskName(at), "r").catch(() => undefined)
    )
  );
  let written: number | undefined;
  try {
    for (let from = 0; from < size; from += COMPARED_BYTES) {
      const length = Math.min(COMPARED_BYTES, size - from);
      const [mine, theirs] = await Promise.all(
        files.map(async (file) => {
          const into = Buffer.alloc(length);
          const read = await file?.read(into, 0, length, from);
          return read?.bytesRead === length ? into : undefined;
        })
      );
      if (!(mine && theirs)) {
        return;
      }
      if (written === undefined && mine.equals(theirs)) {
        continue;
      }
      const same =
        written === undefined
          ? mine.findIndex((byte, at) => byte !== theirs[at])
          : 0;
      if (!mine.subarray(same).equals(Buffer.alloc(length - same))) {
        return;
      }
      written ??= from + same;
    }
    return files.includes(undefined) ? undefined : (written ?? size);
  } finally {
    await Promise.all(files.map((file) => file?.close()));
  }
};

/** Whether F's folder `rel` is one a landing cut short had made: it holds nothing but what that was putting there, whole or not yet, and what one cut short before it had. */
const isCutShort = async (
  id: string,
  layer: Layer,
  rel: string
): Promise<boolean> => {
  const nextUnder = (path: string): string | undefined =>
    path.startsWith(`${rel}/`)
      ? path.slice(rel.length + 1).split("/", 1)[0]
      : undefined;
  const coming = new Set(
    [...(layer.going ?? []), ...(layer.landings?.changed ?? [])].map(
      ({ path }) => nextUnder(path)
    )
  );
  coming.delete(undefined);
  if (coming.size === 0) {
    return false;
  }
  for (const half of await halvesOf(id, layer, rel)) {
    coming.add(leafOf(half));
  }
  return (await namesAt(nameIn(layer.folder, rel))).every((name) =>
    coming.has(name)
  );
};

/** Whether F's folder `rel`, `info` now, was made since the delegate's start by a landing cut short ({@link isCutShort}). Not known of one made nobody knows when. */
const isMadeByCut = async (
  id: string,
  layer: Layer,
  rel: string,
  info: Found
): Promise<boolean> =>
  info.birthtimeNs > 0n &&
  layer.started > 0 &&
  isSince(layer, info.birthtimeNs) &&
  (await isCutShort(id, layer, rel));

/**
 * Whether F's folder `rel`, `info` now, is one that a landing begun by an
 * agent of 0.1.22 or before had made and left when it was cut short, as it
 * made it: that noted no permissions ({@link HISTORY.modes}). It made each
 * with those a new folder has, so one with others was given them since.
 */
const isMadeByOlder = async (
  id: string,
  layer: Layer,
  rel: string,
  info: Found
): Promise<boolean> =>
  layer.staging === undefined &&
  // biome-ignore lint/suspicious/noBitwiseOperators: a umask takes bits off
  modeOf(info) % 0o1000 === (0o777 & ~process.umask()) &&
  (await isMadeByCut(id, layer, rel, info));

/** What F's folder `rel`, `info` now, had for permissions as the delegate's view of it began ({@link foldersIn}); undefined where nothing tells. */
const modeThen = async (
  layer: Layer,
  rel: string,
  info: Found
): Promise<number | undefined> => {
  const noted = layer.modes?.[rel];
  if (noted !== undefined) {
    return noted;
  }
  if (layer.base) {
    const then = await entryAt(nameIn(layer.base, rel));
    return then?.kind === "dir" ? then.mode : undefined;
  }
  return isSince(layer, info.ctimeNs) ? undefined : modeOf(info);
};

/**
 * What stands in the way in F of a file a copy's delegate wrote, where the
 * copy has a folder: a file or link the person put in that folder's place,
 * which goes first, as any other the delegate has a folder in place of.
 */
const inTheWay = async (
  layer: Layer,
  changes: readonly ChangedPath[]
): Promise<ChangedPath[]> => {
  const known = new Set(changes.map(({ path }) => path));
  const found: ChangedPath[] = [];
  for (const { change, path } of changes) {
    const parts = change === "write" ? path.split("/") : [];
    for (let depth = 1; depth < parts.length; depth += 1) {
      const over = parts.slice(0, depth).join("/");
      const info = await entryIn(layer.folder, over);
      if (info && !info.isDirectory() && !known.has(over)) {
        known.add(over);
        found.push({ path: over, change: "delete" });
      }
    }
  }
  return found;
};

/** The delegate's version of `rel`, told from the same path once it wrote it again: `gone` where it has none, `folder` for a folder. */
export const versionStamp = async (
  layer: Layer,
  rel: string
): Promise<string> => {
  const from = delegateFile(layer, rel);
  const mine = from
    ? await lstat(diskName(from), { bigint: true }).catch(() => undefined)
    : undefined;
  if (!(from && mine) || isWhiteout(mine)) {
    return "gone";
  }
  if (mine.isDirectory()) {
    return "folder";
  }
  return stampOf(asItself(from, mine));
};

/** Whether the delegate has a folder at `rel`, by that very name: one its disk only opens for it is another path's. */
export const isFolderNow = async (
  layer: Layer,
  rel: string
): Promise<boolean> =>
  (await versionStamp(layer, rel)) === "folder" &&
  (layer.form === "overlay" || (await isCalled(layer.path, rel)));

/** What goes from F of a folder the delegate deleted, and what stays ({@link takenWith}). */
export interface Taken {
  /** Each file and link that goes, as it was found, and whether F's own is saved first. */
  files: { isSaved: boolean; path: string; stamp: string }[];
  /** Each folder that goes once nothing is in it, the inmost first. */
  folders: string[];
  stays: string[];
}

/**
 * How what F has at a path stands to the delegate's start: `same`, it is what
 * was there then, or what a landing of this workspace left; `other`, someone
 * else put or changed it since; `untold`, nothing left says which, so it is
 * taken for the same and F's own is saved before anything replaces it.
 */
export type Stands = "other" | "same" | "untold";

/** How a path stands with the folder it is in: `same` only when both are, `other` when either is. */
const lesser = (a: Stands, b: Stands): Stands => {
  if (a === "other" || b === "other") {
    return "other";
  }
  return a === "untold" ? a : b;
};

/** A folder of F's by what no one can give another: its device and inode, and when it was made. */
const placeOf = (info: Found): string =>
  `${info.dev}:${info.ino}:${info.birthtimeNs}`;

/** Whether `info` is what this workspace's landings left at `rel` (`wrote`), by its name now or the one it had then; a folder's says nothing where the filesystem keeps no time it was made. */
export const isWrote = (
  { begun, layer }: Pick<Scan, "begun" | "layer">,
  rel: string,
  info: Found
): boolean =>
  [rel, begun(rel)].some((path) => layer.wrote?.[path] === stampOf(info)) &&
  !(info.isDirectory() && info.birthtimeNs === 0n);

/** Whether `ns` is past the delegate's start. */
const isSince = (layer: Layer, ns: bigint): boolean =>
  Number(ns) / 1e6 > layer.started;

/** A folder of F's told by its record (`places`): undefined when it has none. */
const byPlace = (
  layer: Layer,
  rel: string,
  info: Found
): Stands | undefined => {
  const known = layer.places?.[rel];
  if (known === undefined) {
    return;
  }
  const now = placeOf(info);
  if (known === now) {
    return "same";
  }
  // Another device alone: numbered anew by a restart of the machine, or a
  // snapshot put in its place, which keeps the rest.
  const rest = (place: string) => place.slice(place.indexOf(":"));
  return rest(known) === rest(now) ? "untold" : "other";
};

/**
 * A folder of F's told by its times, `above` the folder it is in as it is
 * now, which is none for F itself. A name that comes to lead elsewhere moves
 * the ctime of the folder it is in, and a folder moved moves its own, which
 * no program can set. A file made or removed in a folder moves its ctime and
 * mtime alike, whoever's folder it is: so with one of each in both, nothing
 * tells whether it was moved there too.
 */
const byTimes = (
  layer: Layer,
  info: Found,
  above: Found | undefined
): Stands => {
  if (above && !isSince(layer, above.ctimeNs)) {
    return "same";
  }
  // Another filesystem that is no mount, as a btrfs subvolume: a move of it is on record in the folder above alone.
  if (above && above.dev !== info.dev) {
    return "untold";
  }
  if (!isSince(layer, info.ctimeNs)) {
    return "same";
  }
  return isSince(layer, info.birthtimeNs) || !isSince(layer, info.mtimeNs)
    ? "other"
    : "untold";
};

/** The folders from F down to one, as they stand to the start together. */
interface Over {
  /** That folder now; undefined where F has none there. */
  readonly info: Found | undefined;
  readonly stands: Stands;
}

/** One reading of F against the delegate's start: its mounts, and each path as it was first found. */
export interface Scan {
  /** A path by the names the delegate began with ({@link Respelled}). */
  readonly begun: (rel: string) => string;
  readonly files: Map<string, Promise<Stands>>;
  readonly folders: Map<string, Promise<Over>>;
  readonly layer: Layer;
  /** Linux: F's mount points now, and those its view was made over, by path from F. */
  readonly mounted:
    { begun: ReadonlySet<string>; now: ReadonlySet<string> } | undefined;
  /** Whether F had a file or link at a path as the view began, where that was listed (begun-names.ts); read once, when it is first asked. */
  readonly names: () => ReturnType<typeof namesListed>;
  /** Each folder found to be the one it was ({@link placeOf}), by path. */
  readonly places: Record<string, string>;
}

export const scanOf = (layer: Layer, respelled: readonly Respelled[]): Scan => {
  let names: ReturnType<typeof namesListed> | undefined;
  const scan = {
    begun: begunAs(respelled),
    files: new Map(),
    folders: new Map(),
    layer,
    names: () => {
      names ??= namesListed(layer.names);
      return names;
    },
    places: {},
  };
  // A copy's base tells each file by its content, wherever it came from.
  if (layer.form !== "overlay") {
    return { ...scan, mounted: undefined };
  }
  const { bound, layered } = mountsUnder(layer.folder);
  const from = (at: string) => wayFrom(layer.folder, at);
  return {
    ...scan,
    mounted: {
      begun: new Set((layer.mounts ?? []).map(({ at }) => from(at))),
      now: new Set([...bound, ...layered].map(from)),
    },
  };
};

/** How F's folder `rel` stands to the start, as what is named so in `above`. */
const folderStands = async (
  scan: Scan,
  rel: string,
  info: Found,
  above: Found | undefined
): Promise<Stands> => {
  const { begun, layer, mounted } = scan;
  if (!mounted) {
    const { base } = layer;
    const isBased =
      !base ||
      isWrote(scan, rel, info) ||
      ((await heldAt(base, begun(rel))) &&
        (await entryAt(nameIn(base, begun(rel))))?.kind === "dir");
    return isBased ? "same" : "other";
  }
  const isMount = mounted.now.has(rel);
  // F itself is no mount point in F, whether or not one is there.
  if (rel !== "" && isMount !== mounted.begun.has(rel)) {
    return "other";
  }
  if (isWrote(scan, rel, info)) {
    return "same";
  }
  return (
    byPlace(layer, rel, info) ??
    // What is mounted there is told by its record alone: its times are the disk's.
    (isMount ? "untold" : byTimes(layer, info, above))
  );
};

/** Whether F's filesystem keeps times that tell what was moved: one of another machine's or a program's keeps its own. */
const keepsTimes = (folder: string): boolean => {
  const type = fsTypeOf(folder);
  return type !== undefined && (LAYERED_TYPES.has(type) || type === "tmpfs");
};

/** F's folder `rel` and every one it is in, read once a scan ({@link Over}); on Linux alone, as a copy's files are told by what they say. */
const foldersTo = (scan: Scan, rel: string): Promise<Over> => {
  const known = scan.folders.get(rel);
  if (known) {
    return known;
  }
  const read = async (): Promise<Over> => {
    const { folder } = scan.layer;
    const over: Over =
      rel === ""
        ? { info: undefined, stands: keepsTimes(folder) ? "same" : "untold" }
        : await foldersTo(scan, folderOf(rel));
    const isUnder = rel === "" || over.info !== undefined;
    const info = isUnder
      ? await lstat(diskName(nameIn(folder, rel)), { bigint: true }).catch(
          () => undefined
        )
      : undefined;
    // From here down there is nothing of F's own.
    if (!info?.isDirectory()) {
      return { info: undefined, stands: over.stands };
    }
    const stands = lesser(
      over.stands,
      await folderStands(scan, rel, info, over.info)
    );
    if (stands === "same") {
      scan.places[rel] = placeOf(info);
    }
    return { info, stands };
  };
  const reading = read();
  scan.folders.set(rel, reading);
  return reading;
};

/** {@link foldersTo} the folder `rel` is in. */
const foldersOver = async (scan: Scan, rel: string): Promise<Over> =>
  scan.mounted
    ? await foldersTo(scan, folderOf(rel))
    : { info: undefined, stands: "same" };

/** Whether a copy's F has at `rel` what its base has, there called `begun`: a file or link by its content too, since one put back from elsewhere may have the same size and times. */
const isAsBased = async (
  { base, folder }: Layer & { base: string },
  rel: string,
  begun: string
): Promise<boolean> => {
  const [now, then] = await Promise.all([
    entryAt(nameIn(folder, rel)),
    (await heldAt(base, begun)) ? entryAt(nameIn(base, begun)) : undefined,
  ]);
  return (
    sameEntry(now, then) &&
    (await saysSame(nameIn(folder, rel), await contentAt(nameIn(base, begun))))
  );
};

/** How F's file or link `rel` itself, `info`, stands to the start, whatever folders it is in. */
const ownStands = async (
  { begun, layer, mounted }: Scan,
  rel: string,
  info: Found
): Promise<Stands> => {
  if (mounted) {
    return isSince(layer, info.ctimeNs) ||
      mounted.now.has(rel) !== mounted.begun.has(rel)
      ? "other"
      : "same";
  }
  const { base } = layer;
  return !base || (await isAsBased({ ...layer, base }, rel, begun(rel)))
    ? "same"
    : "other";
};

/** How F's file or link `rel`, `info`, stands to the delegate's start: itself, and every folder it is in up to F. */
export const fileStands = (
  scan: Scan,
  rel: string,
  info: Found
): Promise<Stands> => {
  const known = scan.files.get(rel);
  if (known) {
    return known;
  }
  const read = async (): Promise<Stands> => {
    const over = await foldersOver(scan, rel);
    if (isWrote(scan, rel, info)) {
      return "same";
    }
    return over.stands === "other"
      ? "other"
      : lesser(over.stands, await ownStands(scan, rel, info));
  };
  const reading = read();
  scan.files.set(rel, reading);
  return reading;
};

/**
 * What the delegate deleting F's folder `rel`, or putting a file in its
 * place, takes: what was in it at the start, as it was then, and what this
 * workspace's own landings put there. What anyone else put or changed there
 * since stays, a folder they made or moved there whole, and `rel` itself
 * when a folder it is in is no longer the one it was. Where that can't be
 * told ({@link Stands}), what goes of it is saved first.
 */
export const takenWith = async (scan: Scan, rel: string): Promise<Taken> => {
  const { layer } = scan;
  const taken: Taken = { files: [], folders: [], stays: [] };
  const down = async (path: string, over: Over): Promise<void> => {
    const info = await entryIn(layer.folder, path);
    if (!info) {
      return;
    }
    if (!info.isDirectory()) {
      const isOurs = isWrote(scan, path, info);
      if (isOurs || (await ownStands(scan, path, info)) !== "other") {
        const isSaved = over.stands === "untold" && !isOurs;
        taken.files.push({ isSaved, path, stamp: stampOf(info) });
      } else {
        taken.stays.push(path);
      }
      return;
    }
    const stands = lesser(
      over.stands,
      await folderStands(scan, path, info, over.info)
    );
    if (stands === "other") {
      taken.stays.push(path);
      return;
    }
    for (const name of await namesAt(nameIn(layer.folder, path))) {
      await down(nameIn(path, name), { info, stands });
    }
    taken.folders.push(path);
  };
  const first = await foldersOver(scan, rel);
  if (first.stands === "other") {
    taken.stays.push(rel);
  } else {
    await down(rel, first);
  }
  return taken;
};

/** Whether the delegate deleting `rel` is yet to be so in F, and what stays there of it. */
const deletedIn = async (
  scan: Scan,
  rel: string
): Promise<{ isOwed: boolean; stays: string[] }> => {
  const { layer } = scan;
  const there = await entryIn(layer.folder, rel);
  if (!there) {
    return { isOwed: false, stays: [] };
  }
  if (there.isDirectory()) {
    if (await isFolderNow(layer, rel)) {
      return { isOwed: false, stays: [] };
    }
    const { files, stays } = await takenWith(scan, rel);
    return { isOwed: files.length > 0 || stays.length === 0, stays };
  }
  // Gone with its folder, not by its name: it stays as it would there.
  return (await isNamed(layer, rel)) ||
    (await fileStands(scan, rel, there)) !== "other"
    ? { isOwed: true, stays: [] }
    : { isOwed: false, stays: [rel] };
};

/** Whether the delegate deleted `rel` by its name, or has a folder in its place, rather than a folder it was in. */
const isNamed = async (layer: Layer, rel: string): Promise<boolean> => {
  if (layer.form === "overlay") {
    const from = delegateFile(layer, rel);
    return !!from && !!(await lstat(diskName(from)).catch(() => undefined));
  }
  const over = await lstat(diskName(nameIn(layer.path, folderOf(rel)))).catch(
    () => undefined
  );
  return over?.isDirectory() ?? false;
};

/**
 * Whether the delegate still has the entry F has at `rel`, by another name
 * F's disk takes for it. Whatever a change set says, F's is then no file the
 * delegate deleted. Each folder is read once, as its first deletion is asked.
 */
export const stillHad = (layer: Layer): ((rel: string) => Promise<boolean>) => {
  const known = new Map<string, Promise<ReadonlySet<string>>>();
  const read = async (dir: string): Promise<ReadonlySet<string>> => {
    const own = delegateFile(layer, dir);
    const at = nameIn(layer.folder, dir);
    const theirs = new Set(await namesAt(at));
    const mine = own === undefined ? [] : await namesAt(own);
    return new Set(
      (
        await opensAt(
          at,
          mine.filter((name) => !theirs.has(name))
        )
      ).keys()
    );
  };
  return async (rel) => {
    const dir = folderOf(rel);
    const reading = known.get(dir) ?? read(dir);
    known.set(dir, reading);
    const info = await entryIn(layer.folder, rel);
    return info !== undefined && (await reading).has(entryId(info));
  };
};

/** What a delegate did in its folder that F does not have yet: the files and links it wrote or deleted, and the folders it made and left empty or gave other permissions ({@link ChangeSet}). */
export interface FolderWork {
  /** The folders whose names it spelled anew. */
  anew: ChangedPath[];
  changed: ChangedPath[];
  /** Each by its path: a write, as a landing says it. */
  folders: ChangedPath[];
  /** What F's folders had for permissions as the view began. */
  modes: ChangeSet["modes"];
  respelled: ChangeSet["respelled"];
  /** Each file and folder F has too that is changed in its tags, by its path. */
  tagged: string[];
  /** What F's folders had for tags as the view began. */
  tags: ChangeSet["tags"];
}

/** {@link FolderWork} of workspace `id`: what it holds, and what its carry saves. */
export const workOf = async (id: string, layer: Layer): Promise<FolderWork> => {
  const { changed, folders, made, modes, respelled, tagged, tags } =
    await changeSetOf(id, layer);
  return {
    anew: await foldersAnew(layer, respelled),
    changed,
    folders: foldersAs({ folders, made }),
    modes,
    respelled,
    tagged: tagged.map(({ path }) => path),
    tags,
  };
};

/** The folders of a change set as changes are told: each path is written. */
export const foldersAs = ({
  folders,
  made,
}: {
  folders: readonly { path: string }[];
  made: readonly string[];
}): ChangedPath[] =>
  [...new Set([...folders.map(({ path }) => path), ...made])].map((path) => ({
    change: "write",
    path,
  }));

/**
 * Whether what the delegate wrote at `rel` is not yet so in F: its F entry is
 * missing or another kind, size, link target or content. A change set landed
 * (folder-landing.ts) is so in F, and holds nothing more until the delegate
 * writes again.
 */
export const differsFromFolder = async (
  layer: Layer,
  rel: string
): Promise<boolean> => {
  const target = nameIn(layer.folder, rel);
  const there = await entryIn(layer.folder, rel);
  const from = delegateFile(layer, rel);
  const found = from
    ? await lstat(diskName(from), { bigint: true }).catch(() => undefined)
    : undefined;
  const mine = from && found && asItself(from, found);
  if (!(there && mine && from)) {
    return true;
  }
  if (mine.isSymbolicLink() || there.isSymbolicLink()) {
    return !(
      mine.isSymbolicLink() &&
      there.isSymbolicLink() &&
      (await targetAt(from)) === (await targetAt(target))
    );
  }
  if (!(mine.isFile() && there.isFile()) || mine.size !== there.size) {
    return true;
  }
  if (modeOf(mine) !== modeOf(there)) {
    return true;
  }
  const [a, b] = await Promise.all([
    readFile(diskName(from)),
    readFile(diskName(target)).catch(unlessClosed),
  ]);
  // What F's says can't be told where it is closed: one a landing put there has the time of the delegate's, to the millisecond.
  return b === undefined
    ? mine.mtimeNs / 1_000_000n !== there.mtimeNs / 1_000_000n
    : !a.equals(b);
};

/** For a read of a file of F's: nothing where its owner has closed it; any other failure stands. */
const unlessClosed = (error: unknown): undefined => {
  if (errnoCode(error) !== "EACCES") {
    throw error;
  }
};

/** What a copy's base has at `rel`, by the names the delegate began with: by that very name, as one its disk only opens for it is another path's. */
const inBase = async (
  { begun, layer }: Scan,
  rel: string
): Promise<Entry | undefined> => {
  const had = begun(rel);
  return layer.base &&
    (await heldAt(layer.base, had)) &&
    (await isCalled(layer.base, had))
    ? await entryAt(nameIn(layer.base, had))
    : undefined;
};

/**
 * Whether F, which has nothing at `rel` now, had something there that the
 * delegate began with, or that a landing of this workspace put there: someone
 * else took it away since. What a landing took away itself is none of these.
 */
const stoodThere = async (scan: Scan, rel: string): Promise<boolean> => {
  const { had, landed, wrote } = scan.layer;
  const left = wrote?.[rel];
  if (left !== undefined && !left.startsWith(FOLDER_STAMP)) {
    return true;
  }
  for (let at = rel; at; at = folderOf(at)) {
    if (landed?.[at] === "gone") {
      return false;
    }
  }
  return (
    had?.includes(rel) ||
    (await inBase(scan, rel)) !== undefined ||
    (await scan.names())(bytesOf(rel))
  );
};

/** The files the delegate changed, of its change set, that someone else took away from F since ({@link stoodThere}). */
export const goneSince = async (
  layer: Layer,
  { changed, respelled }: Pick<ChangeSet, "changed" | "respelled">
): Promise<string[]> => {
  const scan = scanOf(layer, respelled);
  const gone: string[] = [];
  for (const { change, path } of changed) {
    if (
      change === "write" &&
      !(await entryIn(layer.folder, path)) &&
      (await stoodThere(scan, path))
    ) {
      gone.push(path);
    }
  }
  return gone;
};

/**
 * Whether F's `rel` is a file or link someone else changed since the
 * delegate's start, or took away ({@link stoodThere}), or a folder it is in
 * ({@link fileStands}), or on the Mac put a folder in place of.
 */
export const changedInFolder = async (
  scan: Scan,
  rel: string
): Promise<boolean> => {
  const { layer } = scan;
  const info = await entryIn(layer.folder, rel);
  if (!info) {
    return await stoodThere(scan, rel);
  }
  if (!info.isDirectory()) {
    return (await fileStands(scan, rel, info)) === "other";
  }
  const then = await inBase(scan, rel);
  return then !== undefined && then.kind !== "dir";
};

/**
 * `argv` run in workspace `id`'s copy, in `cwd` there, for a run that cannot
 * wait for a view to start (the git door's, which only a running boundary,
 * itself in the view, reaches): through its view when it is a Linux view,
 * as it is otherwise. Throws for a view nothing holds.
 */
export const inCopySync = (
  id: string,
  cwd: string,
  argv: readonly string[]
): { argv: string[]; cwd: string } => {
  if (!overlaySync(id)) {
    return { argv: [...argv], cwd };
  }
  const member = viewMember(id);
  if (!member) {
    throw new Error(`workspace ${id}'s view of its folder is not running`);
  }
  return { argv: viewArgv(member.pid, cwd, argv), cwd: "/" };
};

/** `path` of workspace `id`'s copy as this process reads it ({@link inCopySync}'s view; {@link viewPath}). */
export const copyPathSync = (id: string, path: string): string => {
  if (!overlaySync(id)) {
    return path;
  }
  const member = viewMember(id);
  if (!member) {
    throw new Error(`workspace ${id}'s view of its folder is not running`);
  }
  return viewPath(member.pid, path);
};

/**
 * Where one file of workspace `id`'s copy is read on the host with no view
 * running: in a Linux view, the upper's copy of `path` when the delegate (or
 * the making of its layer) wrote it, else the folder's own; the path itself
 * otherwise. For a file the making always writes (a repository copy's
 * `.git/config`, workspace.ts `ownGitConfig`).
 */
export const copyFileOf = (id: string, path: string): string => {
  const layer = layerSync(id);
  if (layer?.form !== "overlay") {
    return path;
  }
  const mount = [...(layer.mounts ?? [])]
    .reverse()
    .find((each) => within(path, each.at));
  const upper = mount ? join(mount.upper, relative(mount.at, path)) : path;
  return existsSync(upper) ? upper : path;
};

/** Workspace `id`'s view running when it is a Linux view, so a run in its copy finds it ({@link inCopySync}). */
export const viewRunning = async (id: string): Promise<void> => {
  const layer = await readLayer(id).catch(() => undefined);
  if (layer?.form === "overlay") {
    await ensureView(id, layer);
  }
};

/**
 * A session's process, entered into workspace `workspace`'s view when it is
 * a Linux view: the harness itself (its file tools, its hooks, every shell
 * it starts) then reads and writes the folder through the view, at its real
 * path, as the boundary's commands do. As it is for no workspace, a place, a
 * copy, or on macOS. Its boundary was ensured first, which runs the view, so
 * a view nothing holds refuses the spawn ({@link inCopySync}).
 */
export const enterSpawn = <
  T extends { args: string[]; command: string; cwd?: string },
>(
  workspace: string | undefined,
  spawn: T
): T => {
  if (!(workspace && overlaySync(workspace))) {
    return spawn;
  }
  const { argv } = inCopySync(workspace, spawn.cwd ?? "/", [
    spawn.command,
    ...spawn.args,
  ]);
  const [command = spawn.command, ...args] = argv;
  return { ...spawn, command, args };
};
