<script lang="ts">
  /**
   * The sign-in popover's content: the link to Claude Code's own login on the
   * machine, the field the code it shows is pasted into, and what came of it.
   * A refusal from the hub stands under the field in its own words, the field
   * marked invalid; a refusal that spent the link (no link to paste from)
   * stands under the link instead, the field left as it was. The act
   * that is next is the coral one: the link before there is one, Done
   * after. Signed in, it says as whom, or `got` in its place
   * where the sign-in names nobody (a tool's own: ToolMatrix).
   *
   * A refusal that quotes the CLI's screen sets its sentence, then the
   * screen's lines in the code face, muted (`quotedScreen`). Focus follows
   * the act that is next, once the surface has placed its own: the code
   * field while a link waits for it (on the press's return from the new
   * tab, or reopened with Paste code), the link after a refusal spent it,
   * and the outcome once signed in, never the page's body.
   */
  import { accountsWords } from "@cawco/core/words/accounts";
  import {
    Button,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconArrowUpRight, IconWarningTriangle } from "#lib/icons.js";
  import { quotedScreen } from "../signin-screen";
  import type { PasteSignin } from "./signin.svelte";

  let {
    flow,
    machine,
    online,
    expected = null,
    got,
    address = false,
    primary,
  }: {
    /** Gemini Enterprise: the address Google sent the browser back to is pasted, not a code. */
    address?: boolean;
    flow: PasteSignin;
    machine: string;
    online: boolean;
    /** The email the account already is, for a sign-in as somebody else. */
    expected?: string | null;
    /** What the signed-in line says, for a sign-in that is no one's account. */
    got?: string;
    /**
     * Its surface's claim on the primary, where its machine's sign-in is the
     * surface's act: held by Open sign-in link until there is a link, then
     * by Done.
     */
    primary?: PrimaryClaim;
  } = $props();

  const words = accountsWords.signin;
  const codeId = $props.id();
  /** Where the sign-in stands: no link yet to open, or a link whose code is pasted here. */
  const step = $derived(flow.url === null ? "open" : "paste");

  let panel = $state<HTMLElement | null>(null);
  let link = $state<HTMLElement | null>(null);
  let field = $state<HTMLInputElement | null>(null);
  let outcome = $state<HTMLElement | null>(null);
  /** The control of the act that is next, where it is not the surface's first. */
  const next = $derived.by(() => {
    if (flow.phase === "signed-in") {
      return outcome;
    }
    if (flow.url !== null && flow.phase === "ready" && !flow.waits) {
      return field;
    }
    return flow.phase === "idle" && flow.problem !== null ? link : null;
  });
  $effect(() => {
    const target = next;
    if (!target) {
      return;
    }
    // Two frames: after the surface's own first focus (bits-ui's, a frame
    // after it opens). Focus elsewhere on the page is the person's; it stays.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const at = document.activeElement;
        if (!at || at === document.body || panel?.contains(at)) {
          target.focus({ preventScroll: true });
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  });
</script>

<!-- The daemon's sentence, then the CLI's screen lines, each its own line,
     muted in the code face as the Unknown popover sets them. -->
{#snippet problem(text: string)}
  {const { sentence, lines } = $derived(quotedScreen(text))}
  <div
    data-slot="error"
    class="flex flex-col gap-inside animate-fade-in"
    data-signin-problem
    id="{codeId}-problem"
    role="alert"
  >
    <p class="type-meta text-pretty wrap-anywhere text-danger">
      {sentence}
    </p>
    {#if lines}
      <pre
        class="type-code whitespace-pre-wrap wrap-anywhere text-tx-2">{lines}</pre>
    {/if}
  </div>
{/snippet}

<div data-slot="panel" class="flex flex-col gap-items" bind:this={panel}>
  {#if !online}
    <p class="type-meta text-tx-2">{words.offline(machine)}</p>
  {/if}
  <div data-slot="row" class="flex min-w-0 items-center gap-items">
    {#if flow.url}
      <Button
        href={flow.url}
        icon={IconArrowUpRight}
        label={words.openLink}
        rel="noopener noreferrer"
        size="sm"
        target="_blank"
        variant="neutral"
      />
    {:else}
      <Button
        disabled={!online}
        failed={flow.problem !== null}
        icon={IconArrowUpRight}
        label={words.openLink}
        onclick={() => flow.open()}
        pending={flow.phase === "opening"}
        bind:ref={link}
        pendingLabel={words.opening}
        size="sm"
        primary={step === "open" &&
        (flow.phase === "idle" || flow.phase === "opening")
          ? primary
          : undefined}
      />
    {/if}
    {#if !flow.waits}
      <span class="type-meta text-tx-2"
        >{address ? words.thenPasteAddress : words.thenPaste}</span
      >
    {/if}
  </div>
  {#if flow.problem && flow.url === null}
    <!-- No link to paste a code from: the refusal stands under the way on,
         a new link, and the field stays as it was. -->
    {@render problem(flow.problem)}
  {/if}
  {#if flow.waits && flow.phase === "ready"}
    <!-- The browser is on the machine: the approval comes back by itself. -->
    <div data-slot="row" class="flex min-w-0 items-center gap-items">
      <span
        class="mark-line type-meta flex min-w-0 flex-1 items-center gap-items text-tx-2"
        role="status"
      >
        <LiveDot status="needs" /><span>{words.approve}</span>
      </span>
      <Button
        href={flow.byCode ?? undefined}
        label={words.useCode}
        onclick={() => flow.useCode()}
        rel="noopener noreferrer"
        size="sm"
        target="_blank"
        variant="ghost"
      />
    </div>
  {:else if !flow.waits}
    <form
      data-slot="row"
      class="flex min-w-0 items-center gap-items"
      onsubmit={(event) => {
        event.preventDefault();
        flow.done();
      }}
    >
      <Input
        aria-describedby={flow.problem && flow.url
          ? `${codeId}-problem`
          : undefined}
        aria-invalid={flow.problem && flow.url ? "true" : undefined}
        aria-label={address ? words.addressLabel : words.codeLabel}
        autocomplete="off"
        class="flex-1"
        disabled={flow.url === null || flow.phase === "signed-in"}
        placeholder={address
          ? accountsWords.setup.pasteAddress
          : words.codePlaceholder}
        spellcheck="false"
        bind:ref={field}
        bind:value={flow.code}
      />
      <Button
        disabled={flow.url === null || flow.code.trim() === ""}
        failed={flow.problem !== null}
        label={words.done}
        pending={flow.phase === "checking"}
        pendingLabel={words.checking}
        type="submit"
        primary={step === "paste" ? primary : undefined}
      />
    </form>
  {/if}
  {#if flow.problem && flow.url !== null}
    {@render problem(flow.problem)}
  {:else if flow.phase === "signed-in"}
    <p
      data-slot="got"
      class="mark-line type-meta flex items-start gap-items self-start rounded-xs text-tx-2"
      role="status"
      tabindex="-1"
      bind:this={outcome}
    >
      <LiveDot size="md" status="done" />
      {#if got}
        <span>{got}</span>
      {:else}
        <span
          >{words.signedInAs}
          <b class="font-medium text-tx"
            >{flow.email ?? expected ?? words.theAccount}</b
          ></span
        >
      {/if}
    </p>
  {:else if flow.phase === "mismatch"}
    <p
      data-slot="warn"
      class="mark-line type-meta flex items-start gap-items text-caution animate-fade-in"
      role="alert"
    >
      <span class="mark-cell"
        ><IconWarningTriangle class="size-icon-16 flex-none" /></span
      >
      <span>{words.mismatch(machine, flow.email ?? null, expected)}</span>
    </p>
  {/if}
</div>
