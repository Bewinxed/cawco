<script lang="ts">
  /**
   * The shell's cards over the page (bar-glass), one standing at a time:
   * Caw's panel on a phone, from his head; the machines, from the control
   * that asked for them (a phone keeps them in its sidebar, Shell); and Jump,
   * from the bar's search, the composer he was typing in, or the screen's
   * middle. Each is the kit's float round its contents (OpenedCard).
   */
  import { commonWords } from "@cawco/core/words/common";
  import { MediaQuery } from "svelte/reactivity";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { barGlass } from "./bar-glass.svelte";
  import FinderCard from "./find/FinderCard.svelte";
  import CawPanel from "./home/CawPanel.svelte";
  import { liveFeed } from "./home/caw-feed.svelte";
  import { liveAnswers } from "./home/chat-asks.svelte";
  import MachinesList from "./MachinesList.svelte";
  import { cawQuiet } from "./NeedsCaw.svelte";
  import OpenedCard from "./OpenedCard.svelte";

  const shut = () => barGlass.shut();
  const phone = new MediaQuery(PHONE_QUERY);
</script>

<svelte:window
  onkeydowncapture={() => {
    barGlass.byPointer = false;
  }}
  onpointerdowncapture={() => {
    barGlass.byPointer = true;
  }}
/>

<OpenedCard
  card="caw"
  dialog={{ bodyPad: "flush" }}
  label={commonWords.needsYou}
  popover={{ height: "available", pad: "none", width: "panel" }}
>
  <!-- Its rows run to the card's edges, each on the card's inset
       (`row-inset`), a notch clear of its top and foot. -->
  <div class="my-inside">
    <CawPanel
      answers={liveAnswers}
      feed={liveFeed}
      onchoose={shut}
      quiet={cawQuiet()}
    />
  </div>
</OpenedCard>

<OpenedCard
  card="machines"
  dialog={{ bodyPad: "flush" }}
  label="Machines"
  popover={{ height: "available", pad: "none", width: "wide" }}
>
  <div class="my-inside">
    <MachinesList edges />
  </div>
</OpenedCard>

<!-- One height wherever it opens, so the field holds still while what it
     finds comes and goes; a phone's sheet is as tall as a sheet goes. -->
<OpenedCard
  card="jump"
  dialog={{ body: "document", bodyPad: "flush", width: "form" }}
  label="Jump to"
  popover={{ gap: "none", height: "available", pad: "none", width: "finder" }}
  sheet={phone.current}
  titled={phone.current}
>
  <div class="flex h-120 min-h-0 flex-col max-phone:h-dvh">
    <FinderCard onclose={shut} phone={phone.current} />
  </div>
</OpenedCard>
