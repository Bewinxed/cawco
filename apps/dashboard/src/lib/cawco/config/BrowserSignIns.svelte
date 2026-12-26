<script lang="ts">
  /**
   * The sign-ins the person gave one agent alone, or every project, on their
   * browser asks (SignInShare; hub kept-sign-ins.ts): each with who can use
   * it, every site it is on and since when, and Take back, asked in place
   * since every agent that uses it loses it. One taken back stays while a
   * machine still holds a copy, saying which. A project's own sign-ins are
   * none of these: they are its browser's.
   */
  import type { KeptSignIn } from "@cawco/core/browser";
  import { sharedSignInWords as words } from "@cawco/core/words/browser";
  import AskHere from "#lib/cawco/AskHere.svelte";
  import { Asker, type AskHereRequest } from "#lib/cawco/ask-here.svelte.js";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import SectionRow from "#lib/cawco/config/SectionRow.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import SiteIcon from "#lib/cawco/SiteIcon.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import { IconKey } from "#lib/icons.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";

  let {
    signIns,
    ontakeback,
  }: {
    signIns: readonly KeptSignIn[];
    /** Takes one back; throws the refusal in the hub's words. */
    ontakeback: (id: string) => Promise<unknown>;
  } = $props();

  const { hue } = sectionOf("browsers");
  const asker = new Asker<AskHereRequest>();

  /** The chat that alone can use it, by its name; null for one every project has, and for one whose chat has no name any more. */
  const chatOf = ({ asker: by, share }: KeptSignIn): string | null =>
    share === "agent" ? (by?.title ?? null) : null;

  const whoOf = (one: KeptSignIn): string => {
    if (one.share === "everyone") {
      return words.everyone;
    }
    const chat = chatOf(one);
    return chat === null ? words.onlyOne : words.only(chat);
  };

  const ask = (one: KeptSignIn): Promise<boolean> =>
    asker.ask({
      at: one.id,
      title: words.askTitle(one.site),
      body: words.askBody(one.site, one.sites, chatOf(one)),
      confirmLabel: words.takeBack,
      pendingLabel: words.takingBack,
      destructive: true,
      run: () => ontakeback(one.id),
    });

  /** What a row taken back says of the copies left, those of machines that are away first. */
  const leftOf = ({ left = [] }: KeptSignIn): string[] => {
    const named = (away: boolean): string[] =>
      left.filter((one) => one.away === away).map((one) => one.machineName);
    const gone = named(true);
    const here = named(false);
    return [
      ...(gone.length > 0 ? [words.leftAway(gone)] : []),
      ...(here.length > 0 ? [words.leftHere(here)] : []),
    ];
  };
</script>

<div data-slot="group" class="flex min-w-0 flex-col gap-items">
  <SectionHeader {hue} icon={IconKey} label={words.title} level={2} />
  {#if signIns.length === 0}
    <p class="m-0 type-meta max-w-measure text-pretty text-tx-2">
      {words.none}
    </p>
  {:else}
    <RowList label={words.title}>
      {#each signIns as one (one.id)}
        {#snippet takeBack()}
          <Button
            aria-label={words.takeBackOf(one.site)}
            label={words.takeBack}
            onclick={() => ask(one)}
            size="sm"
            variant="ghost"
          />
        {/snippet}
        <SectionRow
          meta={[
            whoOf(one),
            words.sites(one.sites),
            formatDistanceToNow(new Date(one.since)),
          ]}
          name={one.site}
          trailing={one.left ? undefined : takeBack}
          whole
        >
          {#snippet tile()}
            <SiteIcon class="size-icon-16" host={one.sites[0]} />
          {/snippet}
          {#snippet below()}
            {#each leftOf(one) as left (left)}
              <p
                class="m-0 type-meta max-w-measure text-pretty wrap-anywhere text-caution"
                data-flip
              >
                {left}
              </p>
            {/each}
            {#if asker.pending?.at === one.id}
              <AskHere {asker} at={one.id} />
            {/if}
          {/snippet}
        </SectionRow>
      {/each}
    </RowList>
  {/if}
</div>
