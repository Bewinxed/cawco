<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  /**
   * The WYSIWYG editor behind every markdown card. Milkdown's Crepe: you edit
   * the rendered document — headings look like headings, bold is bold, code
   * blocks are code blocks — and markdown is what comes back out, because
   * markdown is Crepe's own document format rather than an export target.
   *
   * `value` stays a plain markdown string, so everything upstream (dirty
   * tracking, the save contract, the conflict diff) is unchanged. One given
   * from outside while the editor stands (the latest taken, a version
   * restored) replaces its document, as one step of its undo.
   *
   * Crepe reaches for `document` when it is constructed, so it is imported
   * inside `onMount`: this editor never runs on the server.
   */
  // Crepe's structure, in its layer (lib/vendor-css/crepe.css), and only for
  // the features Crepe runs by default (top-bar, ai and the ai diff stay off,
  // so their sheets are not shipped). Crepe's own theme files are nothing but
  // a palette, and the palette this app already has is app.css's `crepe-host`
  // rules, anchored under `data-slot="crepe-host"`, so none is imported.
  import "#lib/vendor-css/crepe.css";
  import { detach } from "@cawco/core/detach";
  import { onMount } from "svelte";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { crossIn } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";

  const primary = claimPrimary();

  let {
    value = $bindable(),
    label,
    onready,
  }: {
    /** The markdown. Bound both ways: typing in the editor writes it back. */
    value: string;
    label?: string;
    /** Called once the editor has drawn the document and keeps still, or failed to load. */
    onready?: () => void;
  } = $props();

  let host = $state<HTMLElement | null>(null);

  /** Resolves once `node` has not changed size for 150ms. */
  const still = (node: HTMLElement) =>
    new Promise<void>((resolve) => {
      let timer = setTimeout(done, 150);
      const sizes = frameObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(done, 150);
      });
      sizes.observe(node);
      function done() {
        sizes.disconnect();
        resolve();
      }
    });
  let failed = $state<string | null>(null);
  let editor = $state.raw<{
    destroy: () => Promise<unknown>;
    /** Draws `markdown` in place of the document. */
    replace: (markdown: string) => void;
  } | null>(null);
  /** The value the editor's document stands for: any other came from outside. */
  let known = "";
  /** The last value from outside, and the markdown Crepe writes for that same document, in its own bullets and spacing: no edit. */
  let given = { value: "", written: "" };
  let dropped = false;

  /** Makes the editor over `host`; a failure says why, with a retry. */
  const load = async () => {
    failed = null;
    try {
      const [{ Crepe }, { replaceAll }] = await Promise.all([
        import("@milkdown/crepe"),
        import("@milkdown/kit/utils"),
      ]);
      if (dropped || !host) {
        return;
      }
      // A retry starts from an empty host: a create that failed part way
      // may have left some of itself there.
      host.replaceChildren();
      known = value;
      const instance = new Crepe({ defaultValue: known, root: host });
      // Only a real edit writes back. Crepe does not fire this for its
      // initial parse, so opening a card and closing it again leaves
      // `value` exactly as it was read and Save stays correctly disabled.
      instance.on((api) => {
        api.markdownUpdated((_ctx, markdown) => {
          known = markdown === given.written ? given.value : markdown;
          value = known;
        });
      });
      await instance.create();
      if (dropped) {
        await instance.destroy();
        return;
      }
      given = { value: known, written: instance.getMarkdown() };
      editor = {
        destroy: () => instance.destroy(),
        replace: (markdown) => {
          known = markdown;
          instance.editor.action(replaceAll(markdown));
          given = { value: markdown, written: instance.getMarkdown() };
        },
      };
      // Crepe draws in steps after it is created (the document, then the
      // blocks inside it), so "drawn" is the host keeping still.
      await still(host);
      onready?.();
    } catch (caught) {
      failed = failureWords(caught);
      onready?.();
    }
  };

  $effect(() => {
    if (editor && value !== known) {
      editor.replace(value);
    }
  });

  onMount(() => {
    detach(load(), "load");
    return () => {
      dropped = true;
      editor?.destroy();
    };
  });
</script>

<!-- A failure fades up in place (--duration-fast), with a retry. -->
{#if failed}
  <div
    data-slot="failed"
    class="flex flex-wrap items-center gap-items py-items px-inset type-label text-danger"
    role="alert"
    in:crossIn
  >
    <p>The editor did not load: {failed}</p>
    <Button onclick={load} size="sm" {primary}>{commonWords.tryAgain}</Button>
  </div>
{/if}
<section
  aria-label={label}
  data-slot="crepe-host"
  class="min-h-full"
  bind:this={host}
  {@attach morph()}
></section>
