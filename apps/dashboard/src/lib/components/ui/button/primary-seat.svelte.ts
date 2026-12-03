/**
 * A surface holds one primary button (DESIGN.md, Colour, focus and type:
 * "Coral is the act: one per view"). Most surfaces
 * draw theirs in one place, but a surface whose head carries its prominent
 * action can also show a panel's empty state, whose own way on is the
 * primary while it stands (DESIGN.md, Empty states). The surface provides
 * a seat (`provideSeat`); the empty claims it while it is mounted
 * (`claimSeat`), and the head reads `primaryLook()` for the role its
 * prominent action takes: the primary while the seat is free, the neutral
 * while the empty holds it.
 */
import { createContext } from "svelte";

/** Who holds the surface's one primary. */
class PrimarySeat {
  #claims = $state(0);

  /** An empty state on the surface holds the primary. */
  get taken(): boolean {
    return this.#claims > 0;
  }

  /** Holds the primary until the returned release runs. */
  claim(): () => void {
    this.#claims += 1;
    return () => {
      this.#claims -= 1;
    };
  }

  /** The look of the surface's own prominent action while this stands. */
  get look(): "primary" | "neutral" {
    return this.taken ? "neutral" : "primary";
  }
}

const [seatOf, setSeat, hasSeat] = createContext<PrimarySeat>();

/** Gives the surface its seat, for the components under it. */
export function provideSeat(): PrimarySeat {
  return setSeat(new PrimarySeat());
}

/** Holds the surface's primary while the calling component is mounted and `holds()` says so (no-op on a surface with no seat). */
export function claimSeat(holds: () => boolean): void {
  if (!hasSeat()) {
    return;
  }
  const seat = seatOf();
  $effect(() => (holds() ? seat.claim() : undefined));
}
