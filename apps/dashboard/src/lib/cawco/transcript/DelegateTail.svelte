<script lang="ts" module>
  export type { TailNote } from "./DelegateTailView.svelte";
</script>

<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * The last six things a delegate did, one line each, read off its own live
   * transcript: the tray panel's answer to "what is it doing right now?".
   * A row that arrives lifts the stack by one row and rises into the bottom
   * slot while the top row dissolves under the mask; rows that come faster
   * than one lift queue and play back to back, so the tail never skips.
   */
  import { tick, untrack } from "svelte";
  import {
    describeTool,
    type ToolDescriptor,
  } from "#lib/components/features/tool-cards/descriptors.js";
  import transcriptDelegateTailBones from "#lib/components/ui/skeleton/bones/transcript-delegate-tail.bones.json";
  import transcriptDelegateTailEmptyBones from "#lib/components/ui/skeleton/bones/transcript-delegate-tail.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconError, IconHandoff, IconReport, IconRules } from "#lib/icons.js";
  import { CURVE, dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { plainMarkdown, plainStreaming } from "../plain-markdown";
  import { sessionAnswer, sessionFacts } from "../session-names.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { sessionsStore } from "../stores/sessions.svelte";
  import type { Message } from "../types";
  import DelegateTailView, {
    type TailRow as Row,
    type TailNote,
  } from "./DelegateTailView.svelte";

  let {
    instanceId,
    note = null,
    waits,
  }: {
    instanceId: string;
    note?: TailNote | null;
    /** The command an ask waits on, its row marked (DelegateTailView `waits`). */
    waits?: string;
  } = $props();

  /** A failed call's glyph ink, the transcript's (ToolGroup `.glyph.err`). */
  const FAILED_INK = "text-danger";

  /** Rows on screen, the height of the tail; one row's height, in px. */
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const SLOTS = 6;

  /**
   * The last line of words as the person reads them: written through the
   * transcript's own renderer and read back flat (plain-markdown.ts, as the
   * peek reads a reply), so a reference reads as its label, a link as its
   * text, code without its backticks. A one-line tail holds words, never a
   * chip: a chip's box, its peek and its press have no room in a row that
   * ends in an ellipsis.
   */
  const lastLine = (text: string): string =>
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .at(-1) ?? "";

  const keyOf = (m: Message, i: number) =>
    m.id ?? m.sdkUuid ?? `${m.type}:${m.timestamp ?? i}`;

  /** Whether a tool row's argument is code: its object, or else its detail, as the descriptor marks it. */
  const argIsCode = (d: ToolDescriptor): boolean =>
    d.object ? !!d.objectIsMono : !!(d.detail && d.detailIsMono);

  function rowOf(m: Message, i: number): Row | null {
    const meta = m.metadata ?? {};
    const key = keyOf(m, i);
    switch (m.type) {
      case "tool.use":
      case "tool.handoff": {
        const status = meta.toolStatus ?? "pending";
        const d = describeTool(
          meta.toolName,
          meta.toolInput,
          typeof meta.toolResult === "string" ? meta.toolResult : undefined,
          status
        );
        return {
          key,
          kind: "tool",
          icon: d.icon,
          color: d.color,
          verb: d.label,
          arg: d.object ?? d.detail ?? "",
          code: argIsCode(d),
          live: status === "pending",
        };
      }
      case "thinking":
        return m.content.trim() ? { key, kind: "reason" } : null;
      case "assistant": {
        const text = lastLine(plainMarkdown(m.content));
        return text ? { key, kind: "say", text } : null;
      }
      case "user.rule":
        return {
          key,
          kind: "peer",
          icon: IconRules,
          lead: "From rule",
          name: meta.ruleName ?? "",
        };
      case "result.error":
      case "ui.error":
      case "ui.session_error":
        // A failed turn, drawn as the transcript draws a failed tool row (its
        // glyph in the failure ink) under the failure line's own title
        // (SystemLine), with the error's own words: the harness's errors
        // where it gave them, else the line's.
        return {
          key,
          kind: "tool",
          icon: IconError,
          color: FAILED_INK,
          verb: meta.errorTitle ?? transcriptWords.turnFailed,
          arg:
            (meta.resultErrors ?? [])
              .map((error) => error.trim())
              .filter(Boolean)
              .join(" ") || m.content.trim(),
          code: false,
          live: false,
        };
      case "user.peer":
        return meta.reportKind
          ? {
              key,
              kind: "peer",
              icon: IconReport,
              lead: "Report from",
              name: meta.peerName ?? "",
            }
          : {
              key,
              kind: "peer",
              icon: IconHandoff,
              lead: "Hand-off from",
              name: meta.peerName ?? "",
            };
      case "result.success":
      case "send.ref":
      case "tool.progress":
      case "tool.result":
      case "user.delegate_ask":
      case "user":
        break;
    }
    return null;
  }

  const branch = $derived(sessionsStore.session(instanceId));
  /**
   * A session the board does not hold (it moved more than a day ago) whose
   * transcript has nothing here yet (unread, on its way, or its read
   * refused): what the hub's names say of it stands in its tail's place
   * (session-names.svelte.ts) until its transcript's rows arrive.
   */
  const answer = $derived(
    instanceId &&
      !branch?.messages.length &&
      !boardStore.instanceIndex.byId.has(instanceId)
      ? sessionAnswer(instanceId)
      : undefined
  );
  /** The read is still under way (or not begun) and nothing has arrived to show. */
  const loading = $derived(
    !answer && (!branch || branch.loading || branch.hydrating)
  );

  /** The newest rows, oldest first: a few more than the tail shows, for the one leaving. */
  const rows = $derived.by((): Row[] => {
    const messages = branch?.messages ?? [];
    const out: Row[] = [];
    for (
      let i = messages.length - 1;
      i >= 0 && out.length < SLOTS + 2;
      i -= 1
    ) {
      const row = rowOf(messages[i], i);
      // Back-to-back reasoning blocks are one "Reasoning" line.
      if (row && !(row.kind === "reason" && out[0]?.kind === "reason")) {
        out.unshift(row);
      }
    }
    // What is being written right now, keyed to where it will settle.
    const at = messages.length;
    if (branch?.thinkingStream && out.at(-1)?.kind !== "reason") {
      out.push({ key: `live:reason:${at}`, kind: "reason" });
    }
    const streaming = branch?.streaming
      ? lastLine(plainStreaming(branch.streaming))
      : "";
    if (streaming) {
      out.push({ key: `live:say:${at}`, kind: "stream", text: streaming });
    }
    if (note) {
      out.push(note);
    }
    return out;
  });

  /* ---- the tail's motion ---------------------------------------------- */

  /**
   * The keys on screen, oldest first: SLOTS of them, one more while it
   * leaves. A tail already in the store is there from the first frame.
   */
  let shown = $state<string[]>(
    untrack(() =>
      rows
        .map((row) => row.key)
        // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
        .slice(-SLOTS)
    )
  );
  /**
   * The tail's height in rows: as many as it holds, up to six, so a delegate
   * that has done one thing is one row, not one row under five empty ones.
   * While its transcript is on its way the tail is as high as its skeleton,
   * which stands in the shape this delegate's tail last landed in.
   */
  const slots = $derived.by(() => {
    if (shown.length > 0) {
      return Math.min(SLOTS, shown.length);
    }
    return answer ? 1 : 0;
  });
  /** Nothing to show yet, and the read that brings it is under way. */
  const waiting = $derived(loading && shown.length === 0);

  /** The last data each key had, for a row drawn on its way out. */
  const last = new Map<string, Row>(
    untrack(() => rows.map((row) => [row.key, row]))
  );
  const byKey = $derived(new Map(rows.map((row) => [row.key, row])));
  const dataOf = (key: string) => byKey.get(key) ?? last.get(key);

  let column = $state<HTMLElement>();
  let queue: string[] = [];
  let playing = false;

  const isLive = (key: string) => key.startsWith("live:");
  const settlesAs = (key: string) =>
    key.startsWith("live:say") ? "say" : "reason";

  function take(target: Row[]): void {
    for (const row of target) {
      last.set(row.key, row);
    }
    const keys = target.map((row) => row.key);
    const present = new Set(keys);
    queue = queue.filter((key) => present.has(key));
    const anchor = [...shown, ...queue].findLast((key) => present.has(key));
    if (anchor === undefined) {
      // Nothing on screen is in the transcript any more (or yet): it is simply there.
      // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
      shown = keys.slice(-SLOTS);
      queue = [];
      return;
    }
    const known = new Set([...shown, ...queue]);
    const arrivals = keys
      .slice(keys.indexOf(anchor) + 1)
      .filter((key) => !known.has(key));
    // A line being written that has just settled keeps its place: same row, new key.
    const end = shown.at(-1);
    if (
      end &&
      isLive(end) &&
      !present.has(end) &&
      arrivals.length &&
      dataOf(arrivals[0])?.kind === settlesAs(end)
    ) {
      shown = [...shown.slice(0, -1), arrivals[0]];
      arrivals.shift();
    }
    if (arrivals.length) {
      queue.push(...arrivals);
      pump();
    }
  }

  $effect(() => {
    const target = rows;
    untrack(() => take(target));
  });

  /** Plays the queue one row at a time: the first lift over --duration-base, the rest back to back at --duration-fast. */
  function pump(): void {
    if (playing) {
      return;
    }
    playing = true;
    detach(lift(dur("--duration-base")), "lift");
  }

  /** One row into the bottom slot, then the next one queued, if any. */
  async function lift(ms: number): Promise<void> {
    const key = queue.shift();
    if (key === undefined) {
      playing = false;
      return;
    }
    if (!motionOk.current) {
      // Reduced motion: the rows shift at once and the new one fades in place.
      // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
      shown = [...shown, key].slice(-SLOTS);
      await tick();
      await column?.lastElementChild?.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        {
          duration: dur("--duration-fast"),
          easing: CURVE.out,
        }
      ).finished;
      return lift(dur("--duration-fast"));
    }
    shown = [...shown, key];
    await tick();
    if (!column) {
      playing = false;
      return;
    }
    const timing = { duration: ms, easing: CURVE.out };
    const leaving = shown.length > SLOTS ? column.firstElementChild : null;
    column.lastElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    leaving?.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    await column.animate(
      [
        { transform: "translateY(calc(var(--spacing) * 6))" },
        { transform: "none" },
      ],
      timing
    ).finished;
    // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
    shown = shown.slice(-SLOTS);
    return lift(dur("--duration-fast"));
  }
</script>

<!-- As high as its rows, six at most, the top 24px dissolving once it is
     full: a row leaving at the top fades out through the mask as the stack
     lifts. The stack stands on the tail's foot and spills over its top, in
     the flow, so the widest row is the tail's width (the panel sizes to it).
     While its transcript is on its way, its skeleton sets its height. -->
<div
  class={[
    "flex min-h-0 shrink flex-col justify-end overflow-hidden text-tx data-full:mask-(--tail-fade)",
    !waiting && "h-(--tail-h)",
  ]}
  style:--row="calc(var(--spacing) * 6)"
  style:--slots={slots}
  style:--tail-h="calc(var(--row) * var(--slots))"
  style:--tail-fade={"linear-gradient(to bottom, transparent, var(--color-tx) var(--row))"}
  data-full={shown.length >= SLOTS || undefined}
>
  <SkeletonOf
    label={waitWords.transcript}
    bones={transcriptDelegateTailBones}
    empty={transcriptDelegateTailEmptyBones}
    place={`transcript:delegate-tail:${instanceId}`}
    loading={waiting}
    typical={{ count: 3 }}
  >
    <DelegateTailView
      facts={answer ? sessionFacts(answer) : undefined}
      rows={shown.map((key) => ({ key, row: dataOf(key) }))}
      {waits}
      bind:column
    />
  </SkeletonOf>
</div>
