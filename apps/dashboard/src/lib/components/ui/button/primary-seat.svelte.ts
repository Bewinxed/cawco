/**
 * A surface holds one primary button (DESIGN.md, Colour, focus and type:
 * "one `primary` button per surface, on the act the surface is for"; the
 * decisions ledger, C5). The primary is claimed, never written as a look:
 * `claimPrimary()` gives a branded claim, the only thing that makes a
 * Button draw the primary (`<Button seat={primary}>`), so a primary drawn
 * without one is a type error. A surface gives its seat (`provideSeat`:
 * the page, a pane, each layer that opens over them, each board specimen);
 * a Button holding a claim takes its place on the nearest seat above it
 * while it is mounted, and in development a second primary standing on one
 * seat at once throws, naming both, which no type can see.
 *
 * A claim that yields (`claimPrimary({ yields: true })`) steps down for any
 * other primary on its surface: it is the neutral while a claim that does
 * not yield stands there (a section head's action beside a panel's empty
 * state, whose own way on is the primary while it stands: DESIGN.md, Empty
 * states), and of several that yield, the first to stand draws the primary
 * and the rest the neutral until it goes (a list whose rows each carry the
 * same act: its first row's is the surface's).
 */
import { createContext, untrack } from "svelte";

declare const claimed: unique symbol;

/** A claim on its surface's one primary, made only by {@link claimPrimary}. */
export interface PrimaryClaim {
  /** It is the neutral while a claim that does not yield holds its seat. */
  readonly yields: boolean;
  readonly [claimed]: true;
}

/** Claims the primary for the acts that pass it (`<Button seat={primary}>`). */
export function claimPrimary(options: { yields?: boolean } = {}): PrimaryClaim {
  return { yields: options.yields ?? false } as PrimaryClaim;
}

/** A Button standing on a seat with a claim. */
interface Holder {
  claim: PrimaryClaim;
  /** What it says, for the throw that names it. */
  words: () => string;
}

/** Who holds a surface's one primary. */
class PrimarySeat {
  /** Raw, so each holder stands as itself (a deep `$state` would proxy it, and `draws` compares by identity); replaced whole as one comes or goes. */
  #holders = $state.raw<Holder[]>([]);

  /** Whether the Button standing here as `holder` draws the primary. */
  draws(holder: Holder): boolean {
    return this.#drawsAmong(this.#holders, holder);
  }

  /** Whether `holder` draws the primary among `holders`. */
  #drawsAmong(holders: readonly Holder[], holder: Holder): boolean {
    if (!holder.claim.yields) {
      return true;
    }
    return (
      !holders.some((one) => !one.claim.yields) &&
      holders.find((one) => one.claim.yields) === holder
    );
  }

  /**
   * Stands `holder` on the seat until the returned release runs. Read
   * untracked, so a Button's effect that holds does not rerun as others
   * come and go.
   */
  hold(holder: Holder): () => void {
    return untrack(() => this.#stand(holder));
  }

  /**
   * The check runs on the holders it would make, and they are written only
   * once it passes: written first, a holder that threw never got its
   * release (the throw is its Button's effect's, which so returned none),
   * so it stood on the seat for good, every later primary there threw too,
   * and a fault face's Try again, mounted by the boundary that caught each
   * throw, stood up and threw again, one holder more each time, till the
   * page ran out of memory (the sidebar's story, 2026-12-12: 3.3 GB in 2s,
   * two failed panes' Try again on SessionSurface's seat).
   */
  #stand(holder: Holder): () => void {
    const holders = [...this.#holders, holder];
    if (import.meta.env.DEV) {
      const drawn = holders.filter((one) => this.#drawsAmong(holders, one));
      if (drawn.length > 1) {
        const names = drawn.map((one) => `"${one.words()}"`).join(" and ");
        throw new Error(
          `Two primaries on one surface: ${names}. A surface holds one primary, on the act it is for (DESIGN.md, Colour, focus and type); every other act is the neutral, or the surface that holds it gives its own seat (provideSeat).`
        );
      }
    }
    this.#holders = holders;
    return () => {
      this.#holders = this.#holders.filter((one) => one !== holder);
    };
  }
}

const [seatOf, setSeat, hasSeat] = createContext<PrimarySeat>();

/** Gives the calling component's surface its seat, for the Buttons under it. */
export function provideSeat(): PrimarySeat {
  return setSeat(new PrimarySeat());
}

/** The seat of the surface the calling component stands on, if any gives one. */
export function seatHere(): PrimarySeat | undefined {
  return hasSeat() ? seatOf() : undefined;
}
