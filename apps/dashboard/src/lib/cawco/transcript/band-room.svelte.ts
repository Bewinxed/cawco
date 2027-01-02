/**
 * THE FIRST LINES CAN BE SCROLLED CLEAR OF THE HUB'S BAND. The band stands
 * over the top of the page (HubBand.svelte), over a conversation's first
 * lines when the view is at its start. So the strip before the list keeps
 * the band's height as room while it stands (`height`, design.css
 * `clears-head`), as it keeps a floating bar's.
 *
 * No row moves for it: the strip's change is taken up by the scroll, at the
 * tail and anywhere above it (OlderPages `keepPlace`), and a conversation
 * shorter than its view is given the range to scroll by it (design.css
 * `reaches-past-band`). Once the band goes, the room a reader has scrolled into
 * stays under them, and is given back as they come to rest further down.
 */
import { untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { track } from "#lib/platform/track.js";
import { hubBand } from "../hub-band.svelte";

export interface BandRoomHost {
  readonly pin: {
    readonly atBottom: boolean;
    readonly restsAway: number;
    readonly scroller: HTMLElement | undefined;
  };
}

export class BandRoom {
  /** How far down the scroller's view the first row starts at the least, px; 0 with no band. */
  height = $state(0);
  /** How far the band reaches into the scroller's view, px; 0 with no band, or one over another pane. */
  #reach = $state(0);

  constructor(host: BandRoomHost) {
    $effect(() => {
      const { foot } = hubBand;
      const { scroller } = host.pin;
      if (foot === null || !scroller) {
        this.#reach = 0;
        return;
      }
      let reach = 0;
      const sized = frameObserver(
        () => {
          this.#reach = reach;
        },
        {
          read: () => {
            reach = Math.max(0, foot - scroller.getBoundingClientRect().top);
          },
        }
      );
      sized.observe(scroller);
      return () => sized.disconnect();
    });

    $effect(() => {
      track(host.pin.restsAway, host.pin.atBottom);
      const reach = this.#reach;
      untrack(() => {
        // A strip of no room has none to give, and its scroll is not read:
        // read as a pane is built, it lays the new transcript out in the
        // middle of the build, which lays it out again as it goes on (127ms
        // at 4x CPU, a conversation's first open on a phone).
        const held = this.height;
        const past = held > 0 ? held - (host.pin.scroller?.scrollTop ?? 0) : 0;
        this.height = Math.max(reach, past, 0);
      });
    });
  }
}
