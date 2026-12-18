<!--
  Planted platform calls for house/no-render-dom-read, each where the rule
  must report it (scripts/lint/fixtures/expected.txt): a browser's own
  function or a call on its document at render, and in an onDestroy
  teardown, which a server render runs as it ends, in a class's constructor
  too. Beside them, the shapes it must leave alone: a teardown that only a
  browser runs, one the server has too, and calls behind a guard.
-->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { browser } from "$app/env";

  class Pin {
    frame = 0;
    constructor() {
      onDestroy(() => {
        cancelAnimationFrame(this.frame);
      });
      $effect(() => () => cancelAnimationFrame(this.frame));
    }
  }
  const pin = new Pin();
  const style = getComputedStyle(document.body);
  let timer = 0;
  onDestroy(() => document.removeEventListener("click", noop));
  onDestroy(() => clearTimeout(timer));
  onDestroy(() => {
    if (browser) {
      cancelAnimationFrame(pin.frame);
    }
  });
  const found =
    typeof document === "undefined" ? null : document.querySelector("main");
  const wide = typeof window !== "undefined" && window.matchMedia("(x)");
  function noop() {
    timer = requestAnimationFrame(noop);
  }
</script>

<span>{style.color} {found} {wide}</span>
