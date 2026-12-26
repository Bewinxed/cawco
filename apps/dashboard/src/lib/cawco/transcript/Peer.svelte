<script lang="ts">
  import { referenceHref } from "@cawco/core/references";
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
  import MessageBody from "../MessageBody.svelte";
  import NamedThing from "../NamedThing.svelte";
  import { sessionTitle } from "../session-names.svelte";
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
  import {
    askProse,
    askShort,
    headline as firstLine,
    reachAskedIn,
  } from "./present";
  import ReasonLine from "./ReasonLine.svelte";
  import { queuedUntilBack } from "./waiting-send.svelte";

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
   * A report's or an ask's delegate or a hand-off's sender, by its full or
   * short id: its chip wherever it lives (references.ts `session`), its name
   * as written while nothing names it. Null for a rule, and for a sender
   * whose id was never kept.
   */
  const sender = $derived(
    row.kind !== "rule" && meta.peerSession
      ? referenceHref("session", meta.peerSession)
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

  /** What it waits for while its session's machine is away, a failed report too. */
  const until = $derived(queuedUntilBack(message));
  /** Whether the line says how what it names stands: not sent, failed, queued, or how an ask ended. */
  const stated = $derived(
    message.state === "failed" ||
      message.state === "pending" ||
      row.failed ||
      settled !== undefined
  );
  const excerptShown = $derived(!(open || headline) && excerpt !== "");
</script>

<!-- Sent and not read yet: the same row at reduced presence, saying so,
     until the session reads it and it moves into place. One the session
     will never read says so in words, with why on hover.

     Every one of these arrives folded to its line: what it is, from whom,
     its state, and a report's headline whole (else the first line of what
     it says). The line is the
     disclosure (the trigger stretches over it; the sender's chip stands
     above it), the body opens under it on the tool rows' own reveal, and it
     stays however the reader left it. `data-message` on the outer element
     is what the delegate tray's chip flies onto. -->
<!-- MessageRow's queued presence, for the rows cawco sends; a failed report
     says so in words and in the one colour the rail allows. -->
<div
  data-slot="rail-row"
  data-tx-rail
  class="group/peer @container/peer rail-row data-waiting:opacity-70"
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
      <!-- One baseline for its words, the glyph and the chevron centred
           on them. In a narrow row (a phone, a split, Caw's column) its
           state and what it says take a line of their own under the name:
           beside it they left the name a letter, and nothing of the words. -->
      <span
        data-slot="line"
        class="min-h-6 rail-line items-baseline gap-y-0 @max-phone/peer:flex-wrap"
      >
        <span
          data-rail-cell
          data-slot="glyph"
          class="text-accent group-data-err/peer:text-danger rail-cell self-center"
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
        <!-- The sender's chip stands above the line's stretched trigger, so
           it keeps its own press. -->
        <span
          data-slot="text"
          class="flex min-w-0 items-baseline gap-inside @max-phone/peer:flex-1"
          data-box
        >
          <span class="flex-none">{row.lead}</span>
          {#if sender}
            <span data-slot="name" class="relative z-1 min-w-0"
              ><NamedThing href={sender} label={row.name} /></span
            >
          {:else}
            <span data-slot="name" class="min-w-0 truncate text-tx"
              >{row.name}</span
            >
          {/if}
        </span>
        {#if stated || excerptShown}
          <span
            data-slot="said"
            class="contents @max-phone/peer:order-last @max-phone/peer:flex @max-phone/peer:basis-full @max-phone/peer:flex-wrap @max-phone/peer:items-baseline @max-phone/peer:gap-x-items @max-phone/peer:ps-x-hang @max-phone/peer:min-w-0"
          >
            {#if message.state === "failed"}
              <span class="flex-none text-danger">not sent</span>
            {:else if row.kind === "report" && row.failed}
              <span class="flex-none text-danger">failed</span>
            {:else if message.state === "pending" && !until}
              <span class="flex-none">queued</span>
            {:else if settled}
              <span class="flex-none"
                >{delegateAskSettledWord(
                  settled,
                  reachAskedIn(message.content) !== null
                )}</span
              >
            {/if}
            {#if until}
              <!-- In a narrow row its own line, under what the row says. -->
              <span
                data-slot="until"
                class="flex-none font-normal @max-phone/peer:order-last @max-phone/peer:basis-full @max-phone/peer:shrink"
                >{until}</span
              >
            {/if}
            <!-- Folded, the first line of what it says, quieter than the label and
           cut to the one line, its clip padded as the name's is, so a chip
           in it keeps its rim. -->
            {#if excerptShown}
              <span
                class="-my-inside py-inside grow shrink basis-0 min-w-0 overflow-clip text-ellipsis whitespace-nowrap font-normal text-tx-2"
                ><LineWords source={excerpt} /></span
              >
            {/if}
          </span>
        {/if}
        <!-- Its chevron trails the line, as a tool row's does, and turns down
           while the body is open. -->
        <Collapsible.Trigger
          aria-label="{row.lead} {row.name}"
          class="group/toggle ms-auto flex-none self-center"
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
      <ReasonLine class="mt-inside rail-hang" said={meta.sendFailed} />
    {/if}
    <Collapsible.Content>
      <div data-slot="body" class="mt-items rail-hang">
        <MessageBody source={body} />
      </div>
    </Collapsible.Content>
  </Collapsible.Root>
</div>
