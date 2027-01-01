<script lang="ts">
  /**
   * A group's one composer as a root of its own, over its active
   * conversation (PaneLeaf): the server draws it from the binding its pane
   * lent (`ServedBindings`), and the group hydrates it on those nodes once
   * the hydrated pane lends it again, or mounts it for a binding lent later.
   *
   * Its box (DockBox) stands it over that conversation's page.
   *
   * A root of its own holds none of the pane's context, so it stands in the
   * lending conversation itself, as the pane does (SessionPane): a chip in a
   * card grown out of it (a question, the away note) opens its
   * artifact on that conversation's panel (session-here.ts) and stands its
   * task beside it (tasks/beside-here.ts). Without it a chip in the card
   * opened its artifact in the panel of the session that made it, which no
   * screen showed, and a tap on it on a phone opened nothing.
   */
  import type { Attachment } from "svelte/attachments";
  import RegionBoundary from "../RegionBoundary.svelte";
  import { provideSessionHere } from "../session-here";
  import { provideBeside } from "../tasks/beside-here";
  import Composer from "../transcript/Composer.svelte";
  import { composerFleet } from "../transcript/composer-fleet";
  import type { StackRow } from "../transcript/composer-stack.svelte";
  import type { ComposerBinding } from "./composer-dock.svelte";
  import DockBox from "./DockBox.svelte";

  const {
    lent,
    held,
    landing,
    stacks,
    showing,
    switchDir,
    stackSwipe,
  }: {
    /** The binding of the conversation it writes to, kept as last lent while it goes. */
    lent: ComposerBinding;
    /** The group's swipe is moving its panes. */
    held: boolean;
    /** The last switch's transcript motion (PaneLeaf `landing`). */
    landing: { done: Promise<void>; ms: () => number };
    /** What queues on each tab here, a pile each on the composer's stack. */
    stacks: StackRow[];
    /** The active tab. */
    showing: string;
    /** Which way the last switch went along the strip. */
    switchDir: number;
    /** The group's swipe, on the composer's stack, whose piles travel with their panes (gesture.svelte.ts `stack`). */
    stackSwipe: Attachment<HTMLElement>;
  } = $props();

  provideSessionHere(() => lent.session);
  provideBeside(() => lent.session);
</script>

<DockBox {lent}>
  <RegionBoundary face="composer" part="composer">
    <Composer
      fleet={composerFleet}
      agentName={lent.agentName}
      ask={lent.ask}
      busy={lent.busy}
      commands={lent.commands}
      draft={lent.draft}
      faultAgain={lent.faultAgain}
      find={lent.find}
      mentionsFrom={lent.mentionsFrom}
      onfoot={lent.onfoot}
      onmenu={lent.onmenu}
      onstop={lent.onstop}
      onsubmit={lent.onsubmit}
      paneVisible={lent.paneVisible}
      note={lent.note}
      placeholder={lent.placeholder}
      planRing={lent.planRing}
      recallOf={lent.recallOf}
      sendAgain={lent.sendAgain}
      sendError={lent.sendError}
      sending={lent.sending}
      suggest={lent.suggest}
      {held}
      {landing}
      {stackSwipe}
      {showing}
      {switchDir}
      {stacks}
    />
  </RegionBoundary>
</DockBox>
