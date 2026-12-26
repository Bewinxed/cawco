<script lang="ts">
  import { QUESTION_UNSHOWN } from "@cawco/core/ask-tools";
  import { attachedFiles } from "@cawco/core/attachments";
  import { questionsOf } from "@cawco/core/question";
  import type { UserAnswers, UserQuestion } from "@cawco/core/session-messages";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { untrack } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    chipsVariants,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { crossIn, fades, turns } from "#lib/platform/arrives.js";
  import { CURVE, dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { refold } from "#lib/platform/motion/fold.svelte.js";
  import { depart, land } from "#lib/platform/motion/share.svelte.js";
  import AskedWords from "../AskedWords.svelte";
  /**
   * An answered (or dismissed) `AskUserQuestion` as it settled in the transcript
   * history — the same `.hitl` anatomy as the live prompt, but read-only: the
   * chosen option is a `data-chosen` record, and any freeform reply shows under the options.
   * Ported from the mock's `#q-card` (.hitl / .lede / .qopts; chips are the kit option chip).
   */
  import { CLI_REJECTED } from "../question";
  import type { Message } from "../types";
  import { useLedger } from "./arrivals.svelte";
  import DocThumb from "./DocThumb.svelte";

  let {
    message,
    asker = "the agent",
  }: {
    message: Message;
    /** Who asked, as the conversation names its agent ("Caw" in a project's conversation). */
    asker?: string;
  } = $props();

  const input = $derived(message.metadata?.toolInput ?? {});
  const questions = $derived<UserQuestion[]>(
    questionsOf(message.metadata?.toolName ?? "", input) ?? []
  );
  const result = $derived(message.metadata?.toolUseResult);
  const answered = $derived(result?.outcome === "answered");
  const dismissed = $derived(result?.outcome === "dismissed");
  /**
   * The call failed before anyone was asked (the tool refused its input):
   * nothing waits on the reader, so the card says so instead of "needs you".
   */
  const failed = $derived(
    !(answered || dismissed) && message.metadata?.toolStatus === "error"
  );
  /**
   * It was asked, and taken back before it was answered: the turn interrupted
   * while it waited, or the hub could not show it anyone (its denial begins
   * {@link QUESTION_UNSHOWN}). The line "Question withdrawn" says so in the
   * transcript, and the card says the same.
   */
  const withdrawn = $derived(
    failed &&
      typeof message.metadata?.toolResult === "string" &&
      (message.metadata.toolResult.startsWith(CLI_REJECTED) ||
        message.metadata.toolResult.startsWith(QUESTION_UNSHOWN))
  );
  /** Each state's live glyph: a question set aside shows the failed cross in the muted ink. */
  const STATE_GLYPH = {
    done: "done",
    dismissed: "failed",
    withdrawn: "failed",
    failed: "failed",
    needs: "needs",
  } as const;
  /** Each state's word, said to a screen reader beside its glyph. */
  const STATE_WORD = {
    done: "answered",
    dismissed: "dismissed",
    withdrawn: "withdrawn",
    failed: "not asked",
    needs: "needs you",
  } as const;
  /** The card's state, the glyph's key: a change cross-fades one glyph into the next. */
  const stateKey = $derived.by(() => {
    if (answered) {
      return "done";
    }
    if (dismissed) {
      return "dismissed";
    }
    if (withdrawn) {
      return "withdrawn";
    }
    return failed ? "failed" : "needs";
  });
  const answers = $derived<UserAnswers>(
    result?.outcome === "answered" ? result.answers : {}
  );
  const freeform = $derived(
    result?.outcome === "answered" ? result.response : undefined
  );

  const chosen = (question: string): string[] => {
    const value = answers[question];
    if (Array.isArray(value)) {
      return value;
    }
    return value ? [value] : [];
  };
  const isSelected = (question: string, label: string): boolean =>
    chosen(question).includes(label);

  /**
   * Answering morphs the card where it stands: the state pill cross-fades to
   * its new word (--duration-fast) and the picked option takes its selected
   * look on the same beat. Only when the reader is watching; the card never
   * plays this on its first render.
   */
  const ledger = useLedger();
  const pillSwap = (node: HTMLElement) =>
    motionOk.current && ledger?.watched ? fades(node) : { duration: 0 };
  /**
   * SETTLING. Answered, the card becomes its summary: each option picked is
   * the one chip left, and the options not picked go. The picked chip travels
   * from where it stood among the options to its place in the summary
   * (`share`, --duration-slow on the drawer curve); the others fade where they
   * stood (--duration-fast), out of the flow from the start, so nothing else
   * waits on them. Dismissed, every option fades and their row folds shut
   * toward the question (--duration-base). Only a card that settles while it is
   * drawn plays this; one that is drawn settled is simply its summary.
   */
  const settled = $derived(answered || dismissed);
  const card = $derived(String(message.toolCallId ?? message.id));
  /**
   * The motion an option shares with its pick, by the places of its question
   * and of it in the call: the agent writes their words, which can repeat.
   */
  const shareKey = (question: number, option: number): string =>
    `question:${card}:${question}:${option}`;
  let section = $state<HTMLElement>();
  /** Where each option stood as the card settled, in its row. */
  const stood = new WeakMap<
    Element,
    { top: number; left: number; width: number }
  >();
  /** Each options row's height as the card settled, by the row. */
  const rowHeights = new WeakMap<Element, number>();
  /** Every options row's height and every option's place, as the card settles. */
  function measure(root: HTMLElement): void {
    for (const row of root.querySelectorAll<HTMLElement>(
      '[data-slot="qopts"]'
    )) {
      rowHeights.set(row, row.offsetHeight);
      // The row's children are its chips (the options, then the picks).
      for (const option of row.querySelectorAll<HTMLElement>(":scope > span")) {
        stood.set(option, {
          top: option.offsetTop,
          left: option.offsetLeft,
          width: option.offsetWidth,
        });
      }
    }
  }
  /** The picked options leave for the answer that replaces the card. */
  function departChosen(root: HTMLElement): void {
    questions.forEach((q, index) => {
      q.options.forEach((opt, at) => {
        if (!isSelected(q.question, opt.label)) {
          return;
        }
        const key = shareKey(index, at);
        const option = root.querySelector<HTMLElement>(
          `[data-slot="qopts"] > [data-key="${CSS.escape(key)}"]`
        );
        if (option) {
          option.dataset.share = key;
          depart(option);
        }
      });
    });
  }
  let wasSettled = untrack(() => settled);
  $effect.pre(() => {
    const now = settled;
    const root = section;
    if (now && !wasSettled && root) {
      untrack(() => {
        measure(root);
        departChosen(root);
      });
    }
    wasSettled = now;
  });
  /** A row's height from what it was to what it is now; shut when nothing is left in it. */
  function settleRow(row: HTMLElement): void {
    const was = rowHeights.get(row);
    rowHeights.delete(row);
    if (was === undefined || !motionOk.current) {
      return;
    }
    refold(
      row,
      was,
      { ms: dur("--duration-base"), easing: CURVE.out },
      dismissed
    );
  }
  /** An option not picked fades where it stood, out of the flow. */
  function leave(node: HTMLElement) {
    return turns(node, {
      lift: (): Record<string, string> => {
        const at = stood.get(node);
        return at
          ? {
              position: "absolute",
              top: `${at.top}px`,
              left: `${at.left}px`,
              width: `${at.width}px`,
              "pointer-events": "none",
            }
          : {};
      },
      over: "--duration-fast",
    });
  }
  $effect(() => {
    if (!settled) {
      return;
    }
    untrack(() => {
      for (const row of section?.querySelectorAll<HTMLElement>(
        '[data-slot="qopts"]'
      ) ?? []) {
        settleRow(row);
      }
    });
  });

  /** A freeform answer whose text matches no listed option label: its words, and the files they went with (agent attachments.ts `answerWithFiles`). */
  const otherText = (
    q: UserQuestion
  ): ReturnType<typeof attachedFiles> | null => {
    const picks = chosen(q.question);
    const labels = new Set(q.options.map((o) => o.label));
    const other = picks.find((p) => !labels.has(p));
    return other ? attachedFiles(other) : null;
  };
</script>

<!-- `data-frame`: the card's surface is its frame, opened before what is
     on it (Row's arrival). The surface starts on the rail's edge; inside
     it, the content starts on the glyph column, so the head and everything
     under it sit on the same columns as every rail row around the card. -->
<section
  class={elevatedVariants({
    look: "panel",
    class: "mt-groups ms-x-rail py-items pe-inset ps-hitl-start",
  })}
  data-slot="hitl"
  aria-label="Question from {asker}"
  data-frame
  bind:this={section}
>
  <!-- The card's head is a rail line: its state's live glyph in the glyph
       cell, the title at the text column, the state's word said to a screen
       reader. The glyph cell is one grid cell, so the outgoing glyph and the
       incoming one cross-fade in place. -->
  <h2 class="rail-line type-label text-tx mb-items">
    <span data-slot="rail-cell" class="rail-cell inline-grid">
      {#key stateKey}
        <span
          data-slot="mark"
          data-question-card-done={stateKey === "done" || undefined}
          class="col-start-1 row-start-1 grid place-items-center"
          in:pillSwap
          out:pillSwap
          ><LiveDot
            size="md"
            status={STATE_GLYPH[stateKey]}
            tone={stateKey === "done" || stateKey === "needs"
              ? undefined
              : "muted"}
          /></span
        >
      {/key}
    </span>
    <span>Question from {asker}</span>
    <span class="sr-only">{STATE_WORD[stateKey]}</span>
  </h2>

  <!-- A call's questions and each question's options are a list by their
       place: the agent writes their words, which can repeat. -->
  {#each questions as q, index (index)}
    <p
      data-slot="lede"
      class="rail-hang type-body text-tx mb-items max-w-measure"
    >
      <AskedWords text={q.question} />
    </p>
    <!-- The settled record is the live card's anatomy, inert: the same kit
         option chips (ui/chip), so a pick looks picked, not flagged, and the
         card settles without a jump; the chosen chip drops its keycap, a key
         nothing answers any more. -->

    <div
      data-slot="qopts"
      class={chipsVariants({
        class: "rail-hang relative mt-inside mb-items",
      })}
    >
      {#each settled ? [] : q.options as opt, i (i)}
        <span class={chipVariants()} data-key={shareKey(index, i)} out:leave>
          <Kbd data-box look="keycap">{i + 1}</Kbd><span>{opt.label}</span
          >{#if opt.recommended === true}<Badge variant="brand"
              ><span>{decisionsWords.recommended}</span></Badge
            >{/if}
        </span>
      {/each}
      {#if answered}
        {#each q.options.flatMap( (opt, at) => (isSelected(q.question, opt.label) ? [{ opt, at }] : []) ) as { opt, at } (at)}
          <span
            data-slot="sel"
            class={chipVariants()}
            data-chosen
            {@attach land(() => shareKey(index, at), {
              ms: dur("--duration-slow"),
            })}
          >
            <span>{opt.label}</span>
          </span>
        {/each}
      {/if}
    </div>
    {const other = $derived(otherText(q))}
    {#if other}
      <p
        class="rail-hang type-body text-tx max-w-measure flex gap-items items-baseline"
        in:crossIn
      >
        <span class="type-label uppercase tracking-caps text-tx-2 flex-none"
          >Answered</span
        ><span class="min-w-0 whitespace-pre-line wrap-anywhere"
          >{other.typed}</span
        >
      </p>
      {#if other.files}
        <div
          class="rail-hang flex flex-wrap items-center gap-items mt-items"
          data-gallery
          data-slot="chips"
        >
          {#each other.files as one, at (at)}
            <DocThumb href={one.ref} name={one.name} size={one.size} />
          {/each}
        </div>
      {/if}
    {/if}
  {/each}

  {#if freeform}
    <p
      class="rail-hang type-body text-tx max-w-measure flex gap-items items-baseline"
      in:crossIn
    >
      <span class="type-label uppercase tracking-caps text-tx-2 flex-none"
        >In your own words</span
      >{freeform}
    </p>
  {/if}
</section>
