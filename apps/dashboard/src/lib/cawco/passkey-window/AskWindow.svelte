<script lang="ts">
  /**
   * What the extension asks before it does anything: whether the address
   * that asks is the person's CawCo, the first time, and whether to sign in
   * to the site, every time. Closing the window is a no as well. The first
   * question can be raised by any page before a CawCo is connected, so its
   * two answers are peers and neither is led to.
   */
  import {
    passkeyWords,
    passkeyHereWords as words,
  } from "@cawco/core/words/browser";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import WindowFrame from "./WindowFrame.svelte";

  let {
    address,
    asker,
    first,
    going = false,
    site,
    onyes,
    onno,
  }: {
    /** The CawCo that asks, as the browser vouches for it. */
    address: string;
    /** The session that asks, by its title. */
    asker?: string | undefined;
    /** No CawCo is connected yet: the question is whether this one is theirs. */
    first: boolean;
    /** They said yes, and the site is being opened. */
    going?: boolean;
    /** The site to sign in to. */
    site: string;
    onyes: () => void;
    onno: () => void;
  } = $props();

  const primary = claimPrimary();
</script>

<WindowFrame
  fact={first ? words.connect.fact(site) : asker && words.signIn.fact(asker)}
  title={first ? words.connect.title(address) : passkeyWords.title(site)}
>
  {#if first}
    <div class="grid grid-cols-2 gap-items">
      <Button label={words.connect.no} onclick={onno} />
      <Button label={words.connect.yes} onclick={onyes} pending={going} />
    </div>
  {:else}
    <div class="flex flex-wrap gap-items">
      <Button
        label={words.signIn.go}
        onclick={onyes}
        pending={going}
        {primary}
      />
      <Button label={words.signIn.cancel} onclick={onno} variant="ghost" />
    </div>
  {/if}
</WindowFrame>
