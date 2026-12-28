<script lang="ts">
  /**
   * What the extension asks before it does anything: whether the address
   * that asks is the person's CawCo, the first time, and whether to use or
   * save a passkey for the site, every time. Closing the window is a no as
   * well. The first question can be raised by any page before a CawCo is
   * connected, so neither of its answers is prominent (ActRow `tone`).
   */
  import {
    newPasskeyWords,
    passkeyWords,
    passkeyHereWords as words,
  } from "@cawco/core/words/browser";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import WindowFrame from "./WindowFrame.svelte";

  let {
    address,
    asker,
    creates,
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
    /** The site asks for a new passkey. */
    creates: boolean;
    /** No CawCo is connected yet: the question is whether this one is theirs. */
    first: boolean;
    /** They said yes, and the site is being opened. */
    going?: boolean;
    /** The site that asks. */
    site: string;
    onyes: () => void;
    onno: () => void;
  } = $props();

  const does = $derived(creates ? words.create : words.signIn);
  const { title } = $derived(creates ? newPasskeyWords : passkeyWords);
</script>

<WindowFrame
  fact={first ? does.wants(site) : does.fact(asker)}
  title={first ? words.connect.title(address) : title(site)}
>
  <ActRow
    tone={first ? "plain" : "prominent"}
    likely={{
      label: first ? words.connect.yes : words.ask.go,
      onclick: onyes,
      pending: going,
    }}
    other={{
      label: first ? words.connect.no : words.ask.cancel,
      onclick: onno,
    }}
    size="default"
  />
</WindowFrame>
