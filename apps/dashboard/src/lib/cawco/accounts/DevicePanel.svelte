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
   * content fades up --spacing-space-2 into it.
   */
  import { accountsWords } from "@cawco/core/words/accounts";
  import type { TransitionConfig } from "svelte/transition";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { CopyButton } from "#lib/components/ui/copy-button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconArrowUpRight, IconWarningTriangle } from "#lib/icons.js";
  import {
    dur,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import type { DeviceFlow } from "./device.svelte";

  /**
   * Its machine's sign-in is a row's act in a list of machines (the setup's,
   * an account's machines), each row carrying the same act: it yields, so
   * the first row standing draws the surface's primary and the others the
   * neutral, and a way on the surface holds itself steps them all down
   * (ui/button primary-seat).
   */
  const primary = claimPrimary({ yields: true });

  let {
    flow,
    machine,
    online,
    start,
  }: {
    /** The machine's sign-in, once one is made. */
    flow: DeviceFlow | undefined;
    machine: string;
    online: boolean;
    /** Start sign-in (and Start again): mints a code, making the flow first where none is. */
    start: () => void;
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
  const shown = $derived(phase === "waiting" || phase === "expired");

  /** Its place opens (--duration-base), then what it holds fades up --spacing-space-2 (--duration-fast). */
  function openPlace(node: HTMLElement): TransitionConfig {
    if (!motionOk.current) {
      return {
        duration: dur("--duration-fast"),
        easing: easeOut,
        css: (t) => `opacity: ${t}`,
      };
    }
    const height = node.offsetHeight;
    const open = dur("--duration-base");
    const rise = dur("--duration-fast");
    const total = open + rise;
    const split = open / total;
    return {
      duration: total,
      css: (t) => {
        if (t < split) {
          const p = easeOut(t / split);
          return `height: ${p * height}px; overflow: hidden; opacity: 0`;
        }
        const p = easeOut((t - split) / (1 - split));
        return `opacity: ${p}; transform: translateY(calc(var(--spacing-space-2) * ${1 - p}))`;
      },
    };
  }
</script>

<div class="flex min-w-0 flex-col gap-space-2">
  {#if flow?.phase === "signed-in"}
    <p
      class="mark-line type-meta flex items-center gap-space-2 text-tx"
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
      <div
        data-slot="well"
        data-dim={phase === "expired" || undefined}
        class={wellVariants({
          class:
            "flex items-center px-space-4 transition-[opacity] duration-(--duration-base) ease-out data-dim:opacity-50",
        })}
        in:openPlace
      >
        <span class="sr-only">{words.said(flow?.code ?? "")}</span>
        <span
          data-slot="code"
          aria-hidden="true"
          class="type-code liga-none flex select-all gap-space-3 tracking-caps text-tx"
        >
          {#each groups as group, at (at)}
            <span>{group}</span>
          {/each}
        </span>
      </div>
    {/if}
    <div data-slot="row" class="flex flex-wrap items-center gap-space-2">
      {#if flow?.phase === "waiting"}
        <CopyButton size="sm" text={flow.code ?? ""} variant="neutral"
          >{words.copy}</CopyButton
        >
        <Button
          href={flow.url ?? undefined}
          icon={IconArrowUpRight}
          label={accountsWords.signin.openLink}
          rel="noopener noreferrer"
          size="sm"
          target="_blank"
          seat={primary}
        />
      {:else if online}
        <Button
          label={phase === "idle" || phase === "starting"
            ? words.start
            : words.again}
          onclick={start}
          pending={phase === "starting"}
          pendingLabel={words.starting}
          size="sm"
          seat={primary}
        />
      {/if}
    </div>
    {#if phase === "waiting"}
      <p class="type-meta text-tx-2">
        {words.enterWithin}
        <span data-slot="num" class="num">{clock}</span>
      </p>
    {:else if phase === "expired"}
      <p class="type-meta text-tx-2">{words.expired}</p>
    {:else if flow?.phase === "mismatch"}
      <p
        class="mark-line type-meta flex items-start gap-space-1 text-caution"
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
