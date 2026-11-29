/**
 * The dot clusters round an avatar's corners (B · Micro-glyph's corner
 * tracer, the owner's pick on artifact 5b3d81ce): every dot stands outside
 * the avatar on a rounded square concentric with it, so nothing covers the
 * face. Each corner's cluster fills dot by dot, holds, and hands a packet
 * through three dots mid-edge to the next corner. Ported from the preview's
 * generator (tracers.ts there: `clusterGeo`, `relayFrames`).
 */

export interface Dot {
  group: number;
  k: number;
  kind: "corner" | "relay";
  r: number;
  x: number;
  y: number;
}

export interface Cluster {
  box: number;
  dots: Dot[];
  nc: number;
  nr: number;
}

/**
 * The point at arc length `s` on a rounded square of side `side`, corner
 * radius `radius`, set `inset` in from its box, from the top-right corner's
 * arc midpoint clockwise; and the length of one side and its corner.
 */
function onRoundedSquare(
  side: number,
  radius: number,
  inset: number,
  s: number
) {
  const straight = side - 2 * radius;
  const arc = (Math.PI * radius) / 2;
  const segment = straight + arc;
  const perimeter = 4 * segment;
  const t =
    ((((s % perimeter) + perimeter) % perimeter) + straight + arc / 2) %
    perimeter;
  const edge = Math.floor(t / segment);
  const along = t - edge * segment;
  const centres: [number, number][] = [
    [inset + side - radius, inset + radius],
    [inset + side - radius, inset + side - radius],
    [inset + radius, inset + side - radius],
    [inset + radius, inset + radius],
  ];
  if (along < straight) {
    const points: [number, number][] = [
      [inset + radius + along, inset],
      [inset + side, inset + radius + along],
      [inset + side - radius - along, inset + side],
      [inset, inset + side - radius - along],
    ];
    const [x, y] = points[edge] ?? [0, 0];
    return { x, y, segment };
  }
  const start = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][edge] ?? 0;
  const angle = start + (along - straight) / radius;
  const [cx, cy] = centres[edge] ?? [0, 0];
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
    segment,
  };
}

/** Corner clusters of `nc` dots, and a relay of `nr` mid-edge, `pitch` apart along the ring. */
export function clusterGeo(
  av: number,
  avR: number,
  off: number,
  pitch: number,
  pad: number,
  dot: number,
  nc: number,
  nr: number
): Cluster {
  const side = av + 2 * off;
  const radius = avR + off;
  const box = side + 2 * pad;
  const { segment } = onRoundedSquare(side, radius, pad, 0);
  const dots: Dot[] = [];
  for (let c = 0; c < 4; c += 1) {
    const mid = c * segment;
    for (let k = 0; k < nc; k += 1) {
      const p = onRoundedSquare(
        side,
        radius,
        pad,
        mid + (k - (nc - 1) / 2) * pitch
      );
      dots.push({ x: p.x, y: p.y, r: dot / 2, group: c, k, kind: "corner" });
    }
    const edgeMid = mid + segment / 2;
    for (let k = 0; k < nr; k += 1) {
      const p = onRoundedSquare(
        side,
        radius,
        pad,
        edgeMid + (k - (nr - 1) / 2) * pitch
      );
      dots.push({
        x: p.x,
        y: p.y,
        r: (dot / 2) * 0.8,
        group: c,
        k,
        kind: "relay",
      });
    }
  }
  return { box, dots, nc, nr };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

interface Beat {
  c: number;
  k: number;
  phase: "fill" | "hold" | "relay";
}

/** A lap's beats: each corner fills dot by dot, holds, then relays along the edge after it. */
function beatsOf(g: Cluster): Beat[] {
  const beats: Beat[] = [];
  for (let c = 0; c < 4; c += 1) {
    for (let k = 0; k < g.nc; k += 1) {
      beats.push({ c, phase: "fill", k });
    }
    beats.push({ c, phase: "hold", k: 0 });
    for (let k = 0; k < g.nr; k += 1) {
      beats.push({ c, phase: "relay", k });
    }
  }
  return beats;
}

/** One beat on the levels: everything decays a step (a relay fast, a corner slow), then the beat lights its dots. */
function play(g: Cluster, level: number[], beat: Beat): void {
  const index = (kind: Dot["kind"], k: number) =>
    g.dots.findIndex((d) => d.kind === kind && d.group === beat.c && d.k === k);
  g.dots.forEach((d, j) => {
    level[j] = Math.max(
      0,
      round2((level[j] ?? 0) - (d.kind === "relay" ? 0.45 : 0.1))
    );
  });
  if (beat.phase === "fill") {
    for (let k = 0; k <= beat.k; k += 1) {
      const j = index("corner", k);
      level[j] = k === beat.k ? 1 : Math.max(level[j] ?? 0, 0.78);
    }
    return;
  }
  if (beat.phase === "hold") {
    for (let k = 0; k < g.nc; k += 1) {
      level[index("corner", k)] = 1;
    }
    return;
  }
  level[index("relay", beat.k)] = 1;
  if (beat.k > 0) {
    level[index("relay", beat.k - 1)] = 0.55;
  }
}

/**
 * The relay's frames: each corner's cluster fills dot by dot, holds, hands
 * a packet through the relay on the next edge, and fades as the next corner
 * takes it. Run twice and the second lap kept, so its first frame carries
 * the last lap's afterglow. 48ms a frame.
 */
export function relayFrames(g: Cluster): { d: number; levels: number[][] } {
  const beats = beatsOf(g);
  const level = new Array<number>(g.dots.length).fill(0);
  const out: number[][] = [];
  for (let lap = 0; lap < 2; lap += 1) {
    for (const beat of beats) {
      play(g, level, beat);
      if (lap === 1) {
        out.push([...level]);
      }
    }
  }
  return { levels: out, d: 48 };
}
