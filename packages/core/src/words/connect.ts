/**
 * Add machine's words: the window's controls, its output's, and what the
 * hub and the installer say to a machine on its way in. The dashboard, the
 * hub and the install script render them from here.
 */
import { configurePage } from "./configure";

export const connectWords = {
  /** Stops an install that runs, and confirms the stop. */
  stopInstall: "Stop install",
  /** Takes a failed or ended install off the band. */
  removeInstall: "Remove install",
  /** Opens a running or ended install's output in its sheet. */
  openOutput: "Open output",
  /** Closes the output's sheet. */
  closeOutput: "Close output",
  /** The copy button once its command is copied, while the hub listens for it (an ellipsis breathes after it). */
  copiedListening: "Copied, listening for it",
  /** The same button's name for a screen reader. */
  copiedListeningLabel: "Copied. Listening for it",
  /** By a command, when the hub's addresses couldn't be read. */
  noCommandYet: "Couldn't read the addresses",
  /** While they are being read. */
  readingAddresses: "Reading the hub's addresses…",
  /** Read, and there is none: what is missing, its way on, and the command box's and the button's words. */
  noAddress:
    "The hub has no address another machine can reach. Connect the hub's machine to a network, and its address shows here.",
  noCommandNoAddress: "No command until the hub has an address",
  waitsForAnAddress: "Waits for the hub to have an address",
  /** Its address is there, and the line's code isn't yet. */
  gettingCommand: "Getting the command…",
  /** What a machine the person refused hears, then and at every register after. */
  machineRefused: "The person refused this machine.",
  /** The install script on a machine that already runs CawCo. */
  alreadyInstalled:
    "Nothing was changed. Install updates in the CawCo app; this installer can't put an earlier version back.",
  /** The install script failed where a hub was before: no CawCo is installed, and that hub's database is there. `command`: the install line, on the channel it was on. */
  dataKept: (command: string) =>
    `CawCo isn't installed now. Your data is kept. To bring CawCo back, run: ${command}`,
  /** An install, or a service command, that would take the services of a CawCo it didn't install: from another user folder, or a checkout. */
  otherInstall: (where: string) =>
    `Another CawCo is already installed for this user on this computer, in ${where}. Both would have the same services, so this one would take its place. That one was left as it is, and nothing was changed. To use it, open a new terminal and run: cawco open. To put this one in its place, run there: cawco service uninstall, which stops that one and keeps its data. Then run this again.`,
  /** An install on a computer where something already holds the port every CawCo's agent answers its sessions on: another user's CawCo, as a rule. */
  portTaken: (port: string) =>
    `Something on this computer already uses port ${port}, which CawCo needs. If another user of this computer runs CawCo, the computer has one already: use that one. If it is another program, stop it, then run this again. Nothing was installed.`,
  /** An install stopped by a disk with no room left. The 1 GB: the download, the program unpacked from it and the files it writes at its first start come to about 700 MB, and its data follows. */
  diskFull: (folder: string) =>
    `Not enough disk space. CawCo needs about 1 GB free in ${folder}. Free some space, then run this again. Nothing was installed.`,
  /** What a machine the hub admitted before hears when its connection doesn't hold that machine's key: a second CawCo on the computer, or one that lost its key. */
  keyNotProven: (host: string) =>
    `${host} is in this fleet already, and this CawCo doesn't hold the key it joined with. If another user of that computer runs CawCo, that one is the machine in the fleet, and it was left as it is: a computer joins once. If the computer lost its key, as a reinstall does, remove it from Machines and admit it again, or add it again over SSH.`,
  /** An install whose own agent keeps ending before it joins: how, the last thing it said, and where the rest is read, when it outlives the install. */
  agentKeepsEnding: ({
    how,
    said,
    read,
  }: {
    how: string;
    said?: string;
    read?: string;
  }) =>
    `CawCo's agent doesn't stay up on this machine, so it can't join: ${how}. ${
      said
        ? `The last thing it said: "${said}". Fix what that names, then run this again.`
        : "What it said can't be read here. Run this again, and if it ends the same way, report it."
    }${read ? ` Its log: ${read}` : ""}`,
  /** Where the builds the fleet runs are chosen. */
  updatesPlace: configurePage("updates"),
  /** Its every way in: the button, the window's first title, its Needs you row ("Add machine · over SSH"). */
  addMachine: "Add machine",
  addMachineOver: (way: string) => `Add a machine ${way}`,
  /** The empty fleet's line, under "No machines yet": why, and what to do. */
  noMachinesLine:
    "Install the daemon on a machine to connect it over your tailnet.",
  /** The window's two ways in, each a tab. */
  overSsh: "Over SSH",
  overSshMeta: "The hub signs in and installs",
  byCommand: "By a command",
  byCommandMeta: "Run one line in a terminal on it",
  /** Over SSH: where the hub reaches it, and what waits. */
  reachItAt: "Reach it at",
  waitsForKey: "Waits for the hub's SSH key",
  typeItAgain: "Type it again: a reload forgets a password",
  showPassword: "Show password",
  hidePassword: "Hide password",
  /** By a command: where it reaches the hub, and what waits. */
  reachesHubAt: "It reaches the hub at",
  waitsForAddresses: "Waits for the hub's addresses",
  alreadyHasCawCo:
    "Already has CawCo? From this hub it's harmless. From another hub it moves here.",
  /** The hub's address by its name on the local network (the hub's join answer). */
  onThisNetwork: "On this network",
  /** A failed install's way on, and what it left. */
  thenRetry: "Then Retry.",
  installerUndoes: "The installer removes what it created when it fails",
  /** Stopping an install whose installer runs. */
  partWayIn:
    "It has signed in and the installer runs; the install may be part-way in.",
};
