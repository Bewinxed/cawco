<script lang="ts">
  /**
   * A project read whole, as the reference layout's main column draws it:
   * a band of what it made across the top; its mark and name as the
   * kicker, what it is as a two-line title, and its actions (Start session,
   * the one prominent action; Ask Caw; its site, out); a row of facts
   * split by hairlines; then what it is for and what it keeps in mind, in
   * two columns that fold into one where the column is narrow.
   */
  import { projectWords } from "@cawco/core/words/project";
  import { spawnWords } from "@cawco/core/words/spawn";
  import ProjectMark from "#lib/cawco/ProjectMark.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconChatAdd, IconExternal, IconPlus } from "#lib/icons.js";
  import { theme } from "#lib/theme.svelte.js";
  import type { SpreadProject } from "./reference-project";

  let {
    project,
    site,
    onstart,
    onask,
  }: {
    project: SpreadProject;
    /** Where the project's work is live, opened from its link-out. */
    site: string;
    /** Start session in the project. */
    onstart: () => void;
    /** Ask Caw about it: his panel, on this project. */
    onask: () => void;
  } = $props();

  const dark = $derived(theme.resolved === "dark");
</script>

<article class="@container/spread flex min-w-0 flex-col pb-space-8">
  <!-- What it made, the band the page opens on. -->
  <div class="grid grid-cols-3 gap-space-2 p-space-2" data-slot="band">
    {#each project.pictures as picture (picture.src)}
      <figure
        class="h-64 overflow-clip rounded-sm outline -outline-offset-1 outline-image-edge"
      >
        <img
          alt={picture.alt}
          class="size-full object-cover"
          src={dark && picture.dark ? picture.dark : picture.src}
        />
      </figure>
    {/each}
  </div>

  <div class="flex flex-col gap-space-6 px-space-8 pt-space-8">
    <header class="flex flex-col gap-space-4">
      <p class="flex items-center gap-space-2 type-label text-tx-2">
        <ProjectMark hue={project.hue} name={project.name} />
        <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
          >{project.name}</span
        >
      </p>
      <h1
        class="max-w-ch-32 text-xl leading-8 font-medium tracking-tight text-balance text-tx"
      >
        {project.line}
      </h1>
      <div class="flex flex-wrap items-center gap-space-2 pt-space-2">
        <Button
          icon={IconPlus}
          label={spawnWords.startSession}
          onclick={onstart}
          variant="primary"
        />
        <Tip label={site}>
          {#snippet children(tip)}
            <Button
              {...tip}
              aria-label={site}
              href="https://{site}"
              icon={IconExternal}
              size="icon"
              target="_blank"
            />
          {/snippet}
        </Tip>
        <Button
          icon={IconChatAdd}
          label={projectWords.askCaw}
          onclick={onask}
        />
      </div>
    </header>

    <!-- Its facts, one row split by hairlines. -->
    <dl
      class="grid grid-cols-3 border-y border-line py-space-3 @max-phone/spread:grid-cols-1 @max-phone/spread:gap-space-3"
    >
      {#each project.facts as fact, at (fact.label)}
        <div
          class={[
            "flex min-w-0 flex-col gap-space-1 pe-space-4 @max-phone/spread:pe-0",
            at > 0 &&
              "border-s border-line ps-space-4 @max-phone/spread:border-s-0 @max-phone/spread:ps-0",
          ]}
        >
          <dt class="type-meta text-tx-2">{fact.label}</dt>
          <dd class="num truncate type-body text-tx">{fact.value}</dd>
        </div>
      {/each}
    </dl>

    <!-- What it is for, and what it keeps in mind. -->
    <div class="grid grid-cols-2 gap-space-8 @max-phone/spread:grid-cols-1">
      {#each [project.about, project.notes] as column, at (at)}
        <div class="flex min-w-0 flex-col gap-space-4">
          {#each column as paragraph (paragraph)}
            <p class="type-body text-pretty text-tx">{paragraph}</p>
          {/each}
        </div>
      {/each}
    </div>
  </div>
</article>
