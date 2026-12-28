/**
 * CawCo's browser extension: a passkey on the person's own computer, asked
 * for by a CawCo dashboard they connected (core passkey-extension.ts).
 *
 * It asks for no site at install. Each site is asked for as the person answers
 * for it, and given back as its window closes (lib/site-window.ts).
 */
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PASSKEY_EXTENSION_ID,
  PASSKEY_EXTENSION_KEY,
} from "@cawco/core/passkey-extension";
import { FACES_DIR, writeHouseFaces } from "@cawco/dashboard/house-faces";
import { themeNamesImports } from "@cawco/dashboard/vite/theme-names";
import { placedIcons } from "@cawco/icons/compiler";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "wxt";

/** The id a browser makes of the manifest's key (crx_file::id_util). */
const idOf = (key: string): string =>
  [
    ...createHash("sha256")
      .update(Buffer.from(key, "base64"))
      .digest("hex")
      .slice(0, PASSKEY_EXTENSION_ID.length),
  ]
    .map((digit) =>
      String.fromCharCode("a".charCodeAt(0) + Number.parseInt(digit, 16))
    )
    .join("");
if (idOf(PASSKEY_EXTENSION_KEY) !== PASSKEY_EXTENSION_ID) {
  throw new Error(
    `core passkey-extension.ts: its key makes the id ${idOf(PASSKEY_EXTENSION_KEY)}, not the ${PASSKEY_EXTENSION_ID} the dashboard looks for`
  );
}

/** The house faces' pieces that hold every address and word of the windows, which the cover's sheet carries: on a site's page it can fetch none. */
const carried = new Set(
  (await writeHouseFaces()).flatMap(({ cut, name }) =>
    cut === "first" ? [`${FACES_DIR}/${name}`] : []
  )
);

export default defineConfig({
  manifest: ({ mode }) => ({
    name: "CawCo",
    description:
      "Use or save a passkey on this computer when your CawCo agent needs one.",
    // The store signs with a key of its own and takes no package that names one (STORE.md).
    ...(mode === "store" ? {} : { key: PASSKEY_EXTENSION_KEY }),
    // PublicKeyCredential.parseRequestOptionsFromJSON and parseCreationOptionsFromJSON.
    minimum_chrome_version: "129",
    permissions: [
      "declarativeNetRequestWithHostAccess",
      "scripting",
      "storage",
    ],
    optional_host_permissions: ["https://*/*"],
    web_accessible_resources: [
      {
        resources: ["link.html"],
        matches: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
      },
    ],
    icons: {
      "16": "icon-16.png",
      "32": "icon-32.png",
      "48": "icon-48.png",
      "128": "icon-128.png",
    },
  }),
  vite: () => ({
    resolve: {
      alias: {
        // SvelteKit's, which the kit reads; the decision host stands in for it the same way.
        "$app/env": "@cawco/dashboard/app-env",
      },
    },
    plugins: [
      themeNamesImports(),
      tailwindcss(),
      // The icon sets are the dashboard's, whose components draw them.
      Icons({
        collectionsNodeResolvePath: dirname(
          fileURLToPath(import.meta.resolve("@cawco/dashboard/package.json"))
        ),
        compiler: placedIcons,
      }),
      svelte(),
    ],
    build: { assetsInlineLimit: (file: string) => carried.has(file) },
  }),
});
