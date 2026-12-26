/**
 * A story's `play` that presses its way to what the story shows: each
 * element once the page has drawn it, brought on screen first, as a person
 * scrolls to it on a phone. A frame is read when its play ends, so it stands
 * on what the last press leaves showing.
 */
import { bringIntoView } from "@cawco/core/bring-into-view";

/** What the canvas hands a play, as much of it as a press takes. */
interface Play {
  canvas: { querySelectorAll: (selector: string) => Element[] };
  userEvent: {
    click: (element: Element) => Promise<void>;
    wait: (ms: number) => Promise<void>;
  };
}

/** Longer than a view swap, a sheet or a popover takes to settle. */
const SETTLED_MS = 700;
/** How often an element is looked for while the page reads what draws it, and how many times. */
const LOOK_MS = 100;
const LOOKS = 30;

/** Presses each of `selectors` in turn. */
export const presses =
  (...selectors: string[]) =>
  async ({ canvas, userEvent }: Play): Promise<void> => {
    const drawn = async (selector: string): Promise<Element> => {
      for (let look = 0; look < LOOKS; look += 1) {
        const found = canvas
          .querySelectorAll(selector)
          .find((one) => one.checkVisibility());
        if (found) {
          return found;
        }
        await userEvent.wait(LOOK_MS);
      }
      throw new Error(`no ${selector} on the page`);
    };
    for (const selector of selectors) {
      const pressed = await drawn(selector);
      bringIntoView(pressed);
      await userEvent.click(pressed);
      await userEvent.wait(SETTLED_MS);
    }
  };
