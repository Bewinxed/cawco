/**
 * The one way the dashboard puts up a toast. It has svelte-sonner's own
 * `toast` shape (`toast()`, `.success`, `.error`, `.info`, `.warning`,
 * `.custom`, `.dismiss`, `.getActiveToasts`), its `icon` an icon of what
 * the toast is about ({@link ToastData}), and it keeps every new toast in a
 * macrotask of its own.
 *
 * svelte-sonner (1.2.3, the latest) measures a toast once, as it mounts. Of
 * two toasts made in one tick, the first is already second in line when it
 * mounts, so it is laid out at the front toast's height, stores that, and
 * the stack overlaps from then on (svelte-sonner issue #24, open: "Adding
 * multiple toasts in the same event loop breaks layout"; made a tick apart
 * they are measured right). The dashboard does make toasts together: the
 * command ledger fails every timed-out command in one sweep, a socket
 * frame's events fail theirs in one pass, and continuations that failed
 * together are each said. So a new toast made in the same tick as another
 * waits for the next macrotask, and those that wait come up in the order
 * they were made, one per macrotask.
 *
 * A toast already on screen given again by its id (new words, or
 * `remeasure` after the update notice opened) changes in place and mounts
 * nothing, so it goes through at once.
 */
import { type Component, untrack } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import { type ExternalToast, toast as sonner } from "svelte-sonner";

type Id = string | number;
type Custom = typeof sonner.custom;
type Glyph = Component<SVGAttributes<SVGSVGElement>>;

/** The statuses a toast says (sonner's kinds, loading aside). */
export type ToastKind = "success" | "error" | "warning" | "info";

/**
 * A toast's options: sonner's own, with `icon` an icon of what the toast is
 * about (the machine that joined, the file a draft was of). Its lead is the
 * kit's icon tile holding it, in the tile tone of the status the toast says
 * (ui/sonner toast-lead.svelte); with none, a status's tile holds the
 * status's glyph.
 */
type ToastData = Omit<ExternalToast, "icon"> & { icon?: Glyph };
type Show = (message: string, data?: ToastData) => Id;

/** The kit's toast lead, as the toaster hands it down. */
type Lead = Component<{ kind?: ToastKind; icon?: Glyph }>;
let lead: Lead | undefined;

/**
 * The kit's toaster names the lead it draws (ui/sonner sonner.svelte, as
 * its module loads): this module stands under the kit and imports none of
 * it.
 */
export function leadToastsWith(drawn: Lead): void {
  lead = drawn;
}

/**
 * A toast's action and cancel classes as the kit's toaster dresses them:
 * the kit Button's look, merged with any look the toast gives its own
 * (ui/sonner sonner.svelte names it as its module loads). Merged here, once,
 * because sonner joins its toaster's classes and a toast's own with a bare
 * space (svelte-sonner internal/helpers.js `cn`, Toast.svelte's
 * `cn(classes?.actionButton, toast?.classes?.actionButton)`): a toast's
 * `primary` joined onto the toaster's neutral kept both inks, and the
 * stylesheet's later one, the neutral's `text-tx`, drew Update now's words
 * dark on its coral.
 */
type DressButton = (own: string | undefined) => string;
let dressButton: DressButton | undefined;

/** The kit's toaster names how a toast's buttons are dressed (as `leadToastsWith`). */
export function dressToastButtonsWith(dress: DressButton): void {
  dressButton = dress;
}

/** A toast's classes, its action and cancel dressed as the kit's buttons. */
const dressed = (
  classes: ExternalToast["classes"]
): ExternalToast["classes"] =>
  dressButton
    ? {
        ...classes,
        actionButton: dressButton(classes?.actionButton),
        cancelButton: dressButton(classes?.cancelButton),
      }
    : classes;

/** New toasts waiting for a macrotask of their own, oldest first. */
const waiting: { id: Id; show: () => void }[] = [];
/** A new toast was made in this macrotask. */
let madeThisTurn = false;
let drainArmed = false;
let made = 0;

/** Makes a toast now, and marks this macrotask as having made one. */
function makeNow(show: () => void): void {
  show();
  if (!madeThisTurn) {
    madeThisTurn = true;
    setTimeout(() => {
      madeThisTurn = false;
    }, 0);
  }
}

/** Makes the oldest waiting toast, then arms the next macrotask for the rest. */
function drain(): void {
  drainArmed = false;
  const next = waiting.shift();
  if (!next) {
    return;
  }
  makeNow(next.show);
  armDrain();
}

/** Queued after the reset `makeNow` armed, so the drain finds the turn clear. */
function armDrain(): void {
  if (waiting.length > 0 && !drainArmed) {
    drainArmed = true;
    setTimeout(drain, 0);
  }
}

const onScreen = (id: Id): boolean =>
  sonner.getActiveToasts().some((shown) => shown.id === id);

/**
 * Puts `show` through: at once when it changes a toast already on screen
 * or when nothing was made this macrotask and nothing waits, else after
 * those that wait. Whether it is on screen is read untracked: a toast made
 * from an effect (a story's frame) never makes that effect hang on the
 * toaster's list, which the toast it makes changes.
 */
function put(id: Id, show: () => void): Id {
  const queued = waiting.some((entry) => entry.id === id);
  if (!queued && untrack(() => onScreen(id))) {
    show();
  } else if (waiting.length === 0 && !madeThisTurn) {
    makeNow(show);
  } else {
    waiting.push({ id, show });
    armDrain();
  }
  return id;
}

/** The caller's id, or one of ours, so a toast that waits can still be named. */
const idOf = (given: Id | undefined): Id => {
  if (given !== undefined) {
    return given;
  }
  made += 1;
  return `cawco-toast-${made}`;
};

/**
 * The lead sonner draws for a toast given an icon: the kit's lead holding
 * it, in `kind`'s tone. sonner draws a toast's own `icon` with no props, so
 * the kind and the icon are bound here; the lead is read as it draws, when
 * the toaster drawing it has named it.
 */
const leadOf =
  (kind: ToastKind | undefined, icon: Glyph): Component =>
  (internals, props) =>
    lead?.(internals, { ...props, kind, icon }) ?? {};

const through =
  (show: typeof sonner.success, kind?: ToastKind): Show =>
  (message, data) => {
    const { icon, ...rest } = data ?? {};
    const id = idOf(rest.id);
    return put(id, () =>
      show(message, {
        ...rest,
        id,
        classes: dressed(rest.classes),
        ...(icon ? { icon: leadOf(kind, icon) } : {}),
      })
    );
  };

const custom: Custom = (component, data) => {
  const id = idOf(data?.id);
  return put(id, () => sonner.custom(component, { ...data, id }));
};

/** Closes a toast, or all of them, and drops what still waits to come up. */
function dismiss(id?: Id): Id | undefined {
  for (let at = waiting.length - 1; at >= 0; at -= 1) {
    if (id === undefined || waiting[at]?.id === id) {
      waiting.splice(at, 1);
    }
  }
  return sonner.dismiss(id);
}

export const toast = Object.assign(through(sonner), {
  success: through(sonner.success, "success"),
  error: through(sonner.error, "error"),
  info: through(sonner.info, "info"),
  warning: through(sonner.warning, "warning"),
  custom,
  dismiss,
  getActiveToasts: sonner.getActiveToasts,
});
