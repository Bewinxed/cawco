<script lang="ts">
  /** The question on its window's page (dashboard passkey-window/AskWindow), from the press to the site. */
  import AskWindow from "@cawco/dashboard/passkey-window/AskWindow.svelte";
  import "@cawco/dashboard/passkey-window/window.css";
  import type { Question } from "../../lib/question";

  let { question, yes }: { question: Question; yes: () => Promise<void> } =
    $props();

  let going = $state(false);
</script>

<AskWindow
  address={new URL(question.address).host}
  asker={question.asker}
  creates={question.creates}
  first={question.first}
  {going}
  onno={() => window.close()}
  onyes={() => {
    going = true;
    yes();
  }}
  site={new URL(question.origin).host}
/>
