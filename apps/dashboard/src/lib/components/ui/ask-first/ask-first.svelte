<script lang="ts">
  /**
   * The ask of an act picked in a floating surface (a menu, a popover),
   * asked in that surface (asker.svelte.ts, the one Asker): the surface
   * itself becomes the question and back. Its rows hand their place to the
   * question as the surface takes the question's size, both on the house's
   * morph (motion/morph: the size over --duration-base on --ease-drawer,
   * the two faces cross-faded over --duration-fast, the leaving one pinned
   * out of the flow; under reduced motion the size changes at once and the
   * fade alone runs), and Cancel or Escape turns it back the same way. The
   * confirm runs the work and stays pending until it ends; a refusal stands
   * under the question in the refuser's words, the confirm the way to try
   * again; work that went ends the question (`ondone`: the site closes its
   * surface). The question takes the focus on its Cancel as it stands.
   *
   * The site keeps the Asker, so anything in it that acts (its rows, a card
   * of the same thing) asks through the one question. `reach`: what the act
   * reaches, named, under the question's words (a machine's sessions, read
   * live while the question stands).
   */
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { lastInput } from "#lib/components/ui/fluid-tabs/last-input.js";
  import { IconShield } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { cn } from "#lib/utils.js";
  import type { Asker, AskFirstRequest } from "./asker.svelte.js";

  let {
    asker,
    ondone,
    class: className,
    reach,
    children,
  }: {
    asker: Asker<AskFirstRequest>;
    /** The work went: the site closes its surface. */
    ondone?: () => void;
    class?: string;
    /** What the act reaches, under the question's words; none: its words alone. */
    reach?: Snippet;
    /** The surface's own rows. */
    children: Snippet;
  } = $props();

  const asked = $derived(asker.pending);
  /** Its paragraphs: one string is one. */
  const paragraphs = $derived.by((): readonly string[] => {
    const body = asked?.body;
    if (body === undefined) {
      return [];
    }
    return typeof body === "string" ? [body] : body;
  });
  const variant = $derived.by(() => {
    if (asked?.grant) {
      return "grant";
    }
    return asked?.destructive ? "destructive" : "primary";
  });

  async function confirm(): Promise<void> {
    if (await asker.accept()) {
      ondone?.();
    }
  }

  /** In hand as it stands: its Cancel takes the focus, ringed only when a key asked. Escape turns it back, and goes no further. */
  function arrive(node: HTMLElement) {
    const frame = requestAnimationFrame(() => {
      node
        .querySelector<HTMLElement>("[data-ask-cancel]")
        ?.focus({ focusVisible: lastInput.current === "key" });
    });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        asker.dismiss();
      }
    };
    node.addEventListener("keydown", onEscape);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("keydown", onEscape);
    };
  }
</script>

<div
  class={cn("relative overflow-clip", className)}
  data-asking={asked ? "" : undefined}
  data-slot="ask-first"
  {@attach morph({ width: true })}
>
  {#key asked}
    <div in:crossIn out:crossOut>
      {#if asked}
        <section
          aria-label={asked.title}
          class="flex w-80 max-w-full flex-col gap-space-2 p-space-2"
          data-slot="ask-first-question"
          {@attach arrive}
        >
          <p class="m-0 type-label text-balance wrap-anywhere text-tx">
            {asked.title}
          </p>
          {#each paragraphs as line, at (at)}
            <p class="m-0 type-meta text-pretty wrap-anywhere text-tx-2">
              {line}
            </p>
          {/each}
          {@render reach?.()}
          {#if asker.refused}
            <p class="m-0 type-meta text-pretty text-danger" role="alert">
              {asker.refused}
            </p>
          {/if}
          <div class="flex flex-wrap justify-end gap-space-2">
            <Button
              data-ask-cancel
              disabled={asker.running}
              label={asked.cancelLabel ?? "Cancel"}
              onclick={() => asker.dismiss()}
              size="sm"
              variant="ghost"
            />
            <Button
              failed={asker.refused !== null}
              icon={asked.grant ? IconShield : asked.icon}
              label={typeof asked.confirmLabel === "function"
                ? asked.confirmLabel()
                : asked.confirmLabel}
              onclick={confirm}
              pending={asker.running}
              pendingLabel={asked.pendingLabel}
              size="sm"
              {variant}
            />
          </div>
        </section>
      {:else}
        {@render children()}
      {/if}
    </div>
  {/key}
</div>
