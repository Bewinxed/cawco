<script lang="ts">
  /**
   * A notice about the copy on show, on a card of its own floating under the
   * viewer's head over the file: an older copy opened from History, or two
   * copies kept side by side when two people changed the file. It says which
   * copy this is, with the ways on as peers. A press waits on its answer;
   * one refused says why in the notice.
   */
  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconHistory, IconLayers } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { NoticeAct } from "./file-viewer";

  let {
    kind,
    title,
    says,
    path,
    acts,
  }: {
    kind: "older" | "kept-both";
    title: string;
    /** Which copy it is about, in a sentence. */
    says: string;
    /** The other copy's path, set as one after {@link says}. */
    path?: string;
    acts: NoticeAct[];
  } = $props();

  let pending = $state<string | null>(null);
  let refused = $state<string | null>(null);

  async function act(one: NoticeAct) {
    pending = one.label;
    refused = null;
    try {
      await one.run();
    } catch (error) {
      refused = failureWords(error);
    } finally {
      pending = null;
    }
  }
</script>

<Alert
  data-slot="file-notice"
  icon={kind === "older" ? IconHistory : IconLayers}
  surface="card"
>
  <AlertTitle>{title}</AlertTitle>
  <AlertDescription>
    <span class="flex flex-col gap-items">
      <span
        >{says}{#if path}{" "}<bdi class="type-code wrap-anywhere">{path}</bdi
          >{/if}</span
      >
      {#if refused}
        <span class="text-danger" role="alert">{refused}</span>
      {/if}
      <span class="flex flex-wrap gap-items">
        {#each acts as one (one.label)}
          <Button
            disabled={pending !== null && pending !== one.label}
            label={one.label}
            onclick={() => act(one)}
            pending={pending === one.label}
            size="sm"
            variant="neutral"
          />
        {/each}
      </span>
    </span>
  </AlertDescription>
</Alert>
