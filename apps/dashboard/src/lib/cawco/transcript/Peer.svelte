<script lang="ts">
  import { delegateAskSettledWord } from "@cawco/core/words/delegates";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import {
    IconAsk,
    IconChevronRight,
    IconHandoff,
    IconReport,
    IconReportFailed,
    IconRules,
  } from "#lib/icons.js";
  import { conversationHref } from "../links";
  import MessageBody from "../MessageBody.svelte";
  import { sessionNamed, sessionTitle } from "../session-names.svelte";
  import { boardStore } from "../stores/board.svelte";
  import { delegatesStore, readDelegate } from "../stores/delegates.svelte";
  /**
   * What cawco put into this session on someone else's behalf: a rule that
   * fired, a delegate's report or ask, another session's hand-off.
   * Never the reader's own words, so none of them is a turn. They share one
   * system row on the rail — a labelled line with the kind's glyph, then the
   * body — the same register as every other note the transcript carries.
   */
  import type { Message } from "../types";
  import { disclosure } from "./disclosure.svelte";
  import LineWords from "./LineWords.svelte";
  import { askProse, askShort, headline as firstLine } from "./present";

  let { message }: { message: Message } = $props();

  const meta = $derived(message.metadata ?? {});
  /** Which kind of row this is, the words it leads with, and whether it failed. */
  const row = $derived.by(() => {
    if (message.type === "user.rule") {
      return {
        kind: "rule",
        lead: "From rule",
        name: meta.ruleName ?? "",
        failed: false,
      };
    }
    if (message.type === "user.delegate_ask") {
      return {
        kind: "ask",
        lead: "Ask from",
        name: sessionTitle(meta.peerSession ?? "") ?? "a delegate",
        failed: false,
      };
    }
    if (meta.reportKind) {
      return {
        kind: "report",
        lead: "Report from",
        name: meta.peerName ?? "",
        failed: meta.reportKind === "failed",
      };
    }
    return {
      kind: "handoff",
      lead: "Hand-off from",
      name: meta.peerName ?? "",
      failed: false,
    };
  });

  /**
   * A report's or an ask's delegate or a hand-off's sender, by its full or short id,
   * linked wherever it lives (session-names.svelte.ts): on the board, or
   * named by the hub after it aged off it.
   */
  const senderId = $derived(
    row.kind !== "rule" && meta.peerSession
      ? sessionNamed(meta.peerSession)
      : null
  );

  /** Open or folded, kept per session by the message, as tool rows are. */
  const disclosed = $derived(disclosure(message));
  const open = $derived(disclosed.get());
  /** A delegate report's own short outcome, which the folded line shows whole. */
  const headline = $derived(meta.reportHeadline ?? "");
  /** What it says, as the person reads it: an ask's tool call in words, anything else as sent. */
  const body = $derived(
    row.kind === "ask" ? askProse(message.content) : message.content
  );
  /** What the folded line shows of the body: its first line (LineWords). */
  const excerpt = $derived(
    firstLine(row.kind === "ask" ? askShort(message.content) : body)
  );

  /** The delegate whose ask this is, by the full id its line carries, named yet or not. */
  const asker = $derived(row.kind === "ask" ? meta.peerSession : undefined);
  // How a delegate's ask ended is the hub's record of it, read as its row
  // comes on screen, as its delegate's card reads it.
  $effect(() => {
    if (asker) {
      readDelegate(message.instanceId, asker);
    }
  });
  const settled = $derived(
    asker
      ? delegatesStore
          .delegateOf(asker)
          .settled.find((ask) => ask.requestId === meta.askRequestId)
      : undefined
  );
</script>

<!-- Sent and not read yet: the same row at reduced presence, saying so,
     until the session reads it and it moves into place. One the session
     will never read says so in words, with why on hover.

     Every one of these arrives folded to its line: what it is, from whom,
     its state, and a report's headline whole (else the first line of what
     it says). The line is the
     disclosure (the trigger stretches over it; the sender's link stands
     above it), the body opens under it on the tool rows' own reveal, and it
     stays however the reader left it. `data-message` on the outer element
     is what the delegate tray's chip flies onto. -->
<!-- MessageRow's queued presence, for the rows cawco sends; a failed report
     says so in words and in the one colour the rail allows. -->
<div
  data-slot="rail-row"
  data-tx-rail
  class="group/peer rail-row data-waiting:opacity-70"
  data-message={message.id}
  data-err={row.failed || undefined}
  data-waiting={message.state === "pending" || undefined}
>
  <Collapsible.Root bind:open={disclosed.get, disclosed.set}>
    <!-- The rail row every other system line uses (app.css `.rail-row`),
         with the same muted small label; the body hangs at the text column.
         The label is the disclosure: its trigger's hit area stretches over
         all of it, the line and a headline hung under it. The line is its
         own flex row, so the headline is never laid out beside the label. -->
    <p data-slot="peer-label" class="relative m-0 type-label text-tx-2">
      <span data-slot="line" class="min-h-6 rail-line">
        <span
          data-rail-cell
          data-slot="glyph"
          class="text-accent group-data-err/peer:text-danger rail-cell"
        >
          {#if row.kind === "rule"}
            <IconRules class="size-icon-16" />
          {:else if row.kind === "ask"}
            <IconAsk class="size-icon-16" />
          {:else if row.kind === "report" && row.failed}
            <IconReportFailed class="size-icon-16" />
          {:else if row.kind === "report"}
            <IconReport class="size-icon-16" />
          {:else}
            <IconHandoff class="size-icon-16" />
          {/if}
        </span>
        <!-- Its clip padded over and under by the link's padding and pulled
           back as far, so the ellipsis still cuts a long name while the
           link's padded hit area is not clipped with it. The sender's link stands above the line's stretched
           trigger, so it stays a link; vertical padding on an inline box
           grows its hit area to the 24px floor without moving the line. -->
        <span
          data-slot="text"
          class="-my-inside min-w-0 overflow-clip py-inside text-ellipsis whitespace-nowrap"
        >
          {row.lead}
          {#if senderId}
            <a
              data-slot="name"
              class="text-tx relative z-1 py-inside underline decoration-line underline-offset-2 hover:text-accent can-hover:motion-safe:transition-[color] can-hover:motion-safe:duration-(--duration-fast) can-hover:motion-safe:ease-out"
              href={conversationHref(senderId, boardStore.instanceIndex)}
              >{row.name}</a
            >
          {:else}
            <span data-slot="name" class="text-tx">{row.name}</span>
          {/if}
        </span>
        {#if message.state === "failed"}
          <span class="flex-none text-danger">not sent</span>
        {:else if row.kind === "report" && row.failed}
          <span class="flex-none text-danger">failed</span>
        {:else if message.state === "pending"}
          <span class="flex-none">queued</span>
        {:else if settled}
          <span class="flex-none">{delegateAskSettledWord(settled)}</span>
        {/if}
        <!-- Folded, the first line of what it says, quieter than the label and
           cut to the one line, its clip padded as the name's is, so a chip
           in it keeps its rim. -->
        {#if !(open || headline) && excerpt}
          <span
            class="-my-inside py-inside grow shrink basis-0 min-w-0 overflow-clip text-ellipsis whitespace-nowrap font-normal text-tx-2"
            ><LineWords source={excerpt} /></span
          >
        {/if}
        <!-- Its chevron trails the line, as a tool row's does, and turns down
           while the body is open. -->
        <Collapsible.Trigger
          aria-label="{row.lead} {row.name}"
          class="group/toggle ms-auto flex-none"
          data-box
          look="chevron"
        >
          <span
            data-slot="chev"
            aria-hidden="true"
            class="grid place-items-center group-state-open/toggle:rotate-90 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
            ><IconChevronRight class="size-icon-16 block" /></span
          >
        </Collapsible.Trigger>
      </span>
      <!-- Folded, a report's headline, written to be read whole: under the
           line at the text column, across the row's width. Beside a long
           label it was left the line's remainder and wrapped a word to a
           line (41px at 390, nothing in Caw's 225px column). -->
      {#if !open && headline}
        <span
          data-slot="headline"
          class="block min-w-0 pb-inside whitespace-normal wrap-anywhere font-normal text-tx-2 rail-hang"
          ><LineWords source={headline} /></span
        >
      {/if}
    </p>
    {#if message.state === "failed" && meta.sendFailed}
      <!-- Why it did not go, in MessageRow's own reason line. -->
      <p
        data-slot="reason"
        class="mt-inside mb-0 type-meta text-danger rail-hang"
      >
        {meta.sendFailed}
      </p>
    {/if}
    <Collapsible.Content>
      <div data-slot="body" class="mt-items rail-hang">
        <MessageBody source={body} />
      </div>
    </Collapsible.Content>
  </Collapsible.Root>
</div>
