<script lang="ts" module>
  /**
   * The keys a hint draws as a symbol (ui/kbd keys.ts maps what a caller
   * writes to them): one family and one weight, drawn for a keycap. Solar
   * has a command and a backspace glyph but no shift, option, control,
   * return, escape or tab, so every one is drawn here to one grammar: a
   * 16-unit grid, a 1.5 stroke with round caps and joins, each standing
   * on the grid's 2-to-14 band (the shorter ones centred on it), so at
   * Kbd's size, the band at the cap height, its stroke is the words' stem
   * and its middle the capitals' middle.
   */
  export type KeySymbolName =
    | "command"
    | "shift"
    | "option"
    | "control"
    | "return"
    | "escape"
    | "delete"
    | "tab"
    | "up"
    | "down"
    | "left"
    | "right";

  const PATHS: Record<KeySymbolName, string> = {
    command:
      "M5.5 5.5h5v5h-5zM5.5 5.5H3.75A1.75 1.75 0 1 1 5.5 3.75zM10.5 5.5V3.75a1.75 1.75 0 1 1 1.75 1.75zM10.5 10.5h1.75a1.75 1.75 0 1 1-1.75 1.75zM5.5 10.5v1.75a1.75 1.75 0 1 1-1.75-1.75z",
    shift: "M8 2 2.5 8.25h3V14h5V8.25h3z",
    option: "M2 4h3.5l5 8H14M9.5 4H14",
    control: "M3 10.5 8 5.5l5 5",
    return: "M13 3v5.5a2 2 0 0 1-2 2H3M6.5 7 3 10.5 6.5 14",
    escape: "M8.5 3a5.5 5.5 0 1 1-5.5 5.5M6.5 6.5l-4-4M2.5 6V2.5H6",
    delete: "M14 3H6.5L2 8l4.5 5H14zM8.5 6l4 4m0-4-4 4",
    tab: "M2 8h10.5M9 4.5 12.5 8 9 11.5M14 3.5v9",
    up: "M8 14V2.5M3.5 7 8 2.5 12.5 7",
    down: "M8 2v11.5M3.5 9 8 13.5 12.5 9",
    left: "M14 8H2.5M7 3.5 2.5 8 7 12.5",
    right: "M2 8h11.5M9 3.5 13.5 8 9 12.5",
  };
</script>

<script lang="ts">
  import type { SVGAttributes } from "svelte/elements";

  let {
    symbol,
    ...rest
  }: SVGAttributes<SVGSVGElement> & { symbol: KeySymbolName } = $props();
</script>

<svg
  data-house-icon=""
  aria-hidden="true"
  fill="none"
  height="1.2em"
  viewBox="0 0 16 16"
  width="1.2em"
  xmlns="http://www.w3.org/2000/svg"
  {...rest}
>
  <path
    d={PATHS[symbol]}
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    stroke-width="1.5"
  />
</svg>
