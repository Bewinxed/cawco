<script lang="ts">
  /**
   * A piece of media drawn where a view outside its page shows it (a
   * design's direction in a reply's block or the composer's parked pick,
   * DirectionDrawing; a canvas or a live preview of a parked decision card,
   * parked/CardPiece): `children` draw it with the decision page's own
   * components, which read its media here (page.svelte.ts
   * `PreviewSource`), so it has the same frame, boot order (three at once,
   * the nearest the view first) and sizing as on every page. Its media are
   * what `follow` hears, its frame's whole address in their `embed`. Until
   * they are first heard its well says it is on its way, at the size it
   * will stand at; one that can't be drawn says why, with Try again. A
   * frame its origin turns away (no pass in this browser yet,
   * `cawco:locked`) has the browser enter that origin once, beside it
   * (preview/pass.ts `enterBeside`), and the piece loads again; turned away
   * twice, it says why.
   */
  import { isRecord } from "@cawco/core/is-record";
  import { PREVIEW_LOCKED_MESSAGE } from "@cawco/core/preview/routes";
  import type { EmbedShape } from "@cawco/core/stage";
  import { type Snippet, setContext } from "svelte";
  import { track } from "#lib/platform/track.js";
  import { theme } from "#lib/theme.svelte.js";
  import {
    type AnswerHeard,
    type MediaArtifact,
    PREVIEW_SOURCE,
    type PreviewSource,
    type ToldShape,
  } from "../decisions/host/page.svelte.js";
  import Well from "../decisions/host/Well.svelte";
  import type { PieceDrawn } from "../parked/card-media";
  import { enterBeside, turnedAwayWords } from "../preview/pass";
  import DirectionWell, { type DirectionDrawing } from "./DirectionWell.svelte";

  let {
    artifact,
    bare,
    name,
    size,
    fills = false,
    follow,
    onanswer,
    onstood,
    tell,
    children,
  }: {
    /** The id the piece names its artifact by. */
    artifact: string;
    /** It stands with no edge drawn round it (page.svelte.ts `PreviewSource`). */
    bare?: boolean | undefined;
    /** What it is called: its well is read by it. */
    name: string;
    /** The size it draws at, as the hub knows it: its well stands at it from the first paint, until its media are heard. */
    size?: EmbedShape | undefined;
    /** It takes its card's whole width (a screen that names none). */
    fills?: boolean | undefined;
    /** Follows its media: `heard` hears them as they stand and as they move; returns its stop. */
    follow: (heard: (drawn: PieceDrawn) => void) => () => void;
    /** Its story answered its design's pick, and whether the browser says the person pressed there; none where the pick takes no answer here. */
    onanswer?: AnswerHeard | undefined;
    /** Hears whether it stands drawn. */
    onstood?: ((drawn: boolean) => void) | undefined;
    /** The shape its frame said at rest, kept for the next view of it. */
    tell: (told: ToldShape) => void;
    /** Draws it, from its media. */
    children: Snippet<[MediaArtifact]>;
  } = $props();

  let drawn = $state.raw<PieceDrawn | null>(null);
  /** Try again's presses: each follows its media afresh. */
  let tries = $state(0);

  /** Its origin is being entered. */
  let entering = false;
  /** Each entry made: the piece loads again after it. */
  let entered = $state(0);
  /** Why it can't be drawn past its media: turned away twice, or no ticket given. */
  let refused = $state<string | null>(null);
  let turnedAway = 0;
  /** What holds it: only its own frame's words are heard, for several pieces may stand on one origin. */
  let held = $state<HTMLElement>();

  $effect(() => {
    track(tries);
    drawn = null;
    refused = null;
    turnedAway = 0;
    return follow((heard) => {
      drawn = heard;
    });
  });

  /** The origin its frame loads from, once heard. */
  const origin = $derived.by(() => {
    const embed = drawn && "media" in drawn ? drawn.media?.embed : undefined;
    return embed ? new URL(embed).origin : null;
  });

  // Its frame turned away by its origin: the browser enters it once, then the piece loads again.
  $effect(() => {
    const at = origin;
    if (!at) {
      return;
    }
    const heard = async (event: MessageEvent) => {
      if (
        event.origin !== at ||
        ![...(held?.querySelectorAll("iframe") ?? [])].some(
          (frame) => frame.contentWindow === event.source
        ) ||
        !isRecord(event.data) ||
        event.data.type !== PREVIEW_LOCKED_MESSAGE ||
        entering
      ) {
        return;
      }
      turnedAway += 1;
      if (turnedAway > 1) {
        refused = turnedAwayWords(at);
        return;
      }
      entering = true;
      refused = await enterBeside(at);
      entering = false;
      entered += 1;
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  });

  const source: PreviewSource = {
    get bare() {
      return bare;
    },
    get answered() {
      return onanswer;
    },
    media: (id) =>
      drawn && "media" in drawn && id === artifact ? drawn.media : undefined,
    picture: () => undefined,
    scheme: () => theme.resolved,
    get stood() {
      return onstood;
    },
    tellShape: (_id, told) => tell(told),
  };
  setContext(PREVIEW_SOURCE, source);

  /** Its well's state while it doesn't stand: why it can't be drawn, else on its way. */
  const waitOrFault = $derived.by((): DirectionDrawing => {
    const why = refused ?? (drawn && "problem" in drawn ? drawn.problem : null);
    return why === null ? { state: "loading" } : { state: "failed", why };
  });
</script>

{#if drawn && "media" in drawn && refused === null}
  <div bind:this={held} class="contents">
    {#key entered}
      {@render children(drawn.media)}
    {/key}
  </div>
{:else}
  <!-- On its way it stands at the size it will; why it can't be drawn is read at its tile's own width. -->
  <Well
    fills={fills && waitOrFault.state === "loading"}
    picture={waitOrFault.state === "loading"
      ? (size?.w ?? undefined)
      : undefined}
  >
    <DirectionWell
      drawing={waitOrFault}
      {name}
      onretry={() => {
        tries += 1;
      }}
      {size}
    />
  </Well>
{/if}
