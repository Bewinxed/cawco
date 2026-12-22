/**
 * What the person reads of where their hub answers: on this computer alone,
 * or on the networks it is on, and what opening it does. The dashboard, the
 * hub and the CLI say it from here.
 */

/** A browser's one-time way in that was used, or lapsed. */
export const WAY_IN_SPENT =
  "That link was used already, or it expired. Run cawco open on the hub's computer for a new one.";

/** What a page still open from before an update is told when it asks to be let in, and its own reload brought it the same build. */
export const PAGE_OLDER = "This page is from before an update. Reload it.";

export const listensWords = {
  /** The section's name in Configure › Devices. */
  group: "Other devices",
  /** Where the hub answers now. */
  here: "Only this computer reaches CawCo.",
  /** The act, wherever it stands. */
  open: "Open to your network",
  opening: "Opening…",
  /** What it does, said before it happens, over the addresses it opens on. */
  opensOn: "CawCo will answer other devices at:",
  noNetwork:
    "This computer is on no network now. CawCo will answer on any it joins.",
  /** What each other device meets, and what goes on. */
  pairs:
    "Each device shows a code first, and reaches nothing until you approve it here. Your sessions keep running.",
  /** Open: where to go on the other device. */
  openAt: "On the other device, open one of:",
  copyAddress: "Copy address",
  notOpened: "CawCo wasn't opened to your network",
  /** The machine window's command way, while the hub answers here alone. */
  commandNeedsIt: "The new machine has to reach CawCo over your network.",
  /** The hub's refusal to stop requiring pairing. */
  pairingStays:
    "This hub always requires paired devices. To let a browser in, run cawco open on the hub's computer.",
  /** The hub's refusals of an opening. */
  fixedByHost:
    "This hub's address is set by HOST where it is started. Change it there.",
  notAService:
    "This hub was started by hand. Start it with HOST=0.0.0.0 to open it to your network.",
  /** The phone's section, before any device can reach the hub. */
  phoneFirst:
    "Open CawCo to your network, then open the app and approve its code.",
};
