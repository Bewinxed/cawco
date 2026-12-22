/**
 * Whether the page still draws from what the server drew it from.
 *
 * Hydration keeps the server's page only where the first client render
 * draws the same data: where it draws other data, Svelte throws the
 * server's part away and builds its own in its place, silently (its if and
 * each blocks: "remove the server-rendered DOM and start over"). What the
 * server reads from this browser's copies (prefs.ts) can be behind what the
 * page keeps (another window's, one not yet sent, one too long to send),
 * and what only the page can ask (a media query) the server guessed.
 *
 * So until the first paint is up, the page draws the server's answers (the
 * layout's data), and only then its own: the Shell lets go a frame after it
 * mounts, and a part that differs moves to the page's answer as it moves
 * for any change. On the server it is never let go.
 *
 * A region the server drew as a root of its own (served-root) hydrates in
 * a task after the page's, and draws the server's answers too: it keeps the
 * page held (`keep`) until it has.
 */
import { SvelteSet } from "svelte/reactivity";

let released = $state(false);
/** The served regions that keep it held, each its own entry. */
const keeping = new SvelteSet<symbol>();
/**
 * Held, as one value: what reads it is woken when it changes, not each time
 * `released` or `keeping` moves under it. A served region's keep and release,
 * and the Shell's release while a region still keeps it, leave it held,
 * and each woke every list that draws from the server's answers
 * (kept.svelte.ts `drawnFrom`): Recent's rows were built twice over in the
 * task that hydrates a conversation's pane, 30 ms on a fleet of two
 * thousand sessions.
 */
const held = $derived(!released || keeping.size > 0);

export const firstRender = {
  /** Whether what is drawn is still the server's first paint. */
  get held(): boolean {
    return held;
  },
  /** The page's own answers from here on, once nothing keeps it held. Once, by the Shell. */
  release(): void {
    released = true;
  },
  /** Holds the server's answers until the returned call: a served region still to hydrate. */
  keep(): () => void {
    const region = Symbol("held");
    keeping.add(region);
    return () => {
      keeping.delete(region);
    };
  },
};
