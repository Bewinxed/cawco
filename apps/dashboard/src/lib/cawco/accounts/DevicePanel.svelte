<script lang="ts">
  /**
   * A device-code sign-in on one machine (device.svelte.ts). Before: Start
   * sign-in, which mints the one code (the button runs pending meanwhile).
   * Waiting: the code in a well, Copy code, Open sign-in link, and how long
   * is left to enter it. Expired: the well dims and Start again mints a new
   * one. Signed in: a check draws itself beside who it signed in as.
   *
   * A row whose sign-in is not made yet has no flow and stands idle: its
   * Start makes it (`start`).
   *
   * The well arrives as a transcript row does: its place opens, then its
   * content fades up 8px into it.
   */
  import { accountsWords } from "@cawco/core/words/accounts";
  import {
    Button,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { CopyButton } from "#lib/components/ui/copy-button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconArrowUpRight, IconWarningTriangle } from "#lib/icons.js";
  import type { DeviceFlow } from "./device.svelte";

  let {
    flow,
    machine,
    online,
    start,
    primary,
  }: {
    /** The machine's sign-in, once one is made. */
    flow: DeviceFlow | undefined;
    machine: string;
    online: boolean;
    /** Start sign-in (and Start again): mints a code, making the flow first where none is. */
    start: () => void;
    /**
     * Its surface's claim on the primary, where its machine's sign-in is the
     * surface's act: a list of machines whose rows each carry it hands it to
     * one row.
     */
    primary?: PrimaryClaim;
  } = $props();

  const words = accountsWords.device;

  /** The code as it is read out: in fours. */
  const phase = $derived(flow?.phase ?? "idle");
  const groups = $derived(
    (flow?.code ?? "").replace(/[^\da-z]/giu, "").match(/.{1,4}/gu) ?? []
  );
  const left = $derived(flow ? Math.max(0, flow.expiresAt - flow.now) : 0);
  const clock = $derived(
    words.countdown(
      Math.floor(left / 60_000),
      Math.floor((left % 60_000) / 1000)
    )
  );
  const shown = $derived(
    (phase === "waiting" || phase === "expired") && !flow?.waits
  );
</script>

<div class="flex min-w-0 flex-col gap-items">
  {#if flow?.phase === "signed-in"}
    <p
      class="mark-line type-meta flex items-center mark-inside text-tx"
      role="status"
    >
      <LiveDot size="md" status="done" />
      <span
        >{accountsWords.signin.signedInAs}
        <b class="font-medium text-tx"
          >{flow.email ?? accountsWords.signin.theAccount}</b
        ></span
      >
    </p>
  {:else}
    {#if shown}
      <Unfold goesOut={false}
        ><div
          data-slot="well"
          data-dim={phase === "expired" || undefined}
          class={wellVariants({
            class:
              "flex items-center px-inset transition-[opacity] duration-(--duration-base) ease-out data-dim:opacity-50",
          })}
        >
          <span class="sr-only">{words.said(flow?.code ?? "")}</span>
          <span
            data-slot="code"
            aria-hidden="true"
            class="type-code liga-none flex select-all gap-items tracking-caps text-tx"
          >
            {#each groups as group, at (at)}
              <span>{group}</span>
            {/each}
          </span>
        </div></Unfold
      >
    {/if}
    <div data-slot="row" class="flex flex-wrap items-center gap-items">
      {#if flow?.phase === "waiting"}
        {#if !flow.waits}
          <CopyButton size="sm" text={flow.code ?? ""} variant="neutral"
            >{words.copy}</CopyButton
          >
        {/if}
        <Button
          href={flow.url ?? undefined}
          icon={IconArrowUpRight}
          label={accountsWords.signin.openLink}
          rel="noopener noreferrer"
          size="sm"
          target="_blank"
          {primary}
        />
        {#if flow.waits}
          <!-- The browser is on the machine: the approval comes back by itself. -->
          <Button
            label={accountsWords.signin.useCode}
            onclick={() => flow.useCode()}
            size="sm"
            variant="ghost"
          />
        {/if}
      {:else if online}
        <Button
          label={phase === "idle" || phase === "starting"
            ? words.start
            : words.again}
          onclick={start}
          pending={phase === "starting"}
          pendingLabel={words.starting}
          size="sm"
          {primary}
        />
      {/if}
    </div>
    {#if flow?.waits && phase === "waiting"}
      <p
        class="mark-line type-meta flex items-center gap-items text-tx-2"
        role="status"
      >
        <LiveDot status="needs" /><span>{accountsWords.signin.approve}</span>
      </p>
    {:else if phase === "waiting"}
      <p class="type-meta text-tx-2">
        {words.enterWithin}
        <span data-slot="num" class="num">{clock}</span>
      </p>
    {:else if phase === "expired"}
      <p class="type-meta text-tx-2">{words.expired}</p>
    {:else if flow?.phase === "mismatch"}
      <p
        class="mark-line type-meta flex items-start gap-inside text-caution"
        role="alert"
      >
        <span class="mark-cell"
          ><IconWarningTriangle
            aria-hidden="true"
            class="size-icon-16 flex-none"
          /></span
        >
        <span>{words.mismatch(machine, flow.email)}</span>
      </p>
    {/if}
    {#if flow?.problem}
      <p class="type-meta text-danger" role="alert">{flow.problem}</p>
    {/if}
  {/if}
</div>
