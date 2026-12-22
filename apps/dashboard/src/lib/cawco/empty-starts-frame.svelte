<script lang="ts" module>
  /** The empty states The Empty Starts Work Rule gave an action, by where they stand. */
  type EmptySite =
    | "hooks"
    | "rules"
    | "rules-waiting"
    | "mcp"
    | "memory-no-match"
    | "delegate-types"
    | "cli-tools"
    | "session-blank"
    | "transcript-empty"
    | "routines-caw-away"
    | "sources"
    | "view-missing"
    | "view-unread";
</script>

<script lang="ts">
  /**
   * The states file's seam (EmptyStarts.stories.ts): each empty state the
   * rule covers, drawn with the real EmptyState and
   * the words its own surface reads (core's words, empty-asks.ts), so each
   * can be judged without its page's live store. A press here goes nowhere;
   * on its surface it puts the words where they go.
   */
  import { CAW_NO_MACHINE } from "@cawco/core/project-conversation";
  import { connectWords } from "@cawco/core/words/connect";
  import { delegateTypesWords } from "@cawco/core/words/delegate-types";
  import { mcpWords } from "@cawco/core/words/mcp";
  import { memoryWords } from "@cawco/core/words/memory";
  import { routinesWords } from "@cawco/core/words/routines";
  import {
    type AskHeld,
    askLabel,
    EMPTY_LINES,
    FLEET_ASKS,
    firstAskLabel,
    NO_SESSION_CAN_START,
    signedOutHeld,
  } from "#lib/cawco/empty-asks.js";
  import { stageLabel } from "#lib/cawco/project-tasks.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";

  let {
    site,
    canStart = true,
    signedOut = false,
    project = "Launch",
    view = "release-train",
    filter = "models/opus",
    harness = "claude",
  }: {
    site: EmptySite;
    /** A machine is online (Configure) or Caw can start (a project). */
    canStart?: boolean;
    /** A machine is online and the ask's agent is signed out on it (Configure). */
    signedOut?: boolean;
    /** The project's name, where the line names it. */
    project?: string;
    /** The view a link named. */
    view?: string;
    /** What the memory filter holds. */
    filter?: string;
    /** The session's harness. */
    harness?: string;
  } = $props();

  const nowhere = () => undefined;
  const held = $derived.by((): AskHeld | null => {
    if (!canStart) {
      return { cant: NO_SESSION_CAN_START };
    }
    return signedOut ? signedOutHeld("claude") : null;
  });
</script>

<div class="w-full min-w-0" data-empty-site={site}>
  {#if site === "hooks" || site === "rules"}
    <EmptyState
      cant={held?.cant}
      secondary={held?.secondary}
      line={EMPTY_LINES.starters(site, held === null)}
      primary={{ label: askLabel(FLEET_ASKS[site].what), onclick: nowhere }}
      scene={site}
      title={site === "hooks" ? "No hooks yet" : "No rules yet"}
    />
  {:else if site === "rules-waiting"}
    <EmptyState
      clear={nowhere}
      cleared="filter"
      kind="no-results"
      scene="rules-none-waiting"
      title="No rules waiting"
    />
  {:else if site === "mcp"}
    <EmptyState
      byHand={{ label: mcpWords.add }}
      cant={held?.cant}
      secondary={held?.secondary}
      line={mcpWords.emptyLine}
      primary={{ label: askLabel(FLEET_ASKS.mcp.what), onclick: nowhere }}
      scene="mcp"
      title={mcpWords.emptyTitle}
    />
  {:else if site === "memory-no-match"}
    <EmptyState
      clear={nowhere}
      kind="no-results"
      line={EMPTY_LINES.memoryNoMatch}
      scene="memory-no-match"
      title={memoryWords.noMatch(filter)}
    />
  {:else if site === "delegate-types"}
    <EmptyState
      byHand={{ label: delegateTypesWords.add }}
      cant={held?.cant}
      secondary={held?.secondary}
      line={delegateTypesWords.emptyLine}
      primary={{
        label: askLabel(FLEET_ASKS.delegateTypes.what),
        onclick: nowhere,
      }}
      scene="delegate-types"
      title={delegateTypesWords.emptyTitle}
    />
  {:else if site === "cli-tools"}
    <EmptyState
      line={EMPTY_LINES.cliTools}
      primary={{ label: "Open Updates" }}
      scene="tools"
      title="Nothing to install"
    />
  {:else if site === "session-blank"}
    <EmptyState
      pad="transcript"
      primary={{ label: firstAskLabel(harness), onclick: nowhere }}
      scene="transcript"
      title="No messages yet"
    />
  {:else if site === "transcript-empty"}
    <EmptyState
      line={EMPTY_LINES.transcript}
      primary={{ label: firstAskLabel(harness), onclick: nowhere }}
      scene="transcript"
      title="No messages yet"
    />
  {:else if site === "routines-caw-away"}
    <EmptyState
      byHand={{ label: routinesWords.createRoutine }}
      cant={CAW_NO_MACHINE}
      line={routinesWords.emptyWhat(project)}
      scene="routines"
      title={routinesWords.empty}
    />
  {:else if site === "sources"}
    <EmptyState
      actionSize="sm"
      byHand={{ haspopup: "dialog", label: connectWords.addMachine }}
      cant={canStart ? undefined : CAW_NO_MACHINE}
      line={routinesWords.noSourcesLine}
      primary={{ label: routinesWords.connectSource, onclick: nowhere }}
      scene="sources"
      title={routinesWords.noSourcesTitle}
    />
  {:else if site === "view-missing"}
    <EmptyState
      kind="failed"
      line="The project has no view called {view}."
      primary={{
        href: `/project/${encodeURIComponent(project)}?ask=${encodeURIComponent(
          `Make a view called ${stageLabel(view)} for this project.`
        )}`,
        label: "Ask Caw for this view",
      }}
      scene="view-failed"
      title="This view didn't open"
    />
  {:else}
    <EmptyState
      kind="failed"
      line="The hub didn't answer (502). Nothing was changed."
      retry={nowhere}
      scene="view-failed"
      title="This view didn't open"
    />
  {/if}
</div>
