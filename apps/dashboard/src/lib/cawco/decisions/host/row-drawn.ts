/** A row of drawings to pick between, as wide as its composer grows to hold it (theme.css `dock-widened`). */
export interface RowDrawn {
  /** How many stand side by side where there is room. */
  count: number;
  /** What holds each: a design's option card (`designs`), or a decision card's bare options, showing drawings (`card`) or pictures alone (`pictures`). */
  of: "designs" | "card" | "pictures";
  /** The widest's own width, px; 0 where one takes the whole row (a screen that names no width). */
  widest: number;
}
