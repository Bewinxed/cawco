/**
 * unplugin-icons' compiler for the house (its `compiler` option's custom
 * form, `{ compiler, extension }`): each icon a Svelte 5 component, as its
 * own Svelte compiler makes one (24.0.0, src/core/compilers/svelte.ts),
 * and each of Solar's duotone cuts (`-bold-duotone`, `-line-duotone`) one
 * component holding that cut and its linear twin, drawn by where it stands
 * (cut.ts): the linear cut inside a bar's items, the duotone
 * everywhere else. The twin is Solar's own `-linear` icon of the same
 * name, read from @iconify-json/solar; an icon Solar ships no linear cut of
 * fails the build here, by name.
 *
 * Every build that makes the house's icons uses it (the dashboard's
 * vite.config.ts and its optimizer, the decision host, the preview
 * builds).
 */
import { createRequire } from "node:module";
// By the package's own name: the dashboard's vite.config.ts loads this
// file in Node, which resolves no extensionless path.
import { ICON_CUT_KEY_NAME } from "@cawco/icons/cut-key";
import type { IconifyJSON } from "@iconify/types";

const DUOTONE = /^(?<base>.+)-(?:bold|line)-duotone$/u;

/** The `-linear` twin of a Solar duotone icon's name; undefined for any other icon. */
function linearTwin(collection: string, icon: string): string | undefined {
  const base =
    collection === "solar" ? DUOTONE.exec(icon)?.groups?.base : undefined;
  return base === undefined ? undefined : `${base}-linear`;
}

let solar: IconifyJSON | undefined;

/** Solar's set, read once, on the first icon that needs a twin. */
function solarSet(): IconifyJSON {
  if (!solar) {
    const set: IconifyJSON = createRequire(import.meta.url)(
      "@iconify-json/solar/icons.json"
    );
    solar = set;
  }
  return solar;
}

/**
 * The body of one of Solar's icons, by name, an alias followed to its
 * icon. Every Solar icon is drawn on the set's 24px square, so a twin's
 * body goes in its duotone's `<svg>` as it stands; an icon or alias that
 * moves or turns its parent fails, as it would be drawn wrong.
 */
function solarBody(name: string): string {
  const set = solarSet();
  let at = name;
  for (let hops = 0; hops < 8; hops += 1) {
    const icon = set.icons[at];
    if (icon) {
      if (
        icon.width ||
        icon.height ||
        icon.left ||
        icon.top ||
        icon.rotate ||
        icon.hFlip ||
        icon.vFlip
      ) {
        throw new Error(
          `Solar's ${name} is not drawn on the set's square as it stands`
        );
      }
      return icon.body;
    }
    const alias = set.aliases?.[at];
    if (!alias) {
      break;
    }
    if (
      alias.rotate ||
      alias.hFlip ||
      alias.vFlip ||
      alias.width ||
      alias.height
    ) {
      throw new Error(
        `Solar's ${name} is an alias that turns or moves its icon`
      );
    }
    at = alias.parent;
  }
  throw new Error(
    `Solar ships no ${name}, the linear twin a bar's items draw: name an icon in packages/icons whose linear cut Solar ships`
  );
}

/**
 * An icon's SVG source as a Svelte 5 component, its linear twin beside a
 * Solar duotone's, marked as an icon (`data-house-icon`).
 */
export function placedIconComponent(
  svg: string,
  collection: string,
  icon: string
): string {
  const open = svg.indexOf(">", svg.indexOf("<svg "));
  const close = svg.lastIndexOf("</svg");
  // `data-house-icon`: an icon given no size draws at its words' icon step
  // (the dashboard's design.css), never the 1.2em unplugin-icons sets.
  const head = `${svg.slice(0, open)} data-house-icon="" {...p}>`;
  const body = svg.slice(open + 1, close);
  const twin = linearTwin(collection, icon);
  if (twin === undefined) {
    return `<script>const{...p}=$props()</script>${head}${body}</svg>`;
  }
  return `<script>import{getContext}from"svelte";const{...p}=$props();const cut=getContext(Symbol.for("${ICON_CUT_KEY_NAME}"))</script>${head}{#if cut?.()==="linear"}${solarBody(twin)}{:else}${body}{/if}</svg>`;
}

/** The compiler option of unplugin-icons' Vite and Rolldown plugins. */
export const placedIcons = {
  compiler: placedIconComponent,
  extension: "svelte",
};
