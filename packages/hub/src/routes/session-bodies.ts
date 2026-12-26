import { IMAGE_MEDIA_TYPES } from "@cawco/core/attachments";
import { EFFORT_LEVELS } from "@cawco/core/harness/kinds";
import { WIRE_PERMISSION_MODES } from "@cawco/core/harness/modes";
import { pictureWords } from "@cawco/core/words/pictures";
import { t } from "elysia";
import { harnessSchema } from "./harness-schema";

/**
 * A permission mode as a route takes it: core's `PermissionMode`, the
 * offered `PERMISSION_MODES` and `dontAsk`, which a session may report and a
 * start made from it carries on (dashboard session-start.svelte.ts). `settleMode` refuses a mode the machine does not
 * report, in the machine's own list.
 */
export const permissionModeSchema = t.UnionEnum(WIRE_PERMISSION_MODES);

/** Continue in new session: every field of the summariser and target is the caller's to name. */
export const continueBody = t.Object({
  // Who writes the summary; left out, the source's provider's policy
  // (core `Compaction.summarizer`). Unread with `asksOnly`, which writes none.
  summarizer: t.Optional(
    t.Object({
      harness: harnessSchema,
      model: t.Optional(t.String({ minLength: 1 })),
    })
  ),
  // The new session opens on the messages it was asked alone (the person's,
  // a delegate's parent's brief and hand-offs), verbatim and in order:
  // nothing is summarised and nothing the agent did is carried.
  asksOnly: t.Optional(t.Literal(true)),
  target: t.Object({
    harness: harnessSchema,
    model: t.Optional(t.String({ minLength: 1 })),
    // The account it runs on (an id, nickname or email); absent, placed as
    // any start is. Its provider is the one the model is placed among
    // (launch-accounts.ts `accountProviderFor`): an OpenAI API key runs an
    // OpenCode `openai/…` model on that key, a ChatGPT plan signed in or not.
    account: t.Optional(t.String({ minLength: 1 })),
    machineId: t.Optional(t.String({ minLength: 1 })),
    cwd: t.Optional(t.String({ minLength: 1 })),
    effort: t.Optional(t.UnionEnum(EFFORT_LEVELS)),
    // The mode the new session is asked to run in. Asked none, it takes the
    // mode of the session that asked for it (`askedBy`) as it starts
    // (`continuationCauseMode`). A harness with modes gets an explicit mode,
    // and with neither nothing starts; one with none (pi) records none and
    // refuses one asked of it. The hub's `settleMode` decides.
    permissionMode: t.Optional(permissionModeSchema),
    scratch: t.Optional(t.Record(t.String(), t.Unknown())),
    bootstrap: t.Optional(t.Object({ repo: t.String(), baseDir: t.String() })),
    projectId: t.Optional(t.String()),
  }),
  note: t.Optional(t.String()),
  // The session whose `continue_session` asked, for the hub's log line;
  // absent, a person asked, and the source files its open items first.
  askedBy: t.Optional(t.String({ minLength: 1 })),
  // What rides the new session's opening message beside its words, as a
  // send carries it. The summariser is never handed them.
  // Each of a type a turn can carry (core `IMAGE_MEDIA_TYPES`).
  images: t.Optional(
    t.Array(
      t.Object({
        mediaType: t.UnionEnum(IMAGE_MEDIA_TYPES, {
          error: pictureWords.noProviderTakes(""),
        }),
        data: t.String(),
        name: t.Optional(t.String()),
      })
    )
  ),
  attachments: t.Optional(
    t.Array(
      t.Union([
        t.Object({
          kind: t.Literal("text"),
          name: t.String(),
          content: t.String(),
        }),
        t.Object({
          kind: t.Literal("file"),
          name: t.String(),
          mediaType: t.String(),
          size: t.Integer({ minimum: 0 }),
          ref: t.String({ pattern: "^/api/files/" }),
        }),
      ])
    )
  ),
});
