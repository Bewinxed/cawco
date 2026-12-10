<script lang="ts">
  import type { AuthState } from "@cawco/core/session-messages";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { IconSuccess, IconWarningTriangle } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";

  const primary = claimPrimary();

  /**
   * What a machine's unlock shows under its row once the reader has sent
   * what they typed: the wait while the machine works, then what it
   * answered.
   *
   * The machine does two things inside one call (take what was sent, then
   * check a turn there can use it) and says nothing between them, so the
   * wait names both at once (`working.step`) until it answers: no clock
   * claims the first is done. The answer stays up until the reader puts it
   * away: it is the confirmation, nothing closes on its own.
   */
  type Outcome = { kind: "working" } | { kind: "done"; state: AuthState };

  let {
    outcome,
    working,
    said,
    onclose,
    titleId,
  }: {
    outcome: Outcome;
    /** The id the surface it stands in is labelled by. */
    titleId: string;
    /** The headline while waiting, and the one line naming what the machine does. */
    working: { title: string; step: string };
    /** What each answer says: a title and one sentence. */
    said: Record<AuthState, { title: string; body: string }>;
    onclose: () => void;
  } = $props();

  const answer = $derived(outcome.kind === "done" ? said[outcome.state] : null);
  /** Only a machine that can now start a turn earns the check. */
  const ok = $derived(
    outcome.kind === "done" && outcome.state === "authenticated"
  );
</script>

<!-- One stable box: the wait and the answer cross-fade in place. The tile
     holds the height its form stood at, so "Done" lands where the submit
     was. -->
<div class="relative flex flex-1 flex-col">
  {#key outcome.kind}
    <div class="flex flex-1 flex-col gap-space-4" in:crossIn out:crossOut>
      {#if outcome.kind === "working"}
        <!-- mark-line: a column; the mark stands above the title -->
        <div
          aria-live="polite"
          class="flex flex-col gap-space-2 outline-none"
          tabindex="-1"
          {@attach (node) => node.focus()}
        >
          <span
            data-slot="mark"
            class="grid size-control-md place-items-center text-tx-2"
          >
            <Spinner aria-hidden="true" box="large" role="presentation" />
          </span>
          <p
            data-slot="title"
            class="m-0 type-label text-balance text-tx"
            id={titleId}
          >
            {working.title}
          </p>
          <p data-slot="body" class="m-0 type-meta text-pretty text-tx-2">
            {working.step}
          </p>
        </div>
        <!-- Closing does not stop the machine; it only stops watching. -->
        <div class="mt-auto flex justify-end">
          <Button onclick={onclose} size="sm" type="button" variant="ghost">
            Close
          </Button>
        </div>
      {:else if answer}
        <!-- mark-line: a column; the mark stands above the title -->
        <div class="flex flex-col gap-space-2" role="status">
          <span
            data-slot="mark"
            data-enter
            class="grid size-control-md place-items-center tone-caution:text-caution tone-ok:text-success motion-safe:animate-mark-in"
            data-tone={ok ? "ok" : "caution"}
          >
            {#if ok}
              <IconSuccess class="size-icon-24" />
            {:else}
              <IconWarningTriangle class="size-icon-24" />
            {/if}
          </span>
          <p
            data-slot="title"
            class="m-0 type-label text-balance text-tx"
            id={titleId}
          >
            {answer.title}
          </p>
          <p data-slot="body" class="m-0 type-meta text-pretty text-tx-2">
            {answer.body}
          </p>
        </div>
        <div class="mt-auto flex justify-end">
          <Button
            seat={primary}
            onclick={onclose}
            size="sm"
            type="button"
            {@attach (node: HTMLElement) => node.focus()}
          >
            Done
          </Button>
        </div>
      {/if}
    </div>
  {/key}
</div>
