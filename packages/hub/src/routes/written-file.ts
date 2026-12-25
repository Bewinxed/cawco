/**
 * The file a path written in a session's words names (a plain link in a
 * reply, dashboard reference-things.svelte.ts `writtenIn`): in the session's
 * own folder, a path from it or an absolute one inside it, else in its
 * project's folder. Only a file that is there answers, by where the viewer
 * reads it, so a link to anything else is never drawn as one. A workspace
 * that has retired is not brought back to look.
 */
import { isAbsolute, posix, relative } from "node:path";
import type { InstanceRow } from "@cawco/core/protocol";
import { shellQuote } from "@cawco/core/shell-quote";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import type { HubContext } from "../hub-context";
import { awayProblem, silentProblem } from "../machine-answers";
import { folderFileRaw, projectRoot } from "../project-folder";

// @limit measured: one `test -f` on the session's machine; a machine that has not answered in ten seconds is read as not answering
const LOOK_MS = 10_000;

/** `path` from `root`, when it is inside it. */
const inside = (root: string, path: string): string | undefined => {
  const named = posix.resolve(root, path);
  return named.startsWith(`${root}/`) ? posix.relative(root, named) : undefined;
};

export const writtenFileRoutes = (
  ctx: Pick<
    HubContext,
    "db" | "machineFault" | "online" | "places" | "runOnMachine" | "workItems"
  >
) => {
  const { db, machineFault, online, places, runOnMachine, workItems } = ctx;

  /** The file `path` names in `row`'s project's folder. */
  const inFolder = async ({ projectId }: InstanceRow, path: string) => {
    if (!projectId) {
      return;
    }
    const root = projectRoot(projectId);
    if (root instanceof ElysiaStatus) {
      return;
    }
    const rel = isAbsolute(path) ? relative(root, path) : path;
    const file = await folderFileRaw(projectId, rel);
    return file instanceof ElysiaStatus
      ? undefined
      : { kind: "folder" as const, projectId, path: file.path };
  };

  /** Where `row` works, by the tree the viewer reads it as; none once its workspace has retired. */
  const treeOf = (row: InstanceRow) => {
    const own = workItems.workspaceOf(row);
    if (!own) {
      return { id: places.sessionPlace(row).id, root: row.cwd };
    }
    const workspace = db
      .workspacesNamed(own.id)
      .find((one) => one.id === own.id);
    return workspace?.state === "active"
      ? { id: workspace.id, root: workspace.path }
      : undefined;
  };

  /** The file `path` names where `row` works, or the refusal of a machine that can't be asked. */
  const inTree = async (row: InstanceRow, path: string) => {
    const tree = row.machineId && row.cwd ? treeOf(row) : undefined;
    // A path is written from the session's own folder, which may be inside its tree.
    const rel = tree && inside(tree.root, posix.resolve(row.cwd, path));
    if (!(tree && rel)) {
      return;
    }
    if (!online(row.machineId)) {
      return awayProblem(row.machineId, machineFault(row.machineId, "offline"));
    }
    const looked = await runOnMachine(
      row.machineId,
      tree.root,
      `[ -f ${shellQuote(`./${rel}`)} ]`,
      LOOK_MS
    ).catch(() => silentProblem(machineFault(row.machineId, "silent")));
    if (looked instanceof ElysiaStatus) {
      return looked;
    }
    return looked.exitCode === 0
      ? { kind: "tree" as const, tree: tree.id, path: rel }
      : undefined;
  };

  return new Elysia().get(
    "/api/instances/:id/written-file",
    { query: t.Object({ path: t.String({ minLength: 1 }) }) },
    async ({ params, query }) => {
      const [row] = db.getInstancesByIds([db.instanceIdOf(params.id)]);
      if (!row) {
        return problem(404, {
          code: "no-session",
          detail: "No session with that id on this hub.",
        });
      }
      const worked = await inTree(row, query.path);
      if (worked && !(worked instanceof ElysiaStatus)) {
        return worked;
      }
      return (
        (await inFolder(row, query.path)) ??
        worked ??
        problem(404, {
          code: "no-written-file",
          detail: `${query.path} is no file of this session's or its project's.`,
        })
      );
    }
  );
};
