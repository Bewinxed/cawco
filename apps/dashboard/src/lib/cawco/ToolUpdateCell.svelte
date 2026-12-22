<script lang="ts">
  import type { ToolUpdateState } from "@cawco/core/tool-updates";
  import type { ToolSpec } from "@cawco/core/tools";
  import { toolUpdateWords as words } from "@cawco/core/words/tool-updates";
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * Where one machine's copy of one tool stands against the version CawCo
   * runs (core tool-updates.ts `ToolUpdateState`), as a ledger's State cell
   * draws it: the state's glyph and words in meta at the column's start, and
   * its one press at the column's end. Configure › Command-line tools draws
   * it in each tool's ledger and in the Out of date group alike.
   *
   * - `runs`: the tick; "Updated 13m ago" when CawCo's own install put it
   *   there. A copy the person installed (`ownCopy`): "Your own install",
   *   whose words open what Hand to CawCo does, the press at that layer's
   *   foot and nowhere else, since it replaces his copy.
   * - `updating`: the spinner.
   * - `failed`: "Update failed", whose words open why: the installer's line
   *   that says so (core `causeOf`), what is safe and the next step, its
   *   whole output folded under them; Retry.
   * - `own`: "Your own install", whose words open what it costs and what
   *   Update does to it; Update.
   * - `asked`: waiting for the person's Update, and Update.
   * - `due`: CawCo sends it as soon as it can: offline, paused, or queued.
   *
   * Offline, a press can't reach the machine: the update stands and its press
   * is off (the machine's own column says offline). Paused, a row with a
   * press says "Machine paused" after its words: Update all leaves the
   * machine (hub tool-installs.ts `updateAll`), and the row's own press,
   * forwarded as the person's (hub relay-control.ts), runs now, so it stays. A refused press is said
   * under the row by its host, and this row's press is the way on.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconCheck,
    IconNeedsYou,
    IconNotYet,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import { span } from "./span";
  import { minute } from "./stores/clock.svelte";
  import {
    pressInstall,
    pressPending,
    pressRefused,
  } from "./tool-presses.svelte";

  let {
    blocks,
    machineId,
    machine,
    method,
    online,
    ownCopy = false,
    paused,
    spec,
    update,
  }: {
    /**
     * The copy can't run, so sessions on it are refused; false for a copy
     * CawCo put there that runs while a newer release is out.
     */
    blocks: boolean;
    machineId: string;
    /** Its name, as the fleet says it. */
    machine: string;
    /** The install method that put the copy there, beside the output's head. */
    method?: string;
    online: boolean;
    /** On `runs`: the copy is the person's own, which Hand to CawCo replaces. */
    ownCopy?: boolean;
    /** Its owner paused it: nothing CawCo starts runs there until it ends. */
    paused: boolean;
    spec: ToolSpec;
    update: ToolUpdateState;
  } = $props();

  const pending = $derived(pressPending(machineId, spec.id));
  /** The row offers its press: a failed update's Retry, an own copy's or an asked one's Update. */
  const presses = $derived(
    update.kind === "failed" || update.kind === "own" || update.kind === "asked"
  );
  const failed = $derived(pressRefused(machineId, spec.id) !== undefined);
  const press = () => pressInstall(machineId, spec.id);
  /** The failed layer's whole output, unfolded. */
  let outputShown = $state(false);
</script>

{#snippet act(label: string, pendingLabel: string = words.pressing)}
  <Button
    disabled={!online}
    {failed}
    {label}
    onclick={press}
    {pending}
    {pendingLabel}
    size="xs"
    variant="neutral"
  />
{/snippet}

<!-- A state's layer: its head, what it says, the press at its foot. Never
     taller than the room the viewport leaves it: the head and the foot stand,
     and what it says scrolls between them, so the press is always in reach
     whatever the installer's output holds. -->
{#snippet layer(
  head: string,
  body: Snippet,
  label: string,
  pendingLabel?: string
)}
  <Popover.Content
    align="start"
    gap="none"
    height="available"
    overflow="clip"
    pad="none"
    width="widest"
  >
    <header
      class="flex flex-none items-baseline gap-inside border-b border-ui px-inset py-items"
    >
      <span class="type-label text-tx">{head}</span>
      {#if method}
        <code class="ml-auto shrink-0 type-code text-tx-2">{method}</code>
      {/if}
    </header>
    <div
      class="flex min-h-0 flex-auto flex-col gap-items overflow-y-auto px-inset pt-items fold-room-items"
    >
      {@render body()}
    </div>
    <footer class="flex-none border-t border-ui px-inset py-items">
      {@render act(label, pendingLabel)}
    </footer>
  </Popover.Content>
{/snippet}

<!-- The words that open a layer: the visible label leads its name. -->
{#snippet opener(label: string, ink: string, about: string)}
  <Popover.Trigger aria-label="{label}: {about}" look="mark"
    ><span class={ink}>{label}</span></Popover.Trigger
  >
{/snippet}

<span
  class="flex w-full min-w-0 items-center justify-between gap-items"
  data-update={update.kind}
>
  <span
    class="mark-line inline-flex min-w-0 items-center gap-items type-meta text-tx-2"
  >
    <span class="mark-cell grid w-icon-16 flex-none place-items-center">
      {#if update.kind === "runs"}
        <IconCheck
          aria-label={update.updatedAt === undefined && !ownCopy
            ? words.current
            : undefined}
          class="size-icon-16 text-success"
        />
      {:else if update.kind === "updating"}
        <Spinner />
      {:else if update.kind === "failed"}
        <IconWarningTriangle class="size-icon-16 text-danger" />
      {:else if update.kind === "own" || (update.kind === "asked" && blocks)}
        <IconNeedsYou class="size-icon-16 text-needs" />
      {:else}
        <IconNotYet class="size-icon-16" />
      {/if}
    </span>
    {#if update.kind === "runs" && ownCopy}
      {#snippet takeOver()}
        <p class="type-body text-pretty text-tx">
          {words.takeOverWhy(spec.name)}
        </p>
      {/snippet}
      <Popover.Root>
        {@render opener(
          words.ownRuns,
          "text-tx-2",
          words.ownHead(spec.name, machine)
        )}
        {@render layer(
          words.ownHead(spec.name, machine),
          takeOver,
          words.takeOver,
          "Installing…"
        )}
      </Popover.Root>
    {:else if update.kind === "runs"}
      {#if update.updatedAt !== undefined}
        {const ago = $derived(span(minute.now - update.updatedAt))}
        <span class="num">{words.updated(ago === "now" ? null : ago)}</span>
      {/if}
    {:else if update.kind === "updating"}
      <span class="text-tx"
        >{words.updating(spec.exactVersion ? undefined : update.to)}</span
      >
    {:else if update.kind === "failed"}
      {const head = $derived(
        words.failedHead(spec.name, update.wants, machine)
      )}
      {#snippet why()}
        {#if update.kind === "failed"}
          {#if update.cause}
            <code class="type-code whitespace-pre-wrap wrap-anywhere text-tx"
              >{update.cause}</code
            >
          {:else if !update.output}
            <p class="type-body text-tx">{words.failedSilent}</p>
          {/if}
          <p class="type-meta text-pretty text-tx-2">
            {words.failedNext(machine, update.found)}
          </p>
          {#if update.output}
            <button
              aria-controls="tool-output-{machineId}-{spec.id}"
              aria-expanded={outputShown}
              class="hitbox pointer-fine:hitbox:pointer-area self-start rounded-xs type-meta text-accent hover:text-accent"
              onclick={() => {
                outputShown = !outputShown;
              }}
              type="button"
              >{outputShown ? words.hideOutput : words.showOutput}</button
            >
            {#if outputShown}
              <Unfold class="flex-none"
                ><pre
                  id="tool-output-{machineId}-{spec.id}"
                  class={wellVariants({
                    look: "code",
                    class: "whitespace-pre-wrap wrap-anywhere",
                  })}>{update.output}</pre></Unfold
              >
            {/if}
          {/if}
        {/if}
      {/snippet}
      <Popover.Root
        onOpenChange={(open) => {
          if (!open) {
            outputShown = false;
          }
        }}
      >
        {@render opener(words.failed, "text-danger", head)}
        {@render layer(head, why, words.retry)}
      </Popover.Root>
    {:else if update.kind === "own"}
      {const head = $derived(words.ownHead(spec.name, machine))}
      {#snippet costs()}
        {#if update.kind === "own"}
          <p class="type-body text-pretty text-tx">
            {words.ownWhy(spec.name, update.wants)}
          </p>
        {/if}
      {/snippet}
      <Popover.Root>
        {@render opener(words.own, "text-tx", head)}
        {@render layer(head, costs, words.update)}
      </Popover.Root>
    {:else if update.kind === "asked" && !blocks}
      <span class="num">{words.newer(update.wants.version)}</span>
    {:else if update.kind === "asked"}
      <span class="text-tx">{words.asked}</span>
    {:else if !online}
      <span>{words.dueAway}</span>
    {:else if paused}
      <span>{words.duePaused}</span>
    {:else}
      <span>{words.dueNow}</span>
    {/if}
    {#if paused && presses}
      <span class="ms-inside" data-slot="paused">{words.machinePaused}</span>
    {/if}
  </span>
  {#if update.kind === "failed"}
    {@render act(words.retry)}
  {:else if update.kind === "own" || update.kind === "asked"}
    {@render act(words.update)}
  {/if}
</span>
