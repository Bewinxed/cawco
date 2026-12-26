/**
 * The notifications ask: a toast that comes up as the dashboard loads in a
 * browser that never answered it (person.svelte.ts `askStands`), on any page
 * of the app, before anything needs the person, and stands aside while a
 * panel is open beside it. The hub shows an alert on a
 * computer's tab only once its browser allows notifications (hub
 * notifications.ts `deskTab`); else it goes to the phone.
 *
 * Firefox and Safari open their prompt only from a press, as Chromium does
 * for Idle Detection, so every browser is asked the same way: Allow asks the
 * browser in the press itself. Not now, or the toast swiped away, is a no
 * this browser keeps; the presence menu still offers it.
 *
 * One house toast (#lib/platform/toasts) by one id: a refusal and the tick
 * change it in place.
 */
import { detach } from "@cawco/core/detach";
import { presenceWords } from "@cawco/core/words/presence";
import { untrack } from "svelte";
import { IconMonitor } from "#lib/icons.js";
import { toast } from "#lib/platform/toasts.js";
import {
  allowHere,
  askStands,
  closeAsk,
  deskAsks,
  leftToAsk,
  person,
  skipHere,
} from "./person.svelte";
import { panelsUp } from "./side/panels-up.svelte";

/** The toast's one id: every change puts it again in place. */
const NOTIFY_ASK = "cawco-notify-ask";

/** Puts the ask up while it stands, changes it as it changes, and takes it down once answered; returns its stop. */
export function startNotifyAsk(): () => void {
  return $effect.root(() => {
    // Its toast would stand over what is pressed in an open panel: it waits until that shuts.
    const stands = $derived(askStands() && !panelsUp());
    const ask = $derived(person.asked ?? deskAsks());
    const refusal = $derived(person.asked ? person.refusal : null);
    /** Allow was pressed and the browser has not answered. */
    const waiting = $derived(
      person.asked !== null && !refusal && !person.ticked
    );
    // Words, so a frame that changes nothing said here puts nothing again.
    const title = $derived.by(() => {
      if (person.ticked) {
        return presenceWords.done(ask);
      }
      return refusal?.title ?? presenceWords.title(ask);
    });
    const line = $derived(
      person.ticked ? undefined : (refusal?.message ?? presenceWords.lead(ask))
    );
    const kind = $derived.by(() => {
      if (person.ticked) {
        return "done";
      }
      return refusal ? "refused" : "asks";
    });
    /** Something is left for Allow to ask. */
    const allows = $derived(kind !== "done" && (waiting || leftToAsk()));

    let up = false;
    /** Takes the toast down without its leaving counting as an answer. */
    const down = () => {
      if (up) {
        up = false;
        toast.dismiss(NOTIFY_ASK);
      }
    };
    /** Put away by the person: a no while something is asked, else read. */
    const away = () => {
      up = false;
      if (allows) {
        skipHere();
      } else {
        closeAsk();
      }
    };

    const put = () => {
      const show = {
        asks: toast,
        done: toast.success,
        refused: toast.error,
      }[kind];
      up = true;
      show(title, {
        id: NOTIFY_ASK,
        icon: IconMonitor,
        description: line,
        duration: Number.POSITIVE_INFINITY,
        cancel:
          kind === "done"
            ? undefined
            : {
                label: allows ? presenceWords.notNow : presenceWords.close,
                onClick: away,
              },
        action: allows
          ? {
              label: waiting ? presenceWords.allowing : presenceWords.allow,
              onClick: (event) => {
                // The toast stands until the browser has answered.
                event.preventDefault();
                if (!waiting) {
                  detach(allowHere("ask"), "allowHere");
                }
              },
            }
          : undefined,
        // Swiped away; its own going down is no answer.
        onDismiss: () => {
          if (up) {
            away();
          }
        },
      });
    };

    $effect(() => {
      if (stands) {
        put();
      } else {
        untrack(down);
      }
    });
    return down;
  });
}
