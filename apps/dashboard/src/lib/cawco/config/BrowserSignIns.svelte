<script lang="ts">
  /**
   * The sites the person signed in to for their agents, on their browser
   * asks (hub kept-sign-ins.ts): each with who can use it and since when, and
   * Sign out, asked in place since agents lose it. One signed out of stays
   * while a machine still has it, saying which.
   */
  import type { KeptSignIn } from "@cawco/core/browser";
  import { agentSignInWords as words } from "@cawco/core/words/browser";
  import AskHere from "#lib/cawco/AskHere.svelte";
  import { Asker, type AskHereRequest } from "#lib/cawco/ask-here.svelte.js";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import SectionRow from "#lib/cawco/config/SectionRow.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import SiteIcon from "#lib/cawco/SiteIcon.svelte";
  import { projectsStore } from "#lib/cawco/stores/projects.svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import { IconKey } from "#lib/icons.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";

  let {
    signIns,
    onsignout,
  }: {
    signIns: readonly KeptSignIn[];
    /** Signs the agents out of one; throws the refusal in the hub's words. */
    onsignout: (id: string) => Promise<unknown>;
  } = $props();

  const { hue } = sectionOf("browsers");
  const asker = new Asker<AskHereRequest>();

  const whoOf = (one: KeptSignIn): string | undefined => {
    if (one.share === "everyone") {
      return words.everyone;
    }
    if (one.share === "agent") {
      return one.asker ? words.only(one.asker.title) : words.onlyOne;
    }
    return one.projectId
      ? projectsStore.projects.find(({ id }) => id === one.projectId)?.name
      : words.projectless(one.machineName ?? "");
  };
  /** The sites it was signed in through (an identity provider's), beside the one it is for. */
  const throughOf = ({ sites }: KeptSignIn): string[] => sites.slice(1);

  const ask = (one: KeptSignIn): Promise<boolean> =>
    asker.ask({
      at: one.id,
      title: words.askTitle(one.site, one.share === "agent"),
      body: words.askBody(one.share === "agent", throughOf(one)),
      confirmLabel: words.signOut,
      pendingLabel: words.signingOut,
      destructive: true,
      run: () => onsignout(one.id),
    });

  /** Where a row signed out of is signed in still, machines that are away first. */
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
        {#snippet signOut()}
          <Button
            aria-label={words.signOutOf(one.site)}
            label={words.signOut}
            onclick={() => ask(one)}
            size="sm"
            variant="ghost"
          />
        {/snippet}
        <SectionRow
          meta={[
            whoOf(one),
            words.since(
              formatDistanceToNow(new Date(one.since)),
              throughOf(one)
            ),
          ]}
          name={one.site}
          trailing={one.left ? undefined : signOut}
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
