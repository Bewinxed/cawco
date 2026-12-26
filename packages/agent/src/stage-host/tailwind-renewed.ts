/**
 * Tailwind 4's Vite plugin made to fail a sheet for as long as it is broken.
 *
 * It keeps a compiler for each sheet, and makes it again when a file the
 * sheet is made of has another modification time than it last saw. A compile
 * that fails (@tailwindcss/vite 4.3.5 `Root.generate`) leaves the compiler
 * of before in place with the new times already noted, so the next ask for
 * the sheet finds nothing to make again and is answered with the old CSS, as
 * if it compiled. On a stage the first ask is the walk of a page's graph,
 * and the page's own was the second: a broken sheet said nothing, and every
 * design was drawn on the one before it.
 *
 * So once a compile fails, the plugin's sheets are made by a new copy of it,
 * which holds no compiler: it fails again until the sheet is mended.
 */

const PACKAGE = "@tailwindcss/vite";
/** The plugin of the package's that makes a dev server's sheets. */
const MAKER = "@tailwindcss/vite:generate:serve";

type Make = (this: unknown, code: string, id: string) => Promise<unknown>;

/** A plugin Vite resolved, as far as this reads it. */
interface Resolved {
  configResolved?: (config: object) => unknown;
  name: string;
  transform?: { handler: Make };
}

/** `find`: where the project's own copy of a package is imported from. */
export const tailwindRenewed = (find: (name: string) => { href: string }) => ({
  name: "cawco:stage-tailwind-renewed",
  configResolved(config: { plugins: readonly Resolved[] }) {
    const transform = config.plugins.find(
      (one) => one.name === MAKER
    )?.transform;
    if (!transform) {
      return;
    }
    /** What a copy of the plugin that has made nothing yet makes a sheet by. */
    const renewed = async (): Promise<Make> => {
      const made: { default: () => Resolved[] } = await import(
        find(PACKAGE).href
      );
      const plugins = made.default();
      for (const plugin of plugins) {
        await plugin.configResolved?.(config);
      }
      const maker = plugins.find((one) => one.name === MAKER)?.transform;
      if (!maker) {
        throw new Error(`${PACKAGE} has no plugin named ${MAKER}.`);
      }
      return maker.handler;
    };
    let make = Promise.resolve(transform.handler);
    transform.handler = async function handler(code, id) {
      const now = make;
      try {
        return await (await now).call(this, code, id);
      } catch (error) {
        // One new copy for every sheet that failed on this one.
        if (make === now) {
          make = renewed();
          make.catch(() => undefined);
        }
        throw error;
      }
    };
  },
});
