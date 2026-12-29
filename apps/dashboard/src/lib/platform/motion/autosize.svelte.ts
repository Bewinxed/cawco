import {
  deliveringNow,
  deliverWithRoot,
  frameObserver,
} from "../frame-observer";
import type { GrowCut } from "./grow-cut";

/**
 * A fit that measures in the next frame's callbacks, once however often it
 * is asked for before then. A change of state (a value swapped in) never
 * measures in the task that made it: that task has just written the page,
 * and reading layout back there makes the browser lay it out mid-task (a
 * swipe's release paid 30ms for it). A frame's callbacks run before its
 * style and layout, so the frame painted is already the fitted one.
 */
function nextFrame(fit: () => void) {
  let frame = 0;
  return {
    request() {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        fit();
      });
    },
    cancel() {
      cancelAnimationFrame(frame);
    },
  };
}

/**
 * Lands `write` with `node`'s own transition off: the size it writes is the
 * text's, not a change to watch. The transition comes back a frame later,
 * once that frame's style has taken the new size. Returns the cancel.
 */
function still(node: HTMLElement, write: () => void): () => void {
  node.style.transition = "none";
  write();
  const frame = requestAnimationFrame(() => {
    node.style.transition = "";
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * What lays a textarea's words out, which its mirror takes from it: its
 * face, its spacing, its wrapping and its border's widths (drawn clear).
 */
const FACE = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-variant",
  "font-feature-settings",
  "font-variation-settings",
  "font-kerning",
  "letter-spacing",
  "word-spacing",
  "text-transform",
  "text-indent",
  "tab-size",
  "line-height",
  "overflow-wrap",
  "word-break",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
] as const;

/**
 * After the mirror's text: a zero-width space holds a last empty line open,
 * which a trailing newline alone does not (the composer's flight layers do
 * the same).
 */
const HOLD_LAST_LINE = "​";

/** What a fit reads off the field itself: its width, padding, face and ceiling. */
interface FieldRead {
  cap: number;
  /** A textarea's face, as its mirror takes it (none for an editable box, whose twin is its copy). */
  face: [string, string][];
  padding: string;
  /** The reader can stretch it by its corner: it stays a scroll container. */
  stretch: boolean;
  width: number;
}

/** What a delivery read: the field, the twin's height, and the text write it was laid out from. */
interface Seen {
  at: number;
  field: FieldRead;
  natural: number;
}

/** Each field's last height change drawn by its cut (motion/grow-cut), by field. */
const runs = new WeakMap<HTMLElement, Animation>();

/**
 * The run drawing `field`'s height change, while it runs: its clock, which
 * ends as the change is drawn whole. Null once it has ended, been cut short,
 * or when the field's height changes with no cut.
 */
export function heightRunOf(field: HTMLElement): Animation | null {
  const run = runs.get(field);
  return run && run.playState !== "finished" && run.playState !== "idle"
    ? run
    : null;
}

/**
 * A text field that grows with what is in it, the same way on every engine:
 * a textarea, or an editable box (the composer's MentionField). Its height
 * is its text's, measured on a hidden twin and set in pixels, so a CSS
 * height transition carries each new line in instead of the field jumping,
 * or with `cut`, its box's clip on the compositor (motion/grow-cut).
 * `min-height` and `max-height` in CSS still bound it; past the ceiling it
 * scrolls. Attach with the value it shows:
 * `{@attach autosize(() => value)}`.
 *
 * A keystroke writes and never reads. The field's text goes into the twin
 * in the next frame's callbacks (once however many keys came before it): a
 * textarea's into a `div` mirror wearing its face, whose own height follows
 * its words (a textarea's never does), an editable box's as a copy of its
 * nodes, so chips wrap as they do in it. The twin and the field are heard
 * through the house's one ResizeObserver (frameObserver): the twin's height
 * and the field's metrics are read inside the delivery, on the layout that
 * frame has just done, which costs no layout of its own, and the field's
 * new height is written in the next frame's callbacks, before that frame's
 * layout. Read in the keystroke instead, each key laid the page out
 * mid-task (ParkedPrompt:Minimized, 155 characters at 4×: 358 forced
 * layouts, 2 dropped frames).
 *
 * For the frame between the words wrapping and the height following them,
 * the field below its ceiling clips what overflows it (`data-autosize`
 * without `data-capped`, design.css) rather than scrolling to the caret's
 * new line and back: that frame looks like the grow's first. At its ceiling
 * (`data-capped`) it scrolls; the fit that takes it there scrolls a caret
 * at the end into view. A field the reader may stretch by its corner stays
 * a scroll container, which its grip needs, and is not marked.
 *
 * A change no key made (a draft handed in wholesale, a fold turning, the
 * field let go) goes into the twin in the next frame's callbacks too, and
 * is read in that same frame's delivery, on the layout the frame has just
 * done, its height written there: that frame paints it fitted, and whoever
 * reads the fitted field after it (a queued message lifted into it, flying
 * to the height it grows to) finds it fitted. Read in the callbacks
 * instead, before that layout, each draft a tab switch lent the composer
 * laid the whole page out there, under the pane just shown (153ms in one
 * switch, the live dashboard, 2026-12-29). A field handed a different text
 * wholesale (a group's one composer, lent to whichever conversation its
 * swipe lands on) glides to the new text's size as it does for a typed
 * line. Only the first fit, on
 * mount, lands still. It is begun in the delivery of the frame the field
 * mounts in, never in the task that mounted it: the field is read on the
 * layout that frame has just done, and among the delivery's writes the twin
 * takes its shape and text. The next frame lays the twin out and its
 * delivery reads it there, at no cost, and the field is fitted in the frame
 * after; nothing reads layout among writes. The field stands at its
 * stylesheet height meanwhile, which is an empty field's fitted one: the
 * server draws it so, and the fit moves nothing.
 * Read in the frame's callbacks instead, every field on a page laid it out
 * again between its writes (the design board's mount: 6 fields, 88ms at
 * 1x, 665ms at 4x); read among the delivery's writes, under everything the
 * flush after them wrote (a split's first frame: 34ms of style).
 *
 * - `held`: while it says so, a new value keeps the size the field has, and
 *   the field glides to the value's size once let go; typing fits.
 * - `fold`: asked with the text's full height at each fit; when it says so
 *   the field stands at its stylesheet height (one line) instead, scrolled
 *   to its first line. A fit that folds the field or opens it marks it
 *   `data-folding` for as long as the height change that fit started runs
 *   (with a cut, its run), so folding and opening can have a clock of
 *   their own (the cut's `clock`, or the stylesheet's transition).
 * - `measured`: told the text's full height at each fit.
 * - `cut`: the drawing of the box each change of height is drawn on
 *   (motion/grow-cut), shared with what else changes that box's height:
 *   laid out at once, its edge and what stands around it moving on the
 *   compositor. A fit no one watches lands as laid out: the first, and a
 *   refit for a new width (the field follows the page being laid out
 *   around it, frame by frame, as everything else does).
 */
export function autosize(
  value: () => unknown,
  {
    held = () => false,
    fold = () => false,
    measured,
    cut,
  }: {
    held?: () => boolean;
    fold?: (natural: number) => boolean;
    measured?: (natural: number) => void;
    cut?: GrowCut;
  } = {}
) {
  return (node: HTMLElement) => {
    const area = node instanceof HTMLTextAreaElement ? node : null;
    // Measured on a hidden twin, never on the field: collapsing the field to
    // measure it would cancel the height change it is running.
    const twin = area ? document.createElement("div") : node.cloneNode();
    if (!(twin instanceof HTMLElement)) {
      return;
    }
    for (const name of [
      "id",
      "name",
      // The field is sized from its value alone: a placeholder is one line
      // by design.
      "placeholder",
      "data-placeholder",
      // Not a field: nothing finds it as one, nor types in it.
      "contenteditable",
      "role",
      "aria-label",
      "aria-controls",
      "aria-activedescendant",
    ]) {
      twin.removeAttribute(name);
    }
    twin.setAttribute("aria-hidden", "true");
    twin.tabIndex = -1;
    twin.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;height:auto;min-height:0;max-height:none;overflow:hidden;inset-block-start:0;inset-inline-start:-9999px;transition:none${
      area
        ? ";box-sizing:border-box;border-style:solid;border-color:transparent;white-space:pre-wrap"
        : ""
    }`;
    node.after(twin);
    /** The text's full height at the last fit. */
    let natural = 0;
    /** Whether the last fit left the field folded; unknown before the first. */
    let wasFolded: boolean | undefined;
    /** The fold change the mark stands for: a later one takes it over. */
    let turn = 0;
    /**
     * The mark stays only while the height change this fit started runs,
     * and goes as it ends or is cut short. A fold whose height did not move
     * (a draft emptied in the same frame as the field took focus, or with
     * less motion) starts none, and the mark goes at once: kept until a
     * transition that never ran had ended, it stood for good, and every line
     * typed after it grew on the fold's clock.
     */
    const markFold = (drawn: Animation | null) => {
      turn += 1;
      const mine = turn;
      // With a cut, the change is the cut's run; without one, the field's
      // own height transition.
      const glide = grow
        ? drawn
        : node
            .getAnimations()
            .find(
              (run) =>
                run instanceof CSSTransition &&
                run.transitionProperty === "height"
            );
      const done = () => {
        if (turn === mine) {
          delete node.dataset.folding;
        }
      };
      if (glide) {
        glide.finished.then(done, done);
      } else {
        done();
      }
    };
    const readField = (): FieldRead => {
      // Its padding as the field resolves it, in px. The twin stands out of
      // flow, so a padding the stylesheet gives in percent (or a calc with
      // one, as design.css `pe-to-measure`) resolves against another box there
      // and would wrap the twin's text at another width than the field's.
      const style = getComputedStyle(node);
      return {
        width: node.offsetWidth,
        padding: `${style.paddingTop} ${style.paddingRight} ${style.paddingBottom} ${style.paddingLeft}`,
        cap: Number.parseFloat(style.maxHeight) || Number.POSITIVE_INFINITY,
        face: area
          ? FACE.map((name) => [name, style.getPropertyValue(name)])
          : [],
        stretch: style.resize !== "none" && style.resize !== "",
      };
    };
    /** The width, padding and face the twin was last given. */
    let shapedFor = "";
    /** Gives the twin the field's width, padding and face; true when any changed. */
    const shape = (field: FieldRead): boolean => {
      const key = `${field.width}|${field.padding}|${field.face.join(";")}`;
      if (key === shapedFor) {
        return false;
      }
      shapedFor = key;
      twin.style.width = `${field.width}px`;
      twin.style.padding = field.padding;
      for (const [name, face] of field.face) {
        twin.style.setProperty(name, face);
      }
      node.toggleAttribute("data-autosize", !field.stretch);
      return true;
    };
    /** Text writes into the twin so far; a read knows which it was laid out from. */
    let wrote = 0;
    /** The field's text as it stands, as the twin is given it. */
    const textNow = (): string => (area ? area.value : node.innerHTML);
    /** The text the twin was last given (`writeText`). */
    let written: string | null = null;
    const writeText = () => {
      written = textNow();
      if (area) {
        twin.textContent = area.value + HOLD_LAST_LINE;
      } else {
        // An empty box measures one line, as an empty textarea of one row.
        const copy = node.cloneNode(true);
        twin.replaceChildren(
          ...(copy.hasChildNodes()
            ? copy.childNodes
            : [document.createTextNode(" ")])
        );
      }
      wrote += 1;
    };
    const grow = cut ?? null;
    /**
     * Writes the field's height: with a cut, drawn by it where someone
     * watches the change, and laid out as it lands where no one does. Hands
     * back the cut's run, while it is drawn ({@link heightRunOf}).
     */
    const heightTo = (next: string, shown: boolean): Animation | null => {
      if (grow && !shown) {
        grow.land();
      }
      if (node.style.height === next) {
        return null;
      }
      const write = () => {
        node.style.height = next;
      };
      if (!(grow && shown)) {
        write();
        return null;
      }
      const drawn = grow.draw(write);
      if (drawn) {
        runs.set(node, drawn);
      }
      return drawn;
    };
    /** At the ceiling now, from below it: a caret at the end is scrolled to, as typing there would have. */
    const toCaret = () => {
      const focus = document.activeElement;
      if (!(focus && (focus === node || node.contains(focus)))) {
        return;
      }
      let atEnd = false;
      if (area) {
        atEnd = area.selectionEnd === area.value.length;
      } else {
        const selection = getSelection();
        if (!(selection?.focusNode && node.contains(selection.focusNode))) {
          return;
        }
        const after = document.createRange();
        after.selectNodeContents(node);
        after.setStart(selection.focusNode, selection.focusOffset);
        atEnd = after.toString() === "";
      }
      if (atEnd) {
        node.scrollTop = node.scrollHeight;
      }
    };
    /** Sets the field's height for a text `whole` tall. */
    const fit = (whole: number, cap: number, shown: boolean) => {
      natural = whole;
      measured?.(natural);
      const folded = fold(natural);
      // Set no taller than the ceiling, so the glide runs over the height
      // the field shows rather than spending its start past the ceiling.
      const next = folded ? "" : `${Math.min(natural, cap)}px`;
      // Marked before the height is written, so the style that starts the
      // change already has the fold's clock.
      const turning = wasFolded !== undefined && folded !== wasFolded;
      wasFolded = folded;
      if (turning) {
        node.dataset.folding = "";
      }
      const capped = !folded && natural > cap + 0.5;
      const capping = capped && node.dataset.capped === undefined;
      node.toggleAttribute("data-capped", capped);
      const drawn = heightTo(next, shown);
      if (turning) {
        markFold(drawn);
      }
      if (folded && turning) {
        node.scrollTop = 0;
      } else if (capping) {
        toCaret();
      }
    };
    /** The last delivery's read. */
    let seen: Seen | null = null;
    /** The field holds no text: it stands at the stylesheet's one line. */
    const isEmpty = (): boolean =>
      area ? area.value === "" : !node.textContent;
    /** The field has had no text since it mounted: nothing to measure (its one line is its height). */
    const neverWritten = (): boolean => wrote === 0 && isEmpty();
    /** The text write the last fit was laid out from. */
    let fitted = -1;
    /** The next fit follows a new width or face: no one watches it. */
    let refit = false;
    /** A key has changed the text since the last fit: it fits even while held. */
    let typed = false;
    /** The first fit is still to come. */
    let mount = true;
    /** The twin has its first text and shape, written in the mount frame's delivery (`inside`). */
    let twinWritten = false;
    /** Mounted before this frame's delivery: the first fit is made in it (`inside`). */
    const inFrame = !deliveringNow();
    /** Cancels the frame that gives the first fit's transition back. */
    let unstill: (() => void) | undefined;
    /** A change no key made has its text in the twin, to be fitted inside this frame's delivery (`framed`). */
    let framing = false;
    /** The first fit: the field at its text's height, no one watching it come. */
    const landStill = (now: Seen) => {
      unstill = still(node, () => fit(now.natural, now.field.cap, false));
    };
    /**
     * A fit from a frame's answer; the first one still, where no delivery
     * of the mount's frame made it (a field mounted by what a delivery
     * wrote).
     */
    const fitTo = (now: Seen, shown: boolean) => {
      if (mount) {
        mount = false;
        landStill(now);
        return;
      }
      fit(now.natural, now.field.cap, shown);
    };
    /**
     * Whether a frame's read asks a fit, and whether it is watched: a new
     * text is, unless it follows a new width or face; the fitted text laid
     * out again at another height (its face arrived after the fit, a web
     * font wrapping the words anew, the field's width and face as they
     * were) is fitted unwatched; nothing new asks none.
     */
    const refitOf = (now: Seen): boolean | "none" => {
      if (now.at !== fitted) {
        return !refit;
      }
      return !mount && now.natural !== natural ? false : "none";
    };
    const sizes = frameObserver(
      () => {
        const now = seen;
        if (!now) {
          return;
        }
        // A new width or face: the twin takes it and is read again. An empty
        // field is one line at any width, and takes it with its next text.
        // Empty and never written into the twin: the stylesheet's one line is
        // its height, and nothing is measured until it has text.
        if (neverWritten()) {
          return;
        }
        if (!(isEmpty() && shapedFor) && shape(now.field)) {
          refit = true;
          if (!sizes.readInFrame()) {
            sizes.readNext();
          }
          return;
        }
        const shown = refitOf(now);
        if (shown === "none" || (held() && !typed)) {
          return;
        }
        fitted = now.at;
        refit = false;
        typed = false;
        fitTo(now, shown);
      },
      {
        read: () => {
          seen = {
            at: wrote,
            field: readField(),
            natural: twin.offsetHeight,
          };
        },
        // The first fit begins in the frame the field mounts in: the field
        // read on the layout that frame has just done, and among the
        // delivery's writes the twin takes its shape and text, never read
        // there. The next frame lays it out and its delivery reads it on
        // that layout (`read`), and the field lands still in the frame
        // after (`fitTo`). Read among the delivery's writes, the twin laid
        // the page out under everything the flush after them had written
        // (a split's first frame: 34ms of style, 1,875 elements, a
        // composer). The server draws the field at its text's height (an
        // empty one, the stylesheet's one line), so the fit moves nothing.
        // Mounted by what a delivery wrote, it waits for the next frame's
        // answer instead.
        //
        // An empty field stands at the stylesheet's one line, which is its
        // height: nothing is measured. A field mounted with text (a draft
        // kept, a turn edited) is fitted in this same delivery, before the
        // frame paints, to its own text's height as this frame laid it out
        // (`scrollHeight`, on that layout): never drawn cut to one line
        // first. The twin takes its text as above, and its read in the
        // next frame fits the field again only if it differs.
        inside: () => {
          const now = seen;
          if (framing) {
            framing = false;
            return now?.at === wrote && !mount ? fitFramed(now) : undefined;
          }
          if (!(mount && now && inFrame && !twinWritten) || held()) {
            return;
          }
          twinWritten = true;
          if (isEmpty()) {
            mount = false;
            return;
          }
          const whole = node.scrollHeight;
          return () => {
            mount = false;
            landStill({ ...now, natural: whole });
            shape(now.field);
            writeText();
            sizes.readNext();
          };
        },
      }
    );
    /** The text into the twin in the next frame's callbacks, read in that frame's delivery and fitted in the frame after. */
    let frame = 0;
    const soon = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (seen) {
          shape(seen.field);
        }
        writeText();
        if (!sizes.readInFrame()) {
          sizes.readNext();
        }
      });
    };
    // A change no key made, measured in the next frame's callbacks, before
    // that frame's layout. What it changed is read there, never in the
    // effect that asked: the field's owner writes the new text into it in
    // an effect of its own (MentionField's `draw`), which may run after
    // this one, and the field read then still held the old text. The
    // composer, emptied by a send, read its sent words as what the twin
    // held, asked no fit, and stood at their height until a resize.
    const framed = nextFrame(() => {
      // The text the twin already holds, with the fold as the last fit left
      // it, is fitted already, and the field is not read: let go of a hold
      // with nothing new (a swipe landing on a conversation whose draft is
      // the one shown), reading it laid its style and the twin's out ahead
      // of the frame (WebKit: 7-10ms of style on each swipe's release).
      if (textNow() === written && fold(natural) === wasFolded) {
        return;
      }
      // Written only: the field and the twin are read in this frame's
      // delivery (`read`) and the field fitted there (`fitFramed`).
      if (seen) {
        shape(seen.field);
      }
      writeText();
      if (sizes.readInFrame()) {
        framing = true;
      } else {
        sizes.readNext();
      }
    });
    /**
     * The write of a change no key made, from the delivery's read: the twin
     * shaped for a new width or face is read again first (a refit, no one
     * watching it); else the field is fitted to its whole text, a key's
     * change in it too, watched.
     */
    function fitFramed(now: Seen): () => void {
      return () => {
        if (shape(now.field)) {
          refit = true;
          sizes.readNext();
          return;
        }
        fitted = now.at;
        typed = false;
        fit(now.natural, now.field.cap, true);
      };
    }
    $effect(() => {
      value();
      // Read for what the fold hangs on (the field's focus): a fold turning
      // asks a fit of the same text.
      fold(natural);
      if (held()) {
        return;
      }
      if (mount) {
        // The first fit is a delivery's (`inside`), asked for again if the
        // field was held as it mounted. Mounted by what a delivery wrote,
        // it is the frames' answers' (`fitTo`), from the text written here.
        if (!inFrame) {
          writeText();
        }
        if (!sizes.readInFrame()) {
          sizes.readNext();
        }
        return;
      }
      // A keystroke's change is already on its way (`typing`), and reads
      // the field in the next frame's callbacks as this does.
      if (!typed) {
        framed.request();
      }
    });
    // Heard before the field's own listeners (a capture on the target runs
    // first): a value binding's write re-runs the effect above within its
    // listener, which must already know a key made the change.
    const typing = () => {
      typed = true;
      soon();
    };
    node.addEventListener("input", typing, { capture: true });
    sizes.observe(twin);
    sizes.observe(node, { box: "border-box" });
    if (inFrame) {
      deliverWithRoot();
    }
    return () => {
      node.removeEventListener("input", typing, { capture: true });
      cancelAnimationFrame(frame);
      sizes.disconnect();
      framed.cancel();
      unstill?.();
      grow?.stop();
      twin.remove();
      node.removeAttribute("data-autosize");
      node.removeAttribute("data-capped");
    };
  };
}

/**
 * An input as wide as what is typed in it, tweening a character at a time
 * (a CSS width transition carries it). It only sizes where its stylesheet
 * asks for it with `--autowidth: 1`, so one field can be content-sized in
 * one place and fill its row in another.
 */
export function autowidth(value: () => unknown) {
  return (node: HTMLInputElement) => {
    const twin = document.createElement("span");
    twin.setAttribute("aria-hidden", "true");
    twin.style.cssText =
      "position:absolute;visibility:hidden;pointer-events:none;white-space:pre;inset-block-start:0;inset-inline-start:-9999px";
    node.after(twin);
    const fit = () => {
      const style = getComputedStyle(node);
      if (style.getPropertyValue("--autowidth").trim() !== "1") {
        node.style.width = "";
        return;
      }
      twin.style.font = style.font;
      twin.style.letterSpacing = style.letterSpacing;
      twin.textContent = node.value || node.placeholder || " ";
      const pad =
        Number.parseFloat(style.paddingInlineStart) +
        Number.parseFloat(style.paddingInlineEnd) +
        Number.parseFloat(style.borderInlineStartWidth) +
        Number.parseFloat(style.borderInlineEndWidth);
      node.style.width = `${Math.ceil(twin.getBoundingClientRect().width + pad + 2)}px`;
    };
    const later = nextFrame(fit);
    $effect(() => {
      value();
      later.request();
    });
    node.addEventListener("input", fit);
    return () => {
      node.removeEventListener("input", fit);
      later.cancel();
      twin.remove();
    };
  };
}
