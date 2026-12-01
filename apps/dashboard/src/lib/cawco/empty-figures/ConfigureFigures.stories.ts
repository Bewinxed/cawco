/**
 * Configure's panel empties, each with its figure and its page's own words
 * (Component Story Format 3, live components): the kit's EmptyState in a
 * pane of its own (EmptyFigureFrame).
 */
import { accountsWords } from "@cawco/core/words/accounts";
import { commonWords } from "@cawco/core/words/common";
import { configureWords } from "@cawco/core/words/configure";
import { connectWords } from "@cawco/core/words/connect";
import { delegateTypesWords } from "@cawco/core/words/delegate-types";
import { mcpWords } from "@cawco/core/words/mcp";
import { memoryWords } from "@cawco/core/words/memory";
import { rulesWords } from "@cawco/core/words/rules";
import { EMPTY_LINES } from "#lib/cawco/empty-asks.js";
import EmptyFigureFrame from "./EmptyFigureFrame.svelte";

export default {
  title: "Kit/Empty state figures/Configure",
  component: EmptyFigureFrame,
  args: {
    scene: "machines",
    title: commonWords.noMachines,
    line: connectWords.noMachinesLine,
    act: connectWords.addMachine,
  },
};

/** No machine has joined. */
export const Machines = {};

/** No hook yet, its starters under it. */
export const Hooks = {
  args: {
    scene: "hooks",
    title: "Nothing runs yet",
    line: EMPTY_LINES.starters("hooks", true),
    act: "Ask for a hook",
  },
};

/** No rule yet, its starters under it. */
export const Rules = {
  args: {
    scene: "rules",
    title: rulesWords.nothingWatching,
    line: EMPTY_LINES.starters("rules", true),
    act: "Ask for a rule",
  },
};

/** Rules filtered to those waiting, none waiting. */
export const RulesNoneWaiting = {
  args: {
    scene: "rules-none-waiting",
    title: rulesWords.noneWaiting,
    line: EMPTY_LINES.rulesNoneWaiting,
    act: undefined,
    way: "clear",
    cleared: "filter",
  },
};

/** No MCP server yet. */
export const Mcp = {
  args: {
    scene: "mcp",
    title: mcpWords.emptyTitle,
    line: mcpWords.emptyLine,
    act: "Ask for a server",
    second: mcpWords.add,
  },
};

/** No delegate type yet. */
export const DelegateTypes = {
  args: {
    scene: "delegate-types",
    title: delegateTypesWords.emptyTitle,
    line: delegateTypesWords.emptyLine,
    act: "Ask for a delegate type",
    second: delegateTypesWords.add,
  },
};

/** No subagent yet. */
export const Subagents = {
  args: {
    scene: "subagents",
    title: "No subagents yet",
    line: "Write one, or adopt one a machine already has from the list below.",
    act: "Write a subagent",
  },
};

/** No account yet. */
export const Accounts = {
  args: {
    scene: "accounts",
    title: accountsWords.none,
    line: accountsWords.noneLine,
    act: accountsWords.add,
  },
};

/** A memory filter nothing matches. */
export const MemoryNoMatch = {
  args: {
    scene: "memory-no-match",
    title: memoryWords.noMatch("models/opus"),
    line: EMPTY_LINES.memoryNoMatch,
    act: undefined,
    way: "clear",
  },
};

/** An editor's address naming a row that is gone. */
export const Missing = {
  args: {
    scene: "config-missing",
    title: configureWords.gone("hook"),
    line: configureWords.goneLine,
    act: configureWords.backTo("Hooks"),
  },
};

/** No phone yet. */
export const Phones = {
  args: {
    scene: "phones",
    title: "No phones yet",
    line: "Open the CawCo app on your phone, approve its code in Devices, and allow notifications to register it.",
    act: "Open Devices",
  },
};

/** No tool to install. */
export const Tools = {
  args: {
    scene: "tools",
    title: "Nothing to install",
    line: EMPTY_LINES.cliTools,
    act: "Open Updates",
  },
};
