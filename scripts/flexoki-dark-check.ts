/**
 * `bun scripts/flexoki-dark-check.ts` (part of `bun run check`): the dark
 * scheme's Flexoki colours stay Flexoki's. The owner's rule: "Leave the dark tone of the Flexoki palette unchanged."
 *
 * By night the dashboard's neutral roles stand on Flexoki's dark base as it
 * ships (theme.css's palette: "by night they are Flexoki's dark base as it
 * ships"): the page, its second ground and the three text inks each take a
 * published Flexoki step, listed in {@link DARK}. The hues are Flexoki's
 * moved just past what 4.5:1 text needs, and the ui steps are the base at a
 * share, so neither is held here. Each listed token's dark
 * value, as the cascade resolves it (lib/theme-tokens.ts), must equal its
 * step's published colour at the precision theme.css writes oklch (0.1% L,
 * 0.001 C, 0.1° h): a ΔEOK under {@link SAME}, where one just-noticeable
 * step is about 0.02.
 *
 * The published values are Flexoki 2.0's (kepano/flexoki `css/flexoki.css`
 * at commit 8d723bac4a9ac46adfdf99d42155286977aac72a,
 * https://github.com/kepano/flexoki/blob/8d723bac4a9ac46adfdf99d42155286977aac72a/css/flexoki.css),
 * copied into {@link FLEXOKI}. Before it reads the theme, the check judges a
 * planted theme that holds every step and one with a step moved, and stops
 * unless it passes the first and fails the second. Prints each token that
 * moved; exits 1 on any.
 */
import Color from "colorjs.io";
import { THEME_PATH, themeEvaluator } from "./lib/theme-tokens";

/** Flexoki 2.0's published base steps that the dark scheme takes (css/flexoki.css, `--flexoki-black` and `--flexoki-<step>`). */
const FLEXOKI = {
  black: "#100F0F",
  "950": "#1C1B1A",
  "700": "#575653",
  "300": "#B7B5AC",
  "200": "#CECDC3",
} as const;
type Step = keyof typeof FLEXOKI;

/** Each theme token whose dark value is a Flexoki step, and that step. */
const DARK: Record<string, Step> = {
  bg: "black",
  "bg-2": "950",
  "tx-3": "700",
  "tx-2": "300",
  tx: "200",
};

/** The largest ΔEOK that is still the same colour: the rounding of an oklch() written to theme.css's precision. */
const SAME = 0.001;

/** Each token whose dark value is not its Flexoki step, with what it is. */
const moved = (themeText?: string): string[] => {
  const ev = themeEvaluator(themeText);
  const out: string[] = [];
  for (const [token, step] of Object.entries(DARK)) {
    const want = new Color(FLEXOKI[step]);
    let have: Color;
    try {
      have = ev.colourOf(`color.${token}`, "dark", token);
    } catch (error) {
      out.push(`--color-${token}: ${String(error)}`);
      continue;
    }
    const delta = have.deltaE(want, "OK");
    if (delta >= SAME) {
      out.push(
        `--color-${token}: at night ${have.to("oklch").toString({ precision: 4 })}, not Flexoki's ${step} ${FLEXOKI[step]} (ΔEOK ${delta.toFixed(4)})`
      );
    }
  }
  return out;
};

/** A theme holding every step at night, with `token` moved when one is named. */
const planted = (shifted?: string): string =>
  `@theme static {\n${Object.entries(DARK)
    .map(
      ([token, step]) =>
        `  --color-${token}: light-dark(#ffffff, ${token === shifted ? "oklch(50% 0.1 200)" : FLEXOKI[step]});`
    )
    .join("\n")}\n}\n`;

const clean = moved(planted());
const caught = moved(planted("bg-2"));
if (clean.length > 0 || caught.length !== 1) {
  console.error(
    `flexoki dark: the planted themes read wrong (every step held: ${clean.length} moved, want 0; bg-2 moved: ${caught.length} moved, want 1):\n${[...clean, ...caught].map((line) => `  ${line}`).join("\n")}`
  );
  process.exit(2);
}

const found = moved();
if (found.length > 0) {
  console.error(
    `Leave the dark tone of the Flexoki palette unchanged: in ${THEME_PATH}, each of these takes its Flexoki step at night (scripts/flexoki-dark-check.ts):\n${found.map((line) => `  ${line}`).join("\n")}`
  );
  process.exit(1);
}
console.log(
  `flexoki dark: the ${Object.keys(DARK).length} Flexoki tokens hold Flexoki's published steps at night`
);
