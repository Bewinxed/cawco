/**
 * A clip's first picture where the browser shows none. Safari on an iPhone
 * loads a clip's length and stops (`preload="metadata"`): until it is
 * played its box stands empty. There a second clip nobody sees is moved to
 * its first instant, its picture laid behind the one on the page, and let go,
 * which ends its download: 0.3 to 1.7 MB of an 8.4 MB clip over a proxy, and
 * the whole of it where that came in within the second it takes (Simulator,
 * iOS 27.3, 2026-12-27). The clip on the page is left as it is.
 * Asked for from its first instant itself (`#t=0.001`), or loaded again once
 * its picture was taken, it was fetched whole before anyone pressed play.
 *
 * A browser that draws the first picture by itself is asked for nothing.
 */
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

/** The widest a picture is kept, px: a phone's screen at its density. Ours. */
const WIDEST = 1280;

/** Just past the start: a clip already at 0 isn't moved, and loads nothing. */
const FIRST_INSTANT = 0.001;

/** Each clip's first picture by its address, taken once a page; null where none can be. */
const pictures = new Map<string, Promise<string | null>>();

/** What `clip` shows now, as a JPEG; null where the page may not read it (another origin's). */
const drawn = (clip: HTMLVideoElement): string | null => {
  const scale = Math.min(1, WIDEST / clip.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(clip.videoWidth * scale);
  canvas.height = Math.round(clip.videoHeight * scale);
  try {
    canvas.getContext("2d")?.drawImage(clip, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch (error) {
    if (error instanceof DOMException && error.name === "SecurityError") {
      return null;
    }
    throw error;
  }
};

/** The first picture of the clip at `href`, by a clip of its own that is let go once it has it. */
const taken = (href: string): Promise<string | null> => {
  const { promise, resolve } = Promise.withResolvers<string | null>();
  const clip = document.createElement("video");
  clip.muted = true;
  clip.playsInline = true;
  clip.preload = "metadata";
  let heard: (() => void)[] = [];
  const end = (picture: string | null) => {
    for (const off of heard) {
      off();
    }
    // Its download ends with its address.
    clip.removeAttribute("src");
    clip.load();
    resolve(picture);
  };
  heard = [
    on(clip, "loadedmetadata", () => {
      if (clip.videoWidth === 0) {
        end(null);
        return;
      }
      clip.currentTime = FIRST_INSTANT;
    }),
    on(clip, "seeked", () => end(drawn(clip))),
    // The clip on the page says why it can't be played; its next mount asks anew.
    on(clip, "error", () => {
      pictures.delete(href);
      end(null);
    }),
  ];
  clip.src = href;
  return promise;
};

/** How long after its length is known a clip that has shown no picture is taken for one that won't. Ours: the browsers that draw it do so within it, and Safari on an iPhone doesn't always say it stopped (2 loads of 6). */
const WONT_MS = 2000;

/**
 * The clip at `href` on the page, given its first picture where the browser
 * has stopped loading without one. It lies behind the clip, as its
 * background: a poster goes as play begins, 0.04 s before the clip's own
 * first frame stands there, and its empty box showed between the two.
 */
export const firstPicture =
  (href: string): Attachment<HTMLVideoElement> =>
  (clip) => {
    let gone = false;
    let asked = false;
    let wont: ReturnType<typeof setTimeout> | undefined;
    const give = async () => {
      if (asked || clip.readyState !== HTMLMediaElement.HAVE_METADATA) {
        return;
      }
      asked = true;
      const taking = pictures.get(href) ?? taken(href);
      pictures.set(href, taking);
      const picture = await taking;
      if (picture && !gone) {
        clip.style.background = `url("${picture}") center / contain no-repeat`;
      }
    };
    /** It loads nothing now: what it hasn't drawn it won't, until it is played. */
    const stopped = () => {
      if (clip.networkState === HTMLMediaElement.NETWORK_IDLE) {
        give();
      }
    };
    const known = () => {
      stopped();
      clearTimeout(wont);
      wont = setTimeout(give, WONT_MS);
    };
    const heard = [
      on(clip, "loadedmetadata", known),
      on(clip, "suspend", stopped),
    ];
    if (clip.readyState === HTMLMediaElement.HAVE_METADATA) {
      known();
    }
    return () => {
      gone = true;
      clearTimeout(wont);
      for (const off of heard) {
        off();
      }
      clip.style.background = "";
    };
  };
