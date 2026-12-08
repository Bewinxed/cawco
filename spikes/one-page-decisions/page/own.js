/**
 * A story in its own page: the same shell and the project's sheet, the
 * story alone in the body, no card, no containment. The reference the one
 * page's option is compared with (`?s=<key>`).
 */
import "../../../apps/dashboard/src/app.css";
import { mount, tick } from "svelte";
import Live from "./Live.svelte";
import { isKey, storyFor } from "./shown";
import { storyOf } from "./story";

const query = new URLSearchParams(location.search);
const asked = query.get("s") ?? "desk";
/** `?f=<states file under src/lib>&story=<name>`: any story of the project's, alone. */
const files = import.meta.glob("/src/**/*.stories.ts");
const named = query.get("f");
const load = named ? files[`/src/lib/${named}`] : undefined;
// The faces the first paint sets its text in, loaded before it, as the project's own shell has them ready by its first layout (app.html).
await Promise.all(
  ["Geist Variable", "Geist Mono Variable", "Nunito Variable"].map((face) =>
    document.fonts.load(`1em "${face}"`)
  )
);
const story =
  (load && storyOf(await load(), query.get("story") ?? "")) ||
  (await storyFor(isKey(asked) ? asked : "desk"));
const threw = [];
addEventListener("error", (event) => threw.push(event.message));
window.__threw = threw;
await story.beforeEach();
const target = document.getElementById("page");
if (!target) {
  throw new Error("The page's shell has no #page.");
}
mount(Live, {
  target,
  props: {
    layers: story.layers,
    onfault: (error) => threw.push(String(error)),
  },
});
await tick();
await document.fonts.ready;
requestAnimationFrame(() => {
  window.__sized = [[0, performance.now()]];
});
