/**
 * The hub's workspaces: what they hold, retiring and discarding them.
 */

import { artifactLink } from "@cawco/core/references";
import { workWords } from "@cawco/core/words/work";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import { addressOf } from "../client-address";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";
import { partUnreadProblem } from "../machine-answers";
import { isUnread, mediaAnswer } from "../media-parts";
import { createTreeFiles } from "../tree-files";
import { servedAsIs, viewedFile, viewedHeaders } from "../viewed-file";
import { type WorkItemCallsDeps, workItemCalls } from "../work-item-calls";
import { workItemOut, workspaceOut } from "../work-out";
import { isHostFolder } from "../workspaces";
import { sessionCallerRefusal } from "./session-caller";

export const workspaceRoutes = (
  ctx: Pick<
    HubContext,
    | "hubAuth"
    | "identities"
    | "lifetime"
    | "machineFault"
    | "machineFiles"
    | "workspaceArchived"
    | "workspaceRetire"
    | keyof WorkItemCallsDeps
  >
) => {
  const { hubAuth, identities, workItems, workspaceArchived, workspaceRetire } =
    ctx;
  const treeFiles = createTreeFiles(ctx);
  // The same call `discard_workspace` makes (work-item-calls.ts), after this
  // door's checks of who calls and what the body holds.
  const { discard } = workItemCalls(ctx);
  return (
    new Elysia()
      // Archiving a workspace: its machine kills the boundary with every
      // process in it and deletes the clone. Refused while an item runs there.
      // Spent workspaces kept for unlanded work, as the last sweep read them
      // (workspace-retire.ts); `delegate_list` shows a session its own tree's.
      // Every held workspace: its item ended with work that is nowhere else,
      // and the session that started its work, told as it was held,
      // continues it or discards it (workspaces.ts `heldNotice`).
      .get("/api/workspaces/held", hidden, () => ({
        held: workItems.heldWorkspaces(),
      }))
      // A settling sweep now, rather than at its next tick: what it retired,
      // held, left for what holds it, and could not settle.
      .post("/api/workspaces/retire", hidden, () => workspaceRetire.sweep())
      // What a held workspace's clone holds that is nowhere else, as its
      // machine read it once its boundary was closed: what a discard saves
      // to a carry before deleting.
      // Where a workspace's chip opens (dashboard reference-things.svelte.ts),
      // for every tree a workspace id names (places.ts `opensOf`): the work
      // item that worked there newest, a session, an artifact or a machine.
      .get("/api/workspaces/:id/opens", ({ params }) => {
        const opens = ctx.places.opensOf(params.id);
        if (!opens) {
          return problem(404, {
            code: "no-workspace",
            detail: `the hub holds no workspace ${params.id}`,
          });
        }
        if ("item" in opens) {
          const { item } = opens;
          return {
            kind: "item" as const,
            item: workItemOut(
              item,
              ctx.db.workItemOutputs(item.id),
              ctx.db.workItemWaits(item.id)
            ),
          };
        }
        if ("session" in opens) {
          return { kind: "session" as const, instanceId: opens.session.id };
        }
        return "artifact" in opens
          ? { kind: "artifact" as const, artifactId: opens.artifact.id }
          : { kind: "machine" as const, machineId: opens.machine };
      })
      // One file of a tree, as the file viewer (`view`), an element or a
      // download reads it (viewed-file.ts): what a file's chip opens.
      .get(
        "/api/workspaces/:id/file",
        {
          query: t.Object({
            path: t.String({ minLength: 1 }),
            view: t.Optional(t.Boolean()),
          }),
        },
        async ({ params, query, request, server, set }) => {
          // A retired workspace is built again first, past the idle timer:
          // more than a read, so a cookie alone never asks for it
          // (cookie-reads.ts).
          const caller = hubAuth.callerOf(request, addressOf(server, request));
          const retired = ctx.db
            .workspacesNamed(params.id)
            .some((one) => one.id === params.id && one.state === "archived");
          if (retired && caller.kind === "reader") {
            return problem(409, {
              code: "workspace-retired",
              detail: `workspace ${params.id} has retired; open the file in CawCo to bring it back`,
            });
          }
          server?.timeout(request, 0);
          const view = query.view ?? false;
          if (servedAsIs(query.path, view)) {
            // As it is, off its machine a part at a time (media-parts.ts),
            // as the browser reads it: a clip starts and seeks at any size.
            const parts = await treeFiles.fileParts(params.id, query.path);
            if (parts instanceof ElysiaStatus) {
              return parts;
            }
            const headers: Record<string, string> = {};
            viewedHeaders(query.path, headers);
            const answer = await mediaAnswer(
              parts.read,
              request.headers.get("range"),
              headers
            );
            return isUnread(answer)
              ? partUnreadProblem(
                  parts.machineId,
                  answer,
                  ctx.machineFault,
                  "workspace-file-refused"
                )
              : answer;
          }
          const bytes = await treeFiles.file(params.id, query.path);
          return Buffer.isBuffer(bytes)
            ? await viewedFile(
                ctx.lifetime,
                query.path,
                new Blob([new Uint8Array(bytes)]),
                set.headers,
                view
              )
            : bytes;
        }
      )
      // Workspace `:id`'s code moved along its base branch (agent
      // worktree-guard.ts `gitShim`): the project's newest story files put
      // there, its own changes merged in (ui-mocks.ts `offer`), before this
      // answers. `words`: what its session is to hear of them, or null.
      .post(
        "/api/workspaces/:id/story-files",
        hidden,
        async ({ params, request, server }) => {
          const caller = hubAuth.callerOf(request, addressOf(server, request));
          const workspace = ctx.db
            .workspacesNamed(params.id)
            .find((one) => one.id === params.id);
          if (
            !workspace ||
            (caller.kind === "machine" &&
              caller.machineId !== workspace.machineId)
          ) {
            return problem(404, {
              code: "no-workspace",
              detail: `the hub holds no workspace ${params.id} on this machine`,
            });
          }
          server?.timeout(request, 0);
          return { words: (await workItems.giveMocks(workspace.id)) ?? null };
        }
      )
      .get("/api/workspaces/:id/held", ({ params }) =>
        workItems.held(params.id)
      )
      // Refused (409, in words naming what and how big) when its clone holds
      // work that is nowhere else: nothing is deleted, and the workspace is
      // held. `discard: true` clears it: its machine
      // writes its unlanded commits, changes, stashes and excluded files to a
      // carry first, whose folder the answer names as `carry`, and it is made
      // again with them when its session goes on. One that could not be is
      // refused (409) once, saying why, and the same ask again clears it.
      // `missing` says what it was known to hold and there is not all of, and
      // `outputs` where what it had left in its outputs was kept first.
      // What git ignores goes to the carry too, but for what a tool makes
      // again. Refused (409) whatever `discard` says while a project's folder is inside its
      // clone or scratch dir. A preview of it does not refuse: the archive
      // ends its served server.
      // While what it serves waits on the person it is refused, unless he
      // confirmed it knowing that (`anyway`, the dashboard's confirm, which
      // reads `/waiting` first): his own word alone, never a session's.
      .post(
        "/api/workspaces/:id/archive",
        {
          body: t.Optional(
            t.Object({
              discard: t.Optional(t.Boolean()),
              anyway: t.Optional(t.Boolean()),
            })
          ),
        },
        async ({ params, body, request, server }) => {
          const caller = hubAuth.callerOf(request, addressOf(server, request));
          // Its sessions' stops are waited on while their machines hold
          // them (server.ts `stopHeard`): the HTTP idle timer must not cut
          // that wait short.
          server?.timeout(request, 0);
          const archived = await workItems.archive(params.id, {
            by:
              (caller.kind === "session" ? caller.instanceId : null) ??
              caller.kind,
            discard: body?.discard === true,
            anyway: body?.anyway === true && caller.kind === "owner",
          });
          if (archived instanceof ElysiaStatus) {
            return archived;
          }
          const { workspace, carry, missing, outputs } = archived;
          workspaceArchived(workspace);
          return {
            ...workspaceOut(workspace),
            carry,
            missing: missing ?? null,
            outputs: outputs ? workWords.outputsSaved(outputs) : null,
          };
        }
      )
      // What a workspace serves that waits on the person, each by its id,
      // name and link: what an archive of it waits on, which the person's
      // confirm names (dashboard LiveSessionMenu); and whether it is a
      // host-scope one, which has no copy to go.
      .get("/api/workspaces/:id/waiting", ({ params }) => {
        const waiting = workItems.waiting(params.id);
        return waiting instanceof ElysiaStatus
          ? waiting
          : {
              host: ctx.db.workspacesNamed(params.id).some(isHostFolder),
              waiting: waiting.map((one) => ({
                ...one,
                link: artifactLink(one.id, one.title),
              })),
            };
      })
      // `discard_workspace`: a workspace a session's delegates worked in,
      // archived with its unlanded work saved to a carry, by that session
      // (or its project's conversation) alone. While what it serves waits
      // on the person it is refused; `ask` asks the person to decide
      // instead (asks.ts, an approve ask), and his approval discards it
      // anyway (`discardAsked`).
      .post(
        "/api/workspaces/:id/discard",
        {
          ...hidden,
          body: t.Object({
            from: t.String({ minLength: 1 }),
            ask: t.Optional(t.Boolean()),
            reason: t.Optional(t.String()),
          }),
        },
        async ({ params, body, request }) => {
          const stranger = sessionCallerRefusal(
            identities,
            request,
            body.from,
            "Session credential does not belong to the discard's requester"
          );
          if (stranger !== undefined) {
            return stranger;
          }
          const text = await discard(body.from, params.id, {
            ask: body.ask,
            reason: body.reason,
          });
          return text instanceof ElysiaStatus ? text : { text };
        }
      )
  );
};
