/**
 * `bun scripts/flexoki-dark-check.ts` (part of `bun run check`): the dark
 * scheme's Flexoki colours stay Flexoki's. The owner's rule: "Leave the dark tone of the Flexoki palette unchanged."
 *
 * The dashboard's functional hues are drawn from Flexoki's accent ramps
 * (theme.css: "Functional hues (Flexoki-derived)"). At night warning, success
 * and info each take a published Flexoki step, listed in {@link DARK}; error
 * sits on crimson on purpose and the neutrals are the house's warm ramp, so
 * neither is Flexoki's and neither is held here. Each listed token's dark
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

/** Flexoki 2.0's published steps that the dark scheme takes (css/flexoki.css, `--flexoki-<hue>-<step>`). */
const FLEXOKI = {
  "yellow-500": "#BE9207",
  "green-200": "#BEC97E",
  "green-500": "#768D21",
  "green-850": "#313D07",
  "blue-200": "#92BFDB",
  "blue-500": "#3171B2",
  "blue-850": "#133051",
} as const;
type Step = keyof typeof FLEXOKI;

/** Each theme token whose dark value is a Flexoki step, and that step. */
const DARK: Record<string, Step> = {
  "warning-9": "yellow-500",
  "success-3": "green-850",
  "success-9": "green-500",
  "success-11": "green-200",
  "info-3": "blue-850",
  "info-9": "blue-500",
  "info-11": "blue-200",
};

/** The largest ΔEOK that is still the same colour: the rounding of an oklch() written to theme.css's precision. */
// @limit measured: the seven tokens' rounding came to 0.00015–0.00055 on 2026-11-30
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
const caught = moved(planted("info-9"));
if (clean.length > 0 || caught.length !== 1) {
  console.error(
    `flexoki dark: the planted themes read wrong (every step held: ${clean.length} moved, want 0; info-9 moved: ${caught.length} moved, want 1):\n${[...clean, ...caught].map((line) => `  ${line}`).join("\n")}`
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
