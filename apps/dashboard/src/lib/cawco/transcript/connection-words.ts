/**
 * The conversation a connection comes and goes over
 * (TranscriptConnection.stories.ts), as its hub holds it: the person asked
 * for one usage row per turn, and the agent has read, written, run and
 * reported since. Long enough to fill a desk's window several times, so a
 * reader at its end and one scrolled up both have somewhere to be.
 */
import { MINUTE_MS } from "@cawco/core/time";
import type { TranscriptBlock } from "@cawco/core/transcript-types";

export const CWD = "/srv/cockpit";
const TRACKER = `${CWD}/packages/hub/src/usage-tracker.ts`;

/** The command the agent is running as the connection moves: its row is the turn's live one. */
export const RUNNING = {
  toolId: "toolu_usage_backfill",
  name: "Bash",
  glance: "bun scripts/fold-usage.ts --database /tmp/hub-copy.db",
};

/** The rows of a conversation in session `instanceId`, each some minutes before now. */
export function rowsOf(instanceId: string): {
  /** What the person said, or the agent. */
  said: (
    id: string,
    type: "user" | "assistant",
    content: string,
    minutes?: number
  ) => TranscriptBlock;
  /** A call, answered with `result`, or still running with none. */
  called: (
    id: string,
    tool: string,
    input: Record<string, unknown>,
    minutes: number,
    result?: string
  ) => TranscriptBlock;
} {
  const at = (minutes: number) =>
    new Date(Date.now() - minutes * MINUTE_MS).toISOString();
  return {
    said: (id, type, content, minutes = 0) => ({
      id: `${instanceId}-${id}`,
      instanceId,
      type,
      content,
      timestamp: at(minutes),
      ...(type === "user" ? { state: "read" as const } : {}),
    }),
    called: (id, tool, input, minutes, result) => ({
      id: `${instanceId}-${id}`,
      instanceId,
      type: "tool.use",
      content: "",
      timestamp: at(minutes),
      toolCallId: id,
      metadata: {
        toolName: tool,
        toolInput: input,
        toolStatus: result === undefined ? "pending" : "success",
        ...(result === undefined ? {} : { toolResult: result }),
      },
    }),
  };
}

const FOLD = [
  "```ts",
  "/** A turn's usage, summed as its tokens stream and written once as it ends. */",
  "export function foldTurn(rows: UsageRow[]): UsageRow {",
  "  const [first] = rows;",
  "  return {",
  "    ...first,",
  "    input: sum(rows, (row) => row.input),",
  "    output: sum(rows, (row) => row.output),",
  "    cached: sum(rows, (row) => row.cached),",
  "    partial: rows.some((row) => row.endedAt === null),",
  "  };",
  "}",
  "```",
].join("\n");

/** The conversation up to the command under way, oldest first. */
export function usageConversation(instanceId: string): TranscriptBlock[] {
  const { said, called } = rowsOf(instanceId);
  return [
    said(
      "ask",
      "user",
      "The usage tracker writes a row per token, and the table passed a million rows this week. Can it write one row per turn instead, without losing the totals the limits page reads?",
      34
    ),
    said(
      "plan",
      "assistant",
      [
        "Yes. Three things read that table today, and each has to give the same number after:",
        "",
        "1. The limits page sums a session's rows by window.",
        "2. The forecast reads the last five hours, row by row, for its pace.",
        "3. The export writes one line per row, so its file gets shorter.",
        "",
        "I'll read the writer first, then the three readers.",
      ].join("\n"),
      33
    ),
    called(
      "read-tracker",
      "Read",
      { file_path: TRACKER },
      33,
      "export function noteUsage(db: Database, row: UsageRow): void {\n  db.insert(usage).values(row).run();\n}"
    ),
    called(
      "grep-readers",
      "Grep",
      { pattern: "from\\(usage\\)", path: `${CWD}/packages/hub/src` },
      32,
      "packages/hub/src/limits.ts:88\npackages/hub/src/forecast.ts:141\npackages/hub/src/usage-export.ts:37"
    ),
    said(
      "found",
      "assistant",
      [
        "The writer inserts on every streamed token. Nothing reads a single token's row: the limits page and the export both group by turn already, and the forecast only needs a time for each amount. So a turn can sum its tokens as they stream and write one row when it ends:",
        "",
        FOLD,
        "",
        "A turn cut off by a restart never ends, so its row is marked `partial` and still counts toward the totals.",
      ].join("\n"),
      29
    ),
    said(
      "go",
      "user",
      "Good. Fold the rows it already wrote too, and try it on a copy of the database before the real one.",
      24
    ),
    called(
      "edit-tracker",
      "Edit",
      {
        file_path: TRACKER,
        old_string: "  db.insert(usage).values(row).run();",
        new_string:
          "  const turn = open.get(row.turnId) ?? [];\n  open.set(row.turnId, [...turn, row]);",
      },
      22,
      "The file has been updated."
    ),
    called(
      "copy-database",
      "Bash",
      {
        command: "sqlite3 ~/.cawco/hub.db '.backup /tmp/hub-copy.db'",
        description: "Copy the hub's database",
      },
      20,
      ""
    ),
    said(
      "copied",
      "assistant",
      "The copy is 2.4 GB and holds 1,284,903 usage rows across 412 sessions. The fold reads them a session at a time, so it never holds more than one session's rows in memory. It writes each turn's row and removes its token rows in one transaction: a fold stopped halfway leaves every session either folded whole or untouched.",
      18
    ),
    said(
      "limits",
      "user",
      "What happens to the limits page while it runs?",
      12
    ),
    said(
      "limits-answer",
      "assistant",
      "It keeps reading. SQLite in WAL mode lets a reader see the table as it stood before the transaction, so a window's total is the same before, during and after its session folds. I'll check that on the copy by reading every session's totals twice, once on each side of the fold.",
      11
    ),
    said("run-it", "user", "Run it on the copy, then.", 3),
    called(
      RUNNING.toolId,
      RUNNING.name,
      {
        command: RUNNING.glance,
        description: "Fold the copy's usage rows by turn",
      },
      2
    ),
  ];
}

export const FOLD_RESULT =
  "412 sessions folded in 38 s\n1,284,903 token rows → 41,276 turn rows\ntotals differ: 0";

export const FOLDED =
  "The copy folded in 38 seconds: 1,284,903 token rows became 41,276 turn rows, and every session's totals match to the token. Two sessions had turns cut off by a restart; each folded into one row marked `partial`.\n\nThe real database is the same size, so the fold should take about as long. It holds the write lock for one session at a time, about 90 ms each, and nothing else waits longer than that.";

export const SCHEDULED =
  "Scheduled for 02:00, after the nightly backup. I'll post the counts here when it finishes.";

/** What the person writes while the connection is gone. */
export const TYPED = "Run it on the real one tonight, after the backup.";
