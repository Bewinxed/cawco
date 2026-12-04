/**
 * Who a session's transcript says is speaking: its harness by name (DESIGN.md,
 * Voice: "name the harness or 'the agent'"),
 * as the app's TranscriptView names it, wherever the transcript stands (the
 * session's pane, a task attempt's).
 */
import {
  HARNESSES,
  harnessName,
  harnessNamed,
} from "@cawco/core/harness/kinds";

/** A stored listing's older name for opencode. */
const ALIASES: Record<string, string> = { code: "opencode" };

export const speakerName = (harness: string | null | undefined): string => {
  const kind = harnessNamed(ALIASES[harness ?? ""] ?? harness);
  return kind ? harnessName(kind) : (harness ?? "Agent");
};

/**
 * The agent a speaker's name stands for, as its mark (ui/agent-mark) is
 * named: the harness whose name it is ("Claude Code" is `claude`), else the
 * name in lower case ("Caw" is `caw`; any other draws the neutral mark).
 */
export const speakerAgent = (name: string): string =>
  HARNESSES.find((kind) => harnessName(kind) === name) ?? name.toLowerCase();
