<script lang="ts" module>
  import { Asker, type AskHereRequest } from "#lib/cawco/ask-here.svelte.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";

  /**
   * One editor's question (its delete's), asked in that editor's own footer,
   * over Delete, in the page (DESIGN.md, The Open Page Rule): the fields stay
   * live, and a delete runs on what the hub holds whatever was typed
   * meanwhile, so nothing elsewhere breaks. The editor makes it and hands it
   * to its EditorFrame (`question`); it lives and goes with that editor, so
   * another frame coming or going (the skeleton the editor replaces, the
   * next editor) never touches it.
   */
  export class EditorQuestion {
    readonly asker = new Asker<AskHereRequest>();

    ask(request: Omit<AskHereRequest, "at">): Promise<boolean> {
      return this.asker.ask({ ...request, at: "editor" });
    }
  }

  /**
   * Resolves once a save that just ended well has been shown as saved: an
   * editor that moves on after saving (a new row, to its own editor) waits
   * for this, so the check and "Saved" are seen where the press was.
   */
  export const savedShown = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, dur("--duration-loop"));
    });
</script>

<script lang="ts">
  /**
   * The editor's commit row, on the card's sticky foot (StickyFoot). Under
   * 640px Delete is the header's ⋯ menu's. It never wraps: what the save
   * reaches gives way first, on one line.
   *
   * Save shows its work where it was pressed: the kit Button spins while
   * the save runs and draws a check for --duration-loop when it ends well, and
   * for that same hold the label says "Saved".
   */
  import { configureWords } from "@cawco/core/words/configure";
  import type { Snippet } from "svelte";
  import AskHere from "#lib/cawco/AskHere.svelte";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconTrash } from "#lib/icons.js";
  import StickyFoot from "./StickyFoot.svelte";

  let {
    saving,
    saveLabel,
    canSave = true,
    down,
    deleteLabel,
    deleting = false,
    failed = false,
    ondelete,
    oncancel,
    question,
    result,
  }: {
    saving: boolean;
    saveLabel: string;
    canSave?: boolean;
    /** Why writes are blocked, or null: Save and Delete are disabled on it and
        say it as their title. */
    down: string | null;
    deleteLabel?: string;
    deleting?: boolean;
    /** The save or delete that just ended failed (the editor says why). */
    failed?: boolean;
    ondelete?: () => void;
    oncancel: () => void;
    /** This editor's own question, drawn over the commit row while it stands. */
    question?: EditorQuestion;
    /**
     * What the save reaches and where it has landed, beside Save: the row's
     * rollout chip (machine by machine, on the machines' word) and, before
     * a save, the machines it writes to.
     */
    result?: Snippet;
  } = $props();

  /** The save just ended well: the label says so for as long as the check stands. */
  let saved = $state(false);
  let wasSaving = false;
  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  $effect.pre(() => {
    const now = saving;
    if (now) {
      clearTimeout(savedTimer);
      saved = false;
    } else if (wasSaving && !failed) {
      saved = true;
      savedTimer = setTimeout(() => {
        saved = false;
      }, dur("--duration-loop"));
    }
    wasSaving = now;
  });
  $effect(() => () => clearTimeout(savedTimer));
</script>

<StickyFoot data-slot="editor-footer">
  {#if question}
    <AskHere asker={question.asker} at="editor" />
  {/if}
  <!-- On a phone what the save reaches takes its own line over the buttons,
       from the start edge, so a chip never stands past the card's start. -->
  <div
    data-slot="inner"
    class="flex min-w-0 items-center justify-end gap-items max-phone:flex-wrap"
  >
    {#if ondelete && deleteLabel}
      <span class="me-auto flex flex-none max-phone:hidden">
        <Button
          data-delete
          disabled={down !== null || saving}
          {failed}
          icon={IconTrash}
          label={deleteLabel}
          onclick={ondelete}
          pending={deleting}
          pendingLabel={configureWords.deleting}
          title={down ?? undefined}
          type="button"
          variant="destructive"
        />
      </span>
    {/if}
    <span
      data-slot="result"
      class="flex min-w-0 flex-auto items-center justify-end gap-items type-meta text-tx-2 empty:hidden max-phone:basis-full max-phone:justify-start"
    >
      {#if result}
        {@render result()}
      {/if}
    </span>
    <div class="flex-none">
      <ActRow
        likely={{
          disabled: down !== null || deleting || !canSave,
          failed,
          label: saved ? configureWords.saved : saveLabel,
          pending: saving,
          pendingLabel: configureWords.saving,
          title: down ?? undefined,
          type: "submit",
          words: [saveLabel, configureWords.saved],
        }}
        other={{
          disabled: saving,
          label: configureWords.cancel,
          onclick: oncancel,
        }}
        size="default"
      />
    </div>
  </div>
</StickyFoot>
