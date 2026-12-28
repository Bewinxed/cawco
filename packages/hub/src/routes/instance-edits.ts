import { harnessesWith, traitsOf } from "@cawco/core/harness/traits";
import type { PaneHolds, SessionAttachments } from "@cawco/core/protocol";
import { relaunchOf } from "@cawco/core/relaunch";
import { CONTROL_FOLDER_CHANGED } from "@cawco/core/session/controls";
import type { TranscriptPage } from "@cawco/core/transcript-types";
import { isHubParent } from "@cawco/core/triggers";
import { harnessWords } from "@cawco/core/words/harness";
import { Effect } from "effect";
import { Elysia, problem, t } from "elysia";
import type { HubContext } from "../hub-context";
import { instanceTimes } from "../instance-out";
import { withKeepAliveFacts } from "../keep-alive";
import { awayProblem, silentProblem } from "../machine-answers";
import { type MachineReadsContext, reconnectingFor } from "../machine-reads";
import { attachmentsOfPages } from "../session-attachments";
import type { HistoryFault } from "../transcripts";

/** Why keep-alive is refused a session: its harness's prompt cache is one nothing times. */
const keepAliveRefused = harnessWords.keepAliveIsFor(
  harnessesWith((traits) => traits.promptCacheMaxMs !== null)
);

/**
 * The machine and harness a refused or waiting read names (history.ts
 * `refusedRead`), as its problem's extension members: a reader with no row
 * for the conversation watches that machine's cell for that harness to know
 * when to read again (SessionPane).
 */
const faultWhere = (fault: HistoryFault) => ({
  ...(fault.machineId ? { machineId: fault.machineId } : {}),
  ...(fault.harness ? { harness: fault.harness } : {}),
});

export const instanceEditRoutes = (
  ctx: Pick<
    HubContext,
    | "applyPermissionMode"
    | "artifacts"
    | "continuationNow"
    | "db"
    | "everyPage"
    | "keepAliveScheduler"
    | "lifetime"
    | "sessionName"
    | "transcripts"
    | keyof MachineReadsContext
  >
) => {
  const {
    applyPermissionMode,
    artifacts,
    continuationNow,
    db,
    everyPage,
    keepAliveScheduler,
    lifetime,
    machineCalls,
    sessionName,
    transcripts,
  } = ctx;
  /** Whether each session's working folder held a change as its machine last said, and where the session stood then (`at`). */
  const changedSaid = new Map<string, { at: string; changed: boolean }>();
  /**
   * Whether session `id`'s working folder holds files its base does not,
   * read on its machine; null where it did not answer. The machine's last
   * word is answered at once while the session's folder and last ended turn
   * are the ones it was said of, as the dashboard asks again only past them
   * (side-data.svelte.ts `followSide`), and is read again behind the
   * answer: git in a large checkout took 215 to 356 ms of every
   * conversation page's load (2026-12-22).
   */
  const folderChanged = async (
    id: string,
    signal: AbortSignal
  ): Promise<boolean | null> => {
    const [row] = db.getInstancesByIds([id]);
    if (!(row?.machineId && row.cwd)) {
      changedSaid.delete(id);
      return false;
    }
    const { cwd, machineId } = row;
    const at = `${machineId}|${cwd}|${String(row.turnEndedAt ?? "")}`;
    const read = async (stop: AbortSignal): Promise<boolean | null> => {
      const answer = await machineCalls.readStoppable(
        machineId,
        CONTROL_FOLDER_CHANGED,
        [cwd],
        {
          caller: "what a session's pane holds",
          signal: stop,
          whileAway: "answer",
        }
      );
      const changed =
        answer.kind === "answered" && answer.value.ok
          ? answer.value.result
          : null;
      if (changed !== null) {
        changedSaid.set(id, { at, changed });
      }
      return changed;
    };
    const said = changedSaid.get(id);
    if (said?.at !== at) {
      return await read(signal);
    }
    lifetime.fork(
      "a session's folder read again",
      Effect.promise((stop) => read(stop))
    );
    return said.changed;
  };
  /** Whether session `id` made an artifact or its conversation carried an attachment; null where its transcript can't be read. */
  const filesMade = async (
    id: string,
    madeArtifact: boolean
  ): Promise<boolean | null> => {
    if (madeArtifact) {
      return true;
    }
    const read = await everyPage(id);
    return "pages" in read ? attachmentsOfPages(read.pages).length > 0 : null;
  };
  /**
   * Why session `id` takes no message any more, as its newest page carries it
   * for a first paint and a reader whose board no longer lists its row: where
   * a continued one's work went, or that its conversation is gone. Nothing
   * for one that goes on.
   */
  const cannotGoOn = (
    id: string
  ): Pick<TranscriptPage, "continuedTo" | "conversationGone"> => {
    const now = continuationNow(id);
    const [row] = db.getInstancesByIds([now]);
    if (row && now !== id) {
      return { continuedTo: { instanceId: row.id, title: sessionName(row) } };
    }
    // One nobody wrote in starts afresh, whatever it is marked.
    return row?.lastErrorKind === "conversation-gone" &&
      relaunchOf(row).kind === "refused"
      ? { conversationGone: true }
      : {};
  };
  /** What a read of session `id` is answered with while its machine is away: what the hub itself keeps of it, for the newest page of a reader that draws that (`kept`), else that the machine is away. */
  const offlinePage = (
    id: string,
    { machineId = "", message }: Pick<HistoryFault, "machineId" | "message">,
    { kept, limit }: { kept: boolean; limit: number | undefined }
  ) => {
    const page = kept ? transcripts.keptPage(id, limit) : undefined;
    return page
      ? {
          ...page,
          away: { machineId, reconnectingMs: reconnectingFor(ctx, machineId) },
        }
      : awayProblem(machineId, message);
  };
  return (
    new Elysia()
      // The session the hub holds under this id, as the board lists it,
      // whether or not the board still lists it (it drops a session that has
      // not moved in a day); 404 when the hub holds none. What the Home
      // Screen app's launch asks before it opens the conversation left in
      // front (dashboard routes/+page.server.ts).
      .get("/api/instances/:id", ({ params }) => {
        const [row] = db.getInstancesByIds([params.id]);
        return row
          ? { ...row, ...instanceTimes(row) }
          : problem(404, {
              code: "no-session",
              detail: "No session with that id on this hub.",
            });
      })
      // A session's stored transcript over HTTP, which is the only way a page can
      // have one before its socket is up. The dashboard used to read history with
      // a `getSessionMessages` control over its own WebSocket, so a reload showed
      // an empty transcript until the socket reconnected and backfilled; this runs
      // the same control from here, against the machine's agent socket, and
      // streams the answer back newest-entry-first as NDJSON.
      //
      // Addressed by id alone. The hub's own row answers for a session it holds —
      // including the SDK session key, which is what the machine stores the
      // transcript under. An id with no row is a stored session key, located
      // by `locateSession`.
      //
      // A page of a session's transcript as blocks the hub built, newest
      // first: the newest page carries the sends waiting, the live tail, the
      // session's facts and the stream position it is consistent with, so a
      // reader subscribes with `afterSeq: seq` and applies what follows. An
      // older page is everything before `before`, a block id a newer page
      // named as its cursor. A page with `through` reaches back through that
      // place (a record by any id it goes by, or a time) and a page before
      // it, in one read, and says whether the conversation holds it
      // (`reach`): a reader's place, which a reload draws at once, or a
      // record opened at. Addressed by id alone: the hub's row names a
      // session it holds, and any other id is a stored key, located; one
      // only a machine that is away keeps (its last catalog) is that
      // machine away, 503, never a 404.
      .get(
        "/api/instances/:id/transcript",
        {
          query: t.Object({
            limit: t.Optional(t.String()),
            before: t.Optional(t.String()),
            through: t.Optional(t.String()),
            /** A reader that draws `TranscriptPage.away`: its machine away, it is answered with what the hub keeps for the session. */
            kept: t.Optional(t.Literal("1")),
          }),
        },
        async ({ params, query }) => {
          // A hub's own parent id (a task's fresh session's, a routine's, a
          // verifier's) names no session and no stored key: refused at once,
          // never located on every machine until the read gives up (504).
          if (isHubParent(params.id)) {
            return problem(404, {
              code: "no-transcript",
              detail: `${params.id} names a ${params.id.split(":")[0]}, not a session: it has no transcript.`,
            });
          }
          const limit =
            Number(query.limit) > 0
              ? Math.floor(Number(query.limit))
              : undefined;
          // A former id is its session's (the hub's fold of older continuations).
          const id = db.instanceIdOf(params.id);
          const page = await transcripts.page(
            id,
            limit,
            query.before,
            query.through
          );
          if ("gone" in page) {
            return problem(409, {
              code: "transcript-no-longer-holds",
              detail: `the transcript no longer holds block ${page.gone}`,
            });
          }
          if (!("fault" in page)) {
            return query.before ? page : { ...page, ...cannotGoOn(id) };
          }
          switch (page.fault) {
            case "offline":
              return offlinePage(id, page, {
                kept: query.kept === "1" && !query.before,
                limit,
              });
            case "missing":
              return problem(404, {
                code: "no-transcript",
                detail: page.message,
              });
            case "timeout":
              return silentProblem(page.message);
            // Its machine refuses the CLI the conversation is read
            // through: the read depends on a CLI the machine does not run
            // yet (424 Failed Dependency, RFC 4918 §11.4), never the hub
            // failing (500), and no machine away (503 with its header).
            case "refused":
              return problem(424, {
                code: "harness-refused",
                detail: page.message,
                ...faultWhere(page),
              });
            // An install of that CLI runs there now: the CLI is held by
            // the install for its seconds (423 Locked, RFC 4918 §11.3), its
            // own code, so a reader shows the install under way and reads
            // again once it lands rather than offering one.
            case "updating":
              return problem(423, {
                code: "harness-updating",
                detail: page.message,
                ...faultWhere(page),
              });
            case "failed":
              break;
          }
          return problem(502, {
            code: "transcript-unread",
            detail: page.message,
          });
        }
      )
      // Files' Attachments: every text, file and picture the session's
      // conversation carried, read off its whole transcript here, newest
      // first, so the list never depends on the pages a reader has loaded.
      // A transcript that can't be read answers as its page would.
      .get("/api/instances/:id/attachments", async ({ params }) => {
        const read = await everyPage(params.id);
        if ("gone" in read) {
          return problem(409, {
            code: "transcript-no-longer-holds",
            detail: `the transcript no longer holds block ${read.gone}`,
          });
        }
        if ("fault" in read) {
          switch (read.fault) {
            case "offline":
              return awayProblem(read.machineId ?? "", read.message);
            case "missing":
              return problem(404, {
                code: "no-transcript",
                detail: read.message,
              });
            case "timeout":
              return silentProblem(read.message);
            case "refused":
              return problem(424, {
                code: "harness-refused",
                detail: read.message,
                ...faultWhere(read),
              });
            case "updating":
              return problem(423, {
                code: "harness-updating",
                detail: read.message,
                ...faultWhere(read),
              });
            case "failed":
              return problem(502, {
                code: "transcript-unread",
                detail: read.message,
              });
          }
        }
        const [first] = read.pages;
        return {
          harness: first.where.harness,
          attachments: attachmentsOfPages(read.pages),
        } satisfies SessionAttachments;
      })
      // What the session's own pane has to show, for a page's first paint to
      // draw it open from (core `PaneHolds`). The dashboard's server's
      // alone, so out of the app's API document.
      .get(
        "/api/instances/:id/pane",
        { detail: { hide: true } },
        async ({ params, request }) => {
          const id = db.instanceIdOf(params.id);
          const made = artifacts.conversation(id).library.length > 0;
          const [changes, files] = await Promise.all([
            folderChanged(id, request.signal),
            filesMade(id, made),
          ]);
          return { artifacts: made, changes, files } satisfies PaneHolds;
        }
      )
      .patch(
        "/api/instances/:id",
        {
          body: t.Object({
            keepAlive: t.Optional(t.Boolean()),
            kind: t.Optional(
              t.Union([t.Literal("mainline"), t.Literal("scratch")])
            ),
            // Not narrowed to the modes the SDK names today: the hub stores what
            // the session reported it is answering with, whatever that grows into.
            permissionMode: t.Optional(t.String()),
            model: t.Optional(t.String()),
            /** The owner's name for it, which the session's `set_title` never replaces. */
            title: t.Optional(t.String()),
          }),
        },
        // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: validates one multi-field patch, applies its live mode, and only then changes metadata
        async ({ params, body }) => {
          const { kind, permissionMode, model } = body;
          const title = body.title?.trim();
          if (body.title !== undefined && !title) {
            return problem(400, {
              code: "title-blank",
              detail: "title is blank",
            });
          }
          if (
            kind === undefined &&
            permissionMode === undefined &&
            model === undefined &&
            title === undefined &&
            body.keepAlive === undefined
          ) {
            return problem(400, {
              code: "name-field-change",
              detail: "name a field to change",
            });
          }
          const [current] = db.getInstancesByIds([params.id]);
          if (!current) {
            return problem(404, {
              code: "no-session",
              detail: `no session ${params.id}`,
            });
          }
          if (
            body.keepAlive !== undefined &&
            traitsOf(current.harness).promptCacheMaxMs === null
          ) {
            return problem(409, {
              code: "keep-alive-refused",
              detail: keepAliveRefused,
            });
          }
          if (body.keepAlive !== undefined) {
            db.updateKeepAlive(params.id, {
              keepAliveEnabled: body.keepAlive,
              keepAliveStopped: null,
              ...(body.keepAlive ? { keepAliveSent: 0 } : {}),
            });
          }
          if (permissionMode !== undefined) {
            const refused = await applyPermissionMode(current, permissionMode);
            if (refused) {
              return refused;
            }
          }
          const named = title
            ? db.nameInstance(params.id, title, "owner")?.row
            : undefined;
          if (title && !named) {
            return problem(404, {
              code: "no-session",
              detail: `no session ${params.id}`,
            });
          }
          // A rename alone is not the session moving: its age stays.
          const row =
            kind === undefined && model === undefined
              ? (named ?? db.getInstancesByIds([params.id])[0])
              : db.patchInstance(params.id, { kind, model });
          if (!row) {
            return problem(404, {
              code: "no-session",
              detail: `no session ${params.id}`,
            });
          }
          // The stored toggle re-arms through the scheduler's one path.
          lifetime.fork("keepalive wake", keepAliveScheduler.wake);
          const answered = withKeepAliveFacts(row);
          return { ...answered, ...instanceTimes(answered) };
        }
      )
  );
};
