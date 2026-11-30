<script lang="ts" module>
  /**
   * The isometric stage every picture shares: a slab standing in 30°
   * isometric projection with the bitmap's 12 × 12 grid on its face, each
   * lit dot standing out of it as a block as deep as its lit level, and a
   * strip of floor dots before it, where `beside` stands. It is fitted to the
   * 192 × 128 box from its left edge, so the picture starts on the words'
   * edge.
   */
  type Point = readonly [number, number, number];

  const COS = Math.cos(Math.PI / 6);
  const SIN = 0.5;
  const GRID = 12;
  /** The slab, in cells: the grid with half a cell of rim, a cell and a half deep. */
  const SLAB = { x: GRID + 1, y: 1.5, z: GRID + 1 } as const;
  /** A dot's square, as a share of its cell. */
  const DOT = 0.75;
  /** How far a dot lit full stands out of the face, in cells; a dimmer one as its level. */
  const RISE = 0.5;
  /** The floor's cells: two rows before the slab, and eight across its side, where `beside` stands. */
  const FLOOR = { front: 2, side: 8 } as const;
  /** Where `beside` stands, past the slab's side, clear of its face, and its box's side. */
  const CAW_AT: Point = [SLAB.x + 5.5, 0.5, 0];
  const CAW = 72;
  /** His feet in his still's box, as a share of its side down from the top. */
  const CAW_FEET = 0.92;
  const BOX = { w: 192, h: 128 } as const;

  const flat = ([x, y, z]: Point): [number, number] => [
    (x - y) * COS,
    (x + y) * SIN - z,
  ];

  /** The floor's rows before the slab: whole cells from its face. */
  const FRONT_END = Math.ceil(SLAB.y) + FLOOR.front;
  const SIDE_END = SLAB.x + FLOOR.side;
  const reach = [
    flat([0, FRONT_END, 0]),
    flat([SLAB.x, FRONT_END, 0]),
    flat([SIDE_END, FLOOR.front, 0]),
    flat([0, 0, SLAB.z]),
  ];
  const left = Math.min(...reach.map(([x]) => x));
  const top = Math.min(...reach.map(([, y]) => y));
  const bottom = Math.max(...reach.map(([, y]) => y));
  const SCALE = BOX.h / (bottom - top);
  const DOWN = -top * SCALE;

  /** A point of the stage on the box, in its pixels. */
  function at(point: Point): [number, number] {
    const [x, y] = flat(point);
    return [(x - left) * SCALE, y * SCALE + DOWN];
  }

  /** A polygon's points attribute. */
  const points = (list: Point[]) =>
    list
      .map(at)
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ");

  const inset = (1 - DOT) / 2;
  const { x: X, y: Y, z: Z } = SLAB;

  const SLAB_FACES = {
    front: points([
      [0, Y, 0],
      [X, Y, 0],
      [X, Y, Z],
      [0, Y, Z],
    ]),
    side: points([
      [X, 0, 0],
      [X, Y, 0],
      [X, Y, Z],
      [X, 0, Z],
    ]),
    top: points([
      [0, 0, Z],
      [X, 0, Z],
      [X, Y, Z],
      [0, Y, Z],
    ]),
  };

  /* The floor's dots: the rows before the slab, and the ground past its side. */
  const FLOOR_DOTS = Array.from(
    { length: SIDE_END * FRONT_END },
    (_, n) => [n % SIDE_END, Math.floor(n / SIDE_END)] as const
  )
    .filter(([x, y]) => (x < X ? y >= Y : y < FLOOR.front))
    .map(([x, y]) =>
      points([
        [x + inset, y + inset, 0],
        [x + inset + DOT, y + inset, 0],
        [x + inset + DOT, y + inset + DOT, 0],
        [x + inset, y + inset + DOT, 0],
      ])
    );

  /** A dot on the slab's face, standing `out` cells out of it: its three faces seen. */
  function block(col: number, row: number, out: number) {
    const x0 = 0.5 + col + inset;
    const x1 = x0 + DOT;
    const z1 = Z - 0.5 - row - inset;
    const z0 = z1 - DOT;
    const y1 = Y + out;
    return {
      front: points([
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ]),
      side: points([
        [x1, Y, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, Y, z1],
      ]),
      top: points([
        [x0, Y, z1],
        [x1, Y, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ]),
    };
  }

  const [feetX, feetY] = at(CAW_AT);
  const CAW_BOX = { x: feetX - CAW / 2, y: feetY - CAW * CAW_FEET };
</script>

<script lang="ts">
  /**
   * An empty state's picture drawn isometric: its bitmap on the face of a
   * slab (the dot-matrix language's squares on a standing panel), each lit
   * dot a block standing out of it as deep as its level, its front in the
   * muted ink at that level or in coral, the unlit ones squares on
   * the face at the ink's `--dot-off`; the slab's faces in the art roles,
   * so it is lit from above in both schemes. What it is given (`beside`)
   * stands on the dotted floor beside it, in a box of side CAW.
   */
  import type { Snippet } from "svelte";
  import { dotsOf } from "../dots";

  let {
    rows,
    beside,
  }: {
    /** Its picture, one string a row (dots.ts). */
    rows: readonly string[];
    /** What stands at its foot (on a CawCo screen, Caw's still), given its box's side in px. */
    beside?: Snippet<[number]>;
  } = $props();

  /* Top row first, each row from the left, so a nearer block stands over a farther one. */
  const dots = $derived(
    dotsOf(rows).map((dot) => ({
      ...dot,
      ...block(dot.col, dot.row, dot.level * RISE),
    }))
  );
</script>

<svg
  aria-hidden="true"
  class="size-full text-tx-2"
  viewBox="0 0 {BOX.w} {BOX.h}"
>
  <g class="fill-current [fill-opacity:var(--dot-off)]">
    {#each FLOOR_DOTS as dot, n (n)}
      <polygon points={dot} />
    {/each}
  </g>
  <polygon class="fill-art-face" points={SLAB_FACES.front} />
  <polygon class="fill-art-side" points={SLAB_FACES.side} />
  <polygon class="fill-art-lit" points={SLAB_FACES.top} />
  {#each dots as dot (`${dot.col}-${dot.row}`)}
    {#if dot.level === 0}
      <polygon
        class="fill-current [fill-opacity:var(--dot-off)]"
        points={dot.front}
      />
    {:else}
      <polygon class="fill-art-lit" points={dot.top} />
      <polygon
        class={dot.coral ? "fill-accent" : "fill-art-side"}
        points={dot.side}
      />
      <polygon class="fill-art-face" points={dot.front} />
      <polygon
        class={dot.coral ? "fill-accent" : "fill-current"}
        fill-opacity={dot.level}
        points={dot.front}
      />
    {/if}
  {/each}
  {#if beside}
    <foreignObject height={CAW} width={CAW} x={CAW_BOX.x} y={CAW_BOX.y}>
      {@render beside(CAW)}
    </foreignObject>
  {/if}
</svg>
