import { heldFetch } from "#lib/platform/leaving.js";
/**
 * Caw's wave, on a worker, so the page's main thread does no drawing for it:
 * the worker cuts the wave's strip of square drawings into PNG data URLs
 * (`OffscreenCanvas.convertToBlob`) and keeps the beat, posting a drawing
 * each time the time gone by moves on to the next. The page only sets the
 * icon's href to what it is sent.
 *
 * The beat is a worker's because a tab's icon is looked at while its tab is
 * in the background, where a page's own timers slow down and
 * `requestAnimationFrame` stops (css-tricks.com/the-making-of-an-animated-
 * favicon: "setInterval/setTimeout slows and stops because inactive tab"); a
 * worker's do not. Each beat shows the drawing the time gone by asks for, so
 * Caw keeps his pace however late a beat lands (same page: "detect how much
 * time has actually passed between each frame"), and a beat on the drawing
 * already shown posts nothing. It lives only while Caw is moving; a failure
 * is reported to the page as the worker's `error` event.
 */

/** What the page asks: the strip's absolute URL, and drawings a second. */
export interface WaveAsk {
  pace: number;
  strip: string;
}

addEventListener(
  "message",
  (event: MessageEvent<WaveAsk>) => {
    wave(event.data).catch(reportError);
  },
  { once: true }
);

async function wave({ strip, pace }: WaveAsk) {
  const answer = await heldFetch(strip);
  if (!answer.ok) {
    throw new Error(`The wave's strip answered ${answer.status}`);
  }
  const sheet = await createImageBitmap(await answer.blob());
  const side = sheet.height;
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("The tab icon has no 2D canvas");
  }
  const drawings: string[] = [];
  for (let left = 0; left < sheet.width; left += side) {
    context.clearRect(0, 0, side, side);
    context.drawImage(sheet, -left, 0);
    drawings.push(await dataUrl(await canvas.convertToBlob()));
  }
  sheet.close();

  const began = performance.now();
  let shown = -1;
  const beat = () => {
    const now =
      Math.floor(((performance.now() - began) / 1000) * pace) % drawings.length;
    if (now !== shown) {
      shown = now;
      postMessage(drawings[now]);
    }
  };
  beat();
  setInterval(beat, 1000 / pace);
}

/** A PNG's data URL, the form every browser takes as a tab icon's href. */
async function dataUrl(png: Blob): Promise<string> {
  const bytes = new Uint8Array(await png.arrayBuffer());
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}
