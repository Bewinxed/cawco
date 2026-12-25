/**
 * The finder's row (Component Story Format 3, the live component) on a
 * phone, where its title wraps to a second line rather than clipping: a
 * session, a delegate's long title with the moment that matched under it,
 * and a commit for the row's resting height. The facts stand under the
 * title's last line however many it takes.
 */
import { IconTerminal as Commit } from "#lib/icons.js";
import FindRow from "./FindRow.svelte";
import type { Row } from "./find-rows";

/** 6 November 2026, 14:20 UTC: the stories' clock. */
const NOW = Date.UTC(2026, 10, 6, 14, 20);

const row = (
  key: string,
  title: string,
  extra: Partial<Row> & Pick<Row, "glyph" | "meta" | "state">
): Row => ({
  at: NOW - 7 * 60_000,
  breathes: false,
  key,
  reason: null,
  secrets: [],
  spoken: title,
  title,
  titleParts: [{ matched: false, text: title }],
  ...extra,
});

export default {
  title: "Find/Row",
  component: FindRow,
  args: {
    id: "find-row",
    now: NOW,
    phone: true,
    peekable: true,
    onpick: () => undefined,
    row: row("conversation:9f997798", "bun run check", {
      glyph: { agent: "claude", state: "working" },
      project: "cockpit",
      meta: ["build-box"],
      state: { tone: "live", word: "Working" },
    }),
  },
  parameters: { viewport: 390 },
};

/** A session at work, named by the command it was started with. */
export const LongCommand = {};

/** A delegate's long title, and the moment that matched it on a third line. */
export const LongTitleWithMoment = {
  args: {
    row: row(
      "conversation:b6292062",
      "Fix the Jump row's long title drawing over its meta line, and a seek landing on the row rather than the words",
      {
        glyph: { agent: "codex", state: "idle" },
        project: "cockpit",
        meta: ["build-box", "delegate"],
        reason: {
          source: "agent",
          parts: [
            { matched: false, text: "the run ended with " },
            { matched: true, text: "flaky" },
            { matched: false, text: " on the third leg, so the probe reran" },
          ],
        },
        state: { tone: "quiet", word: "Idle" },
      }
    ),
  },
};

/** A commit that landed: its state a mark after its title. */
export const ShortTitle = {
  args: {
    row: row("commit:4be1c0a", "Seek to the matched words", {
      glyph: Commit,
      project: "cockpit",
      meta: ["from Fix the Jump row"],
      state: { mark: { status: "done" }, tone: "quiet", word: "On main" },
    }),
  },
};
