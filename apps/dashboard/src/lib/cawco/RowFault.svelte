<script lang="ts">
  import { configureWords } from "@cawco/core/words/configure";
  import { shellWords } from "@cawco/core/words/shell";
  import type { Component, Snippet } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * What became of an action on one row, when it did not go: the reason,
   * in the words of whatever refused it, unfolding under the row that asked
   * (DESIGN.md, The Stay In Context Rule: same place, same state, told why,
   * able to go on). `again` offers the way on beside it ("Try again" unless
   * `againLabel` says otherwise, with the refresh glyph unless `againIcon`
   * names its own act's); while it runs the button is pending, and a
   * throw from it becomes the reason shown, so nothing it does reaches the
   * page's unhandled-rejection reporter.
   *
   * A fault that carries its own reading and remedy (a fleet fault) is drawn
   * as `children` in the same place instead of a reason line.
   *
   * `goTo`: the way on as a place, where `again` is an act: a link at the
   * same place in its actions (a server's sign-in, in Configure).
   *
   * `details`: what refused it, word for word, where the reason line is the
   * plain sentence for it (a machine's own error, its paths and ids): Show
   * details beside the reason unfolds it under the line, in the figure
   * face, and Hide details folds it away.
   *
   * `command`: the way out as a command to run, drawn apart from the reason
   * in its own well with Copy (`copyLabel` names it), whole and wrapped,
   * so it is read and copied as it is, never followed by a sentence's stop.
   * The well stands straight under the reason, and the actions under it.
   *
   * It unfolds and folds on its own `{#if}` (ui/collapsible `Unfold`): mounted
   * already holding a fault (a list row arriving), it stands still and the
   * list's own motion carries it.
   *
   * `indent` and `end`: where its words start and stop, to line up with the
   * row above (`--fault-indent`, `--fault-end`); a host that sets those for
   * every row inside it passes neither.
   *
   * `live`: false for a reason the person was already told where they were
   * (a popover's own alert, put away onto its row): the line stands, said
   * once.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import CopyButton from "#lib/components/ui/copy-button/copy-button.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconRefresh } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  let {
    reason,
    again,
    reads = false,
    goTo,
    againLabel = configureWords.tryAgain,
    againIcon = IconRefresh,
    againPending = "Trying again…",
    class: className,
    room,
    inline = false,
    listed = false,
    children,
    details,
    command,
    copyLabel = "Copy",
    indent,
    end,
    live = true,
    ...rest
  }: {
    /** The room round it, as classes: its padding, which folds with it. */
    room?: string;
    /** It stands in a line of words. */
    inline?: boolean;
    /** It stands under a row of a `reflow` list, which makes its room (ui/collapsible `Unfold`). */
    listed?: boolean;
    /** Why it did not go; nothing is drawn while it is empty. */
    reason?: string | null;
    /** What refused it, word for word, folded under Show details. */
    details?: string | null;
    /** The command that fixes it, in its own well with Copy. */
    command?: string | null;
    /** Copy's name for a screen reader. */
    copyLabel?: string;
    /** The way on: run the action again. */
    again?: () => unknown;
    /** `again` asks the hub for data again, where it is mostly an act (ui/try-again says what that changes). */
    reads?: boolean;
    /** The way on as a place to go: the page where it is put right (a server's sign-in). */
    goTo?: {
      /** The place is a file, saved under this name. */
      download?: string;
      href: string;
      label: string;
      icon?: Component<SVGAttributes<SVGSVGElement>>;
    };
    againLabel?: string;
    /** The glyph of `again`'s act: IconRefresh for a retry. */
    againIcon?: Component<SVGAttributes<SVGSVGElement>>;
    againPending?: string;
    class?: string;
    /** A fault that says itself, in place of the reason line. */
    children?: Snippet;
    /** Its words' inline-start inset: a space token or a calc() of tokens. */
    indent?: string;
    /** Its words' inline-end inset: a space token or a calc() of tokens. */
    end?: string;
    /** An alert when it appears; false where it repeats one already said. */
    live?: boolean;
    [attribute: `data-${string}`]: unknown;
  } = $props();

  let trying = $state(false);
  /** The details stand unfolded. */
  let shown = $state(false);
  const detailsId = $props.id();
  /**
   * What the last `again` threw, and the caller's reason it was thrown over:
   * shown until the next try, or until the caller says something new.
   */
  let thrown = $state<{ over: string | null; text: string } | null>(null);
  const said = $derived(
    thrown && thrown.over === (reason ?? null) ? thrown.text : (reason ?? null)
  );

  async function tryAgain(): Promise<void> {
    if (!again || trying) {
      return;
    }
    trying = true;
    thrown = null;
    try {
      await again();
    } catch (error) {
      thrown = {
        over: reason ?? null,
        text: failureWords(error),
      };
    } finally {
      trying = false;
    }
  }
</script>

{#snippet actions()}
  {#if details || again || goTo}
    <!-- One cluster at the trailing edge, beside the reason or on the line under it, so Show details and Retry never part and every row's stand in the same place. -->
    <span data-slot="actions" class="ms-auto flex flex-none gap-items">
      {#if details}
        <Button
          data-details
          aria-controls={detailsId}
          aria-expanded={shown}
          label={shown ? shellWords.hideDetails : shellWords.showDetails}
          onclick={() => {
            shown = !shown;
          }}
          size="xs"
          variant="ghost"
        />
      {/if}
      {#if again}
        <TryAgain
          {reads}
          said={`${said} ${details ?? ""}`}
          data-again
          icon={againIcon}
          label={againLabel}
          onclick={tryAgain}
          pending={trying}
          pendingLabel={againPending}
          size="xs"
          variant="ghost"
        />
      {/if}
      {#if goTo}
        <Button
          data-go-to
          download={goTo.download}
          href={goTo.href}
          icon={goTo.icon}
          label={goTo.label}
          size="xs"
          variant="ghost"
        />
      {/if}
    </span>
  {/if}
{/snippet}

{#if said || children}
  <Unfold class={className} {inline} {listed}
    ><div
      data-slot="row-fault"
      data-row-fault
      class={["min-w-0", room]}
      style:--fault-indent={indent}
      style:--fault-end={end}
      {...rest}
    >
      {#if children}
        {@render children()}
      {:else}
        <div
          class="flex min-w-0 flex-wrap items-baseline gap-x-items gap-y-inside ps-fault-indent pe-fault-end py-inside"
        >
          <p
            data-slot="reason"
            class="m-0 min-w-0 flex-initial type-meta text-(--reason-ink) wrap-anywhere"
            role={live ? "alert" : undefined}
            style:--reason-ink="var(--fault-ink, var(--color-danger))"
          >
            {said}
          </p>
          {#if !command}
            {@render actions()}
          {/if}
        </div>
        {#if command}
          <div
            class={wellVariants({
              pad: "line",
              class:
                "ms-fault-indent me-fault-end mb-inside flex min-w-0 items-start gap-items",
            })}
            data-slot="command"
          >
            <code
              class="min-w-0 flex-1 py-inside type-code text-tx whitespace-pre-wrap wrap-anywhere"
              >{command}</code
            >
            <CopyButton
              aria-label={copyLabel}
              class="flex-none"
              size="xs"
              text={command}
              variant="ghost">Copy</CopyButton
            >
          </div>
          <!-- Under the command, so nothing stands between it and the sentence that points at it. -->
          <div class="flex ps-fault-indent pe-fault-end pb-inside">
            {@render actions()}
          </div>
        {/if}
        {#if details && shown}
          <Unfold
            ><p
              id={detailsId}
              data-slot="details"
              class="m-0 ps-fault-indent pe-fault-end pb-inside type-code whitespace-pre-wrap wrap-anywhere text-tx-2"
            >
              {details}
            </p></Unfold
          >
        {/if}
      {/if}
    </div></Unfold
  >
{/if}
