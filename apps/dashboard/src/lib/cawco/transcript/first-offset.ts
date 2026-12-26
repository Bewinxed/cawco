/**
 * THE FIRST PAINT STANDS WHERE THE TRANSCRIPT WILL. A cold load's rows are
 * the server's, in the transcript's own scroller (Transcript `servedFirst`),
 * at its tail or at the reader's place. An engine opens a scroller at its
 * top, so a script of the page's own puts it there, twice, both before
 * anything is drawn: right behind the scroller's first box, before a row of
 * it is parsed, and once the foot has its measure (first-measure.ts); and
 * again as the scroller changes its height, until the list lands (a view that
 * gets shorter keeps its top, and the newest row went 92px under). The
 * rows stand in a box of the room's height (`first-room`), at its foot, so
 * one parsed later moves none before it.
 *
 * What the reader does before the page is live is kept for it on `window`:
 * whether they have touched the scroller, the fingers down on it, and where
 * it was last put, which says whether they have scrolled it.
 */

export interface FirstOffset {
  /** Where the scroller was last put, px. */
  at: number;
  /** The fingers down on it now. */
  fingers: number;
  /** Puts it at the tail, or the reader's place, unless the reader has moved it. */
  put: () => void;
  /** The list has landed: the scroller is the page's from here on. */
  release: () => void;
  /** The scroller itself. */
  scroller: HTMLElement;
  /** The page has taken it (`takeFirstOffset`). */
  taken: boolean;
  /** The reader has touched, wheeled, pressed or keyed in it. */
  theirs: boolean;
  /** What they did last was a finger's: its momentum may still move it. */
  touched: boolean;
}

/** The kept place's box says how far into its first row the view stands (`data-first-into`); with none, the tail. */
export const FIRST_OFFSET_HTML = `<script>(()=>{const r=document.currentScript.closest('[data-slot="tr"]');if(!r)return;const kinds=["touchstart","touchend","touchcancel","wheel","mousedown","keydown"];const hear=(e)=>{f.theirs=true;f.touched=!!e.touches;if(e.touches)f.fingers=e.touches.length};const f=window.cawcoFirstOffset={at:0,fingers:0,scroller:r,taken:false,theirs:false,touched:false,put(){if(f.theirs)return;const p=r.querySelector("[data-first-into]");r.scrollTop=p?p.offsetTop+Number(p.dataset.firstInto):r.scrollHeight;f.at=r.scrollTop},release(){f.put=()=>{};sizes.disconnect();for(const k of kinds)r.removeEventListener(k,hear)}};const sizes=new ResizeObserver(()=>f.put());sizes.observe(r);for(const k of kinds)r.addEventListener(k,hear,{passive:true});f.put()})()</script>`;

/** The first screen's offset of `scroller`, for the page to start from as it hydrates, once; none for a transcript the page made itself. */
export function takeFirstOffset(
  scroller: HTMLElement
): FirstOffset | undefined {
  const first = window.cawcoFirstOffset;
  if (first?.scroller !== scroller || first.taken) {
    return;
  }
  first.taken = true;
  return first;
}
