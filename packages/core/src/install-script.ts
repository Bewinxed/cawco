import { GITHUB_API_VERSION } from "@cawco/providers/github/client";
import { AGENT_BUNDLE, AGENT_BUNDLE_EXECUTABLE } from "./agent-bundle";
import { BROWSER_GATE_PORT } from "./browser";
import { CAWCO_ENV } from "./cawco-env";
import { INSTALL_CODE_ENV, INSTALLER_CONTRACT } from "./install";
import { INSTALL_STEP_PREFIX } from "./join";
import {
  CAWCO_HUB_PORT,
  CAWCO_LOCAL_DASHBOARD_PORT,
  CAWCO_MCP_DEFAULT_PORT,
} from "./ports";
import { RELEASE_PUBLIC_KEY } from "./release-key";
import { shellQuote } from "./shell-quote";
import { connectWords } from "./words/connect";
import { hubDatabaseWords } from "./words/hub-database";
import { systemProgram } from "./workspace-needs";

/** What a hub's script installs: the hub it joins, the build it offers its fleet, and the command route's code. */
export interface InstallJoin {
  /** The command route's install's one-time code (hub installs.ts). */
  code?: string;
  hub: string;
  /** The build the hub offers its fleet: its update channel, and that channel's newest (hub binary-updates.ts `offer`). */
  offer: { channel: "stable" | "nightly"; version: string };
}

/** What differs between the two installers, each a piece of the one script below, whole lines ending in a newline or nothing at all. */
interface Flavour {
  /** A machine that has CawCo already. */
  alreadyHere: string;
  /** Between the install and `binary-welcome`. */
  beforeWelcome: string;
  /** What the run opens once it is one that installs. */
  begins: string;
  channel: string;
  checksChannel: string;
  /** What it says after everything. */
  ends: string;
  /** What it says once what a failure made is gone. */
  lastWords: string;
  names: string;
  /** Says a failure's end to whoever waits on it, by `$status`. */
  reportsEnd: string;
  /** The same once CawCo is installed. */
  reportsInstalled: string;
  /** `step`, `tell` and `fail`: how each line is said. */
  says: string;
  /** Sets ROLE and the arguments of `binary-install`. */
  setup: string;
  title: string;
  /** A build older than this installer. */
  tooOld: string;
  /** The arguments `binary-welcome` takes besides its role. */
  welcomes: string;
}

/** A hub's script: its hub reads every line. */
const joining = ({ code, hub, offer }: InstallJoin): Flavour => ({
  title: "Adds this machine to a CawCo fleet.",
  names: `  HUB=${shellQuote(hub)}
`,
  channel: `  CHANNEL=${shellQuote(offer.channel)}
  OFFERED=${shellQuote(offer.version)}
`,
  checksChannel: "",
  says: `${
    code
      ? `  CODE=${shellQuote(code)}
  export ${INSTALL_CODE_ENV}="$CODE"
`
      : ""
  }  say() { printf '${INSTALL_STEP_PREFIX}%s\\n' "$*"; }
  # Each step, for the hub that reads them.
  step() { say "$1"; }
  tell() { say "$1"; }
  fail() { FAILED="$(reason "$*")"; printf 'cawco: %s\\n' "$FAILED" >&2; exit 1; }
${
  code
    ? `  # The hub hears how this ended, whichever way: the install it belongs to is waiting.
  report_end() {
    curl -fsS -m 10 -o /dev/null --data-urlencode "status=$1" --data-urlencode "said=$FAILED" --data-urlencode "host=$(uname -n 2>/dev/null || :)" "$HUB/api/installs/code/$CODE/ended" 2>/dev/null || :
  }
`
    : ""
}`,
  reportsEnd: code
    ? `    report_end "$status"
`
    : "",
  reportsInstalled: code
    ? `      report_end 0
`
    : "",
  lastWords: "",
  alreadyHere: `    if [ "$installed" = "$OFFERED" ]; then
      say "CawCo $OFFERED, the build this hub offers, is installed; joining the hub at $HUB again"
      "$ROOT/current/$EXE" binary-rejoin --hub "$HUB" </dev/null
      return 0
    fi
    say "moving this machine from CawCo \${installed:-of an unknown version} to the build this hub offers, CawCo $OFFERED on its $CHANNEL channel"
    UPGRADE_FROM="\${installed:-unknown}"
    PREV_CURRENT="$(readlink "$ROOT/current" 2>/dev/null || :)"
    PREV_KEEPER="$(readlink "$ROOT/keeper" 2>/dev/null || :)"
`,
  begins: "",
  tooOld: "",
  setup: `  say "joining $HUB"
  ROLE=agent
  set -- --hub "$HUB" --channel "$CHANNEL"
`,
  beforeWelcome: `  # A build this hub still offers from before it had the step below.
  [ "\${CONTRACT:-1}" -ge ${INSTALLER_CONTRACT} ] || return 0
`,
  welcomes: "",
  ends: "",
});

/** A first hub's script: a person reads it, and a log takes the rest. */
const FIRST: Flavour = {
  title: "Installs this machine as your first CawCo hub, dashboard and agent.",
  names: "",
  channel: `  CHANNEL="\${CAWCO_CHANNEL:-stable}"
`,
  checksChannel: `  case "$CHANNEL" in stable|nightly) ;; *) fail "CAWCO_CHANNEL must be stable or nightly." ;; esac
`,
  says: `  # The rest of what happens, once this run begins one.
  LOG=""
  # The database of a hub that was here, once this run is one that installs: no failure takes it away.
  KEPT=""
  log() { [ -z "$LOG" ] || printf '%s\\n' "$*" >> "$LOG"; }
  # A step the person waits on ($2), and one that is over before they could read it ($1 alone).
  step() { log "$1"; [ -z "\${2:-}" ] || printf '%s\\n' "$2"; }
  tell() { log "$1"; printf '%s\\n' "$1"; }
  fail() { FAILED="$(reason "$*")"; log "$*"; printf 'cawco: %s\\n' "$FAILED" >&2; exit 1; }
`,
  reportsEnd: "",
  reportsInstalled: "",
  lastWords: `    if [ -n "$KEPT" ]; then
      # A nightly's data may be newer than stable's newest: the hub's own record says it was on nightly (core
      # paths/hub.ts hubUpdatePolicyPath), and for one that left nightly since, stable's newest has just refused its data.
      # Its updates stay on the channel it chose.
      back=sh
      ! grep -q '"channel":"nightly"' "$(dirname "$KEPT")/update-policy.json" 2>/dev/null || back="CAWCO_CHANNEL=nightly sh"
      if [ "$CHANNEL" = stable ] && [ -z "$RELEASE_HOST" ] \\
        && grep -qF ${hubDatabaseWords.refusals.map((said) => `-e ${shellQuote(said)}`).join(" ")} "$LOG"; then
        back="CAWCO_CHANNEL=nightly sh"
      fi
      printf '%s\\n' "${connectWords.dataKept("curl -fsSL https://cawco.dev/install.sh | $back")}" >&2
    fi
    [ -z "$LOG" ] || printf 'The full output is in %s\\n' "$LOG" >&2
`,
  alreadyHere: `    channel="$(sed -n 's/.*"channel":"\\([^"]*\\)".*/\\1/p' "$ROOT/update-state.json" 2>/dev/null || :)"
    printf 'CawCo %s is already installed on this machine (channel: %s).\\n' "\${installed:-unknown}" "\${channel:-not reported yet}"
    printf '%s\\n' ${shellQuote(connectWords.alreadyInstalled)}
    return 0
`,
  begins: `  LOG="\${XDG_STATE_HOME:-$HOME/.local/state}/cawco/install.log"
  mkdir -p "$(dirname "$LOG")"
  : > "$LOG"
  # Where a hub keeps its database (core paths/hub.ts hubDbPath).
  if [ "$OS" = darwin ]; then db="$HOME/Library/Application Support/cawco/cawco.db"; else db="$(dirname "$ROOT")/cawco.db"; fi
  db="\${CAWCO_DB_PATH:-$db}"
  [ ! -f "$db" ] || KEPT="$db"
`,
  tooOld: `  [ "\${CONTRACT:-1}" -ge ${INSTALLER_CONTRACT} ] || fail "The newest $CHANNEL release, CawCo $VERSION, is older than this installer, which can't set it up. Nothing was installed. Try again after the next release."
`,
  setup: `  ${CAWCO_ENV.localDashboardPort}="\${${CAWCO_ENV.localDashboardPort}:-${CAWCO_LOCAL_DASHBOARD_PORT}}"
  ${CAWCO_ENV.hubPort}="\${${CAWCO_ENV.hubPort}:-${CAWCO_HUB_PORT}}"
  export ${CAWCO_ENV.localDashboardPort} ${CAWCO_ENV.hubPort}
  # A hub already on this network or tailnet: this machine joins it unless a person says to start another.
  FOUND="$("$ROOT/current/$EXE" binary-find-hub </dev/null 2>>"$LOG" || :)"
  if [ -n "$FOUND" ]; then
    tell "a CawCo hub is already running at $FOUND"
    if [ -n "$ASK" ]; then
      ask_yes "Start a second, separate hub anyway? (No joins that one.)" && FOUND=""
    else
      tell "this is not a terminal, so this machine starts its own hub. To join that one instead, run: curl -fsSL $FOUND/install.sh | sh"
      FOUND=""
    fi
  fi
  if [ -n "$FOUND" ]; then
    step "joining $FOUND" "Joining \${FOUND}…"
    ROLE=agent
    set -- --hub "$FOUND" --channel "$CHANNEL" --log "$LOG"
  else
    step "starting the hub, dashboard and agent" "Starting CawCo…"
    ROLE=hub
    set -- --hub "http://127.0.0.1:$${CAWCO_ENV.hubPort}" --channel "$CHANNEL" --log "$LOG"
    [ "\${CAWCO_AUTO_UPDATE:-1}" = 0 ] || set -- "$@" --auto-update
  fi
`,
  beforeWelcome: "",
  welcomes: ' --log "$LOG"',
  ends: `  [ "$ROLE" = hub ] || printf 'This machine joined the hub at %s. Open that hub'"'"'s dashboard to see it.\\n' "$FOUND"
`,
};

/**
 * The one installer, for a first machine or a machine joining a hub: it
 * installs the signed binary release of a channel and nothing else. It needs
 * only `curl`, `tar`, a SHA-256 tool and `openssl` (which it installs on Linux
 * through the system's package manager, showing the command); no git, Bun or
 * Node. It checks the manifest's ECDSA P-256 signature against the public key
 * written into this text and the archive's checksum against the signed
 * manifest.
 *
 * Everything is inside `main`, called on the last line, so a download cut short
 * runs nothing. Every check (platform, tools, service manager, lingering, the
 * signature and checksums) happens before the first file is placed; what is
 * fetched stands in a folder of this run's own until then. Any failure
 * removes what this run created, until CawCo is installed and
 * up (`binary-install` ended well). That is the end of it: what comes after,
 * the offer of an agent and the page opened (`binary-welcome`), can be
 * stopped or fail and CawCo stays. Run on a machine that already
 * has CawCo it reports the installed version and changes nothing, so it puts
 * no earlier version back, except that the hub's own script moves a machine
 * joined to a different hub.
 *
 * One user has one CawCo: its services have fixed names under the user's
 * service manager (agent service-manager/names.ts), whatever folder they were
 * installed from, so a second install from another folder would stop the
 * first's and its undo would remove them. What the service manager holds under
 * those names is read before anything is written or joined, and an install
 * that is not this folder's is said and left alone, unless its folder is
 * gone: services left behind are replaced. Another user's CawCo has services
 * of its own, and its agent the ports this one's would need. The build asks
 * the same of the names itself before it touches one (agent
 * service-manager/install.ts `refuseOthers`), an undo's `service uninstall`
 * included.
 *
 * A first hub's script is read by a person, so it says each step it waits on
 * and what needs them, and writes the rest to a log whose path a failure
 * prints. A hub's script is read by that hub (hub installs.ts), which takes
 * its steps from its output and shows the person the whole of it, so it says
 * everything.
 *
 * A hub's script (`join`), whichever way the machine joins (the dashboard's
 * command, an SSH add, the line a first install prints for a hub it found),
 * leaves the machine on the build the hub offers its fleet, its update
 * channel's newest (hub binary-updates.ts `offer`), joined to this hub,
 * whatever the machine ran and was joined to: the channel and the build are
 * the offer's and nothing else's, so no way of joining can drift from
 * another. A machine on that build already joins again (`binary-rejoin`),
 * before any check a download needs; any other build is replaced by the
 * channel's newest, installed as a first install is. Should that install
 * fail once its setup began, the machine stays on the new build: removing
 * it would leave the machine with no CawCo at all, where it had one before.
 *
 * The command route's script (`join.code`, hub installs.ts) carries its
 * install's one-time code: it hands it to `cawco binary-install` (whose join
 * wait names it to the hub, which admits that machine), and says its end to
 * the hub however it ends: its exit status, its refusal's words, and the
 * host it ran on.
 *
 * A first hub's script (no `join`) installs the stable channel, or the one
 * `CAWCO_CHANNEL` names, with automatic updates on unless
 * `CAWCO_AUTO_UPDATE=0`. Where the hub answers is the binary's to say (cli
 * binary-install.ts `settleListens`): a build from before it could is refused
 * before any of it starts (install.ts `INSTALLER_CONTRACT`).
 *
 * `origin` is the GitHub repository releases are published to. `releaseHost`
 * and `publicKey` exist so a proof can stand a local folder and a throwaway
 * key in for them; a real installer takes the embedded key.
 */
export const generateInstallScript = ({
  origin,
  publicKey = RELEASE_PUBLIC_KEY,
  releaseHost,
  join,
}: {
  origin: string;
  publicKey?: string;
  releaseHost?: string;
  /** A hub's script: the hub, the build it offers its fleet, and the command route's one-time code. */
  join?: InstallJoin;
}): string => {
  if (!publicKey) {
    throw new Error(
      "No release public key is embedded: an installer cannot be generated before publishing is enabled. Set RELEASE_PUBLIC_KEY in packages/core/src/release-key.ts."
    );
  }
  const flavour = join ? joining(join) : FIRST;
  return `#!${systemProgram("sh")}
# ${flavour.title}
set -eu
umask 077

main() {
${flavour.names}  REPO=${shellQuote(origin)}
  PUBLIC_KEY=${shellQuote(publicKey)}
  RELEASE_HOST=${shellQuote(releaseHost ?? "")}
  RELEASE_HOST="\${CAWCO_RELEASE_HOST:-$RELEASE_HOST}"
${flavour.channel}
  ROOT="\${XDG_DATA_HOME:-$HOME/.local/share}/cawco/binary"
  BIN_LINK="$HOME/.local/bin/cawco"
  WORK=""
  CREATED_DATA=0
  CREATED_ROOT=0
  CREATED_VERSION=""
  SETUP_BEGAN=0
  # CawCo is installed and up: from here on nothing takes it back.
  INSTALLED=0
  LINGER_ENABLED=0
  # A join onto a machine that has CawCo: the build it ran, and its links, until the offered one replaces it.
  UPGRADE_FROM=""
  PREV_CURRENT=""
  PREV_KEEPER=""
  FAILED=""
  # Why a step failed: what it says of itself ($1), or that the disk CawCo goes on is full, when it says so or next to
  # nothing is free there (under 1 MB, as agent disk-full.ts has it).
  reason() {
    free="$(df -Pk "$ROOT" 2>/dev/null | sed -n '2s/.* \\([0-9][0-9]*\\)  *[0-9]*% .*/\\1/p')"
    case "$1" in
      *ENOSPC*|*EDQUOT*|*"o space left on device"*|*"isk quota exceeded"*) free=0 ;;
    esac
    if [ "\${free:-1024}" -lt 1024 ]; then
      printf '%s' "${connectWords.diskFull('$(dirname "$ROOT")')}"
    else
      printf '%s' "$1"
    fi
  }
${flavour.says}
  # Whatever this run created is removed if it does not finish; before the
  # first file is placed there is nothing to remove. A machine that had
  # CawCo gets its build's links back until the new build's setup begins,
  # and keeps the new build from then on.
  undo() {
    status=$?
    if [ "$INSTALLED" = 1 ]; then
${flavour.reportsInstalled}      [ "$status" = 0 ] || printf '\\nCawCo is installed. To open it, run: %s open\\n' "$BIN_LINK"
      return 0
    fi
${flavour.reportsEnd}    [ "$status" != 0 ] || return 0
    set +e
    if [ -n "$UPGRADE_FROM" ]; then
      if [ "$SETUP_BEGAN" = 0 ]; then
        [ -z "$PREV_CURRENT" ] || ln -sfn "$PREV_CURRENT" "$ROOT/current"
        [ -z "$PREV_KEEPER" ] || ln -sfn "$PREV_KEEPER" "$ROOT/keeper"
        [ -z "$CREATED_VERSION" ] || rm -rf "$ROOT/versions/$CREATED_VERSION" "$(dirname "$ROOT")/runtime/$CREATED_VERSION"
      fi
      [ -z "$WORK" ] || rm -rf "$WORK"
      return 0
    fi
    if [ "$SETUP_BEGAN" = 1 ] && [ -n "$CREATED_VERSION" ]; then
      "$ROOT/versions/$CREATED_VERSION/$EXE" service uninstall >/dev/null 2>&1
    fi
    if [ "$CREATED_DATA" = 1 ]; then
      # CawCo's data folder was this run's, with whatever its build wrote there as it was asked what it is.
      rm -rf "$(dirname "$ROOT")"
    elif [ "$CREATED_ROOT" = 1 ]; then
      rm -rf "$ROOT" "$(dirname "$ROOT")/runtime/$CREATED_VERSION"
    elif [ -n "$CREATED_VERSION" ]; then
      rm -rf "$ROOT/versions/$CREATED_VERSION" "$(dirname "$ROOT")/runtime/$CREATED_VERSION" "$ROOT/current" "$ROOT/keeper" "$ROOT/run" "$ROOT/installation.json" "$ROOT/update-state.json"
    fi
    # CawCo's command goes with the CawCo it leads to, whether this run made it or found it leading nowhere.
    case "$(readlink "$BIN_LINK" 2>/dev/null || :)" in
      */cawco/binary/current/*) [ -e "$BIN_LINK" ] || rm -f "$BIN_LINK" ;;
    esac
    [ "$LINGER_ENABLED" = 0 ] || loginctl disable-linger "$(id -un)" >/dev/null 2>&1
    # With the folders it was made in, where nothing else is in them.
    [ -z "$WORK" ] || { rm -rf "$WORK"; rmdir "$ROOT/versions" "$ROOT" "$(dirname "$ROOT")/runtime" "$(dirname "$ROOT")" 2>/dev/null; }
${flavour.lastWords}  }
  trap undo EXIT
  # A signal ends the script through its exit, so what it made goes too: a shell killed by one runs no EXIT trap (dash).
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap '' HUP

  case "$(uname -s)" in
    Linux) OS=linux ;;
    Darwin) OS=darwin ;;
    *) fail "CawCo runs on Linux and macOS." ;;
  esac
  # What a release archive holds and a build's folder versions/<v> keeps (TOP), and the build's executable in it
  # (EXE): on macOS the signed bundle, exactly as the release signed it, the only place macOS lets it run.
  if [ "$OS" = darwin ]; then
    TOP=${shellQuote(AGENT_BUNDLE)}
    EXE=${shellQuote(AGENT_BUNDLE_EXECUTABLE)}
  else
    TOP=cawco
    EXE=cawco
  fi

  ask_yes() {
    [ -t 1 ] && (: </dev/tty) 2>/dev/null || return 1
    printf '%s [y/N] ' "$1" >/dev/tty
    read -r answer </dev/tty || return 1
    case "$answer" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
  }

  # The names of CawCo's services are the user's, whichever folder they run from: a CawCo in another folder that has
  # them is left alone, and nothing is written before that is known. What a service runs says whose it is: a release's
  # folder, or a checkout's script. One whose folder is gone left its services behind, and this install replaces them.
  same_folder() {
    [ "$1" = "$2" ] || { [ -d "$1" ] && [ -d "$2" ] && [ "$(cd "$1" && pwd -P)" = "$(cd "$2" && pwd -P)" ]; }
  }
  # The agent the service manager holds is this folder's, or one left behind: the ports it holds are this install's.
  OURS=0
  refuse_others() {
    for service in hub preview dashboard agent; do
      loaded=1
      if [ "$OS" = darwin ]; then
        if held="$(launchctl print "gui/$(id -u)/dev.cawco.$service" 2>/dev/null)"; then
          file="$(printf '%s\\n' "$held" | sed -n 's|^[[:space:]]*path = ||p' | head -n 1)"
        else
          # Not loaded now (stopped, or an update is putting it back): launchd loads it at login from the account's
          # own home, whatever HOME says here.
          loaded=0
          eval "file=~$(id -un)/Library/LaunchAgents/dev.cawco.$service.plist"
          [ -f "$file" ] || continue
          held="$(sed -n 's|^[[:space:]]*<string>\\(.*\\)</string>$|\\1|p' "$file" | sed 's/&lt;/</g;s/&gt;/>/g;s/&amp;/\\&/g')"
        fi
      else
        held="$(XDG_RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" systemctl --user show -p FragmentPath -p ExecStart "cawco-$service.service" 2>/dev/null)" || continue
        file="$(printf '%s\\n' "$held" | sed -n 's|^FragmentPath=||p' | head -n 1)"
        [ -n "$file" ] || continue
        held="$(printf '%s\\n' "$held" | sed -n 's|^ExecStart={.* argv\\[\\]=\\(.*\\) ; ignore_errors=.*|\\1|p' | tr ' ' '\\n')"
      fi
      from="$(printf '%s\\n' "$held" | sed -n -e 's|^[[:space:]]*\\(/.*/cawco/binary\\)/run$|\\1|p' -e 's|^[[:space:]]*\\(/.*/cawco/binary\\)/versions/.*|\\1|p' | head -n 1)"
      if [ -n "$from" ]; then
        runs="$from/run"
      else
        runs="$(printf '%s\\n' "$held" | sed -n 's|^[[:space:]]*\\(/.*\\.[jt]s\\)$|\\1|p' | head -n 1)"
        case "$runs" in
          */apps/dashboard/*) from="\${runs%/apps/dashboard/*}" ;;
          *) from="\${runs%/packages/*}" ;;
        esac
      fi
      if [ -n "$from" ] && same_folder "$from" "$ROOT"; then
        [ "$loaded" = 0 ] || OURS=1
      elif [ -n "$runs" ] && [ ! -e "$runs" ]; then
        [ "$loaded$service" != 1agent ] || OURS=1
      else
        from="\${from:-\${file:-dev.cawco.$service}}"
        fail "${connectWords.otherInstall("$from")}"
      fi
    done
  }
  refuse_others

  # A machine that has CawCo is not updated here: one way to update, and it is
  # the app. Joining a hub is the exception: it moves the machine to the build
  # the hub offers, once that build is known (below).
  if [ -f "$ROOT/installation.json" ]; then
    installed="$(sed -n 's/.*"installedVersion":"\\([^"]*\\)".*/\\1/p' "$ROOT/installation.json")"
${flavour.alreadyHere}  fi
${flavour.begins}
  case "$(uname -m)" in
    x86_64|amd64) ARCH=x64 ;;
    arm64|aarch64) ARCH=arm64 ;;
    *) fail "CawCo has builds for x86_64 and arm64 machines; this one is $(uname -m)." ;;
  esac
  TARGET="$OS-$ARCH"
${flavour.checksChannel}
  for tool in curl tar; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is needed to download CawCo and this machine has none. Install it with the system's package manager, then run this again."
  done
  if command -v sha256sum >/dev/null 2>&1; then
    sha256_of() { sha256sum "$1" | cut -d ' ' -f 1; }
  elif command -v shasum >/dev/null 2>&1; then
    sha256_of() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
  else
    fail "A SHA-256 tool (sha256sum or shasum) is needed to check the download and this machine has none."
  fi

  # The service manager and lingering are checked before anything is placed.
  if [ "$OS" = linux ]; then
    [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1 || fail "this machine is not running systemd; CawCo needs systemd user services."
    USER_NAME="$(id -un)"
    if [ "$(loginctl show-user "$USER_NAME" --property=Linger --value 2>/dev/null)" != yes ]; then
      if loginctl enable-linger "$USER_NAME" 2>/dev/null; then
        LINGER_ENABLED=1
        step "turned on persistent user services for $USER_NAME"
      else
        tell "persistent user services are off for $USER_NAME, so CawCo would stop when you log out. The command to turn them on is: sudo loginctl enable-linger $USER_NAME"
        if ask_yes "Run that command now?" && sudo loginctl enable-linger "$USER_NAME"; then
          LINGER_ENABLED=1
        else
          fail "persistent user services are off, so systemd would stop CawCo when your last session closes. Run: sudo loginctl enable-linger $USER_NAME, then run this again. Nothing was installed."
        fi
      fi
      # With no session there was no user manager to ask until now.
      refuse_others
    fi
  else
    command -v launchctl >/dev/null 2>&1 || fail "launchctl is missing; CawCo needs launchd on a Mac."
  fi

  # Another user's CawCo: its agent holds the ports this one's can't start without, its sessions' gateway and its
  # browsers' gate. curl says 7 where nothing listens.
  if [ "$OURS" = 0 ] && [ -z "$UPGRADE_FROM" ]; then
    for port in "\${${CAWCO_ENV.mcpPort}:-${CAWCO_MCP_DEFAULT_PORT}}" "\${${CAWCO_ENV.browserGatePort}:-${BROWSER_GATE_PORT}}"; do
      answered=0
      curl -s --noproxy '*' -m 5 -o /dev/null "http://127.0.0.1:$port/" || answered=$?
      [ "$answered" = 7 ] || fail "${connectWords.portTaken("$port")}"
    done
  fi

  # An existing command by this name that this installer did not make is left alone.
  if [ -e "$BIN_LINK" ] || [ -L "$BIN_LINK" ]; then
    case "$(readlink "$BIN_LINK" 2>/dev/null || :)" in
      "$ROOT/current/$EXE") ;;
      */cawco/binary/current/"$EXE")
        # Left behind by a CawCo whose folder is gone, it leads nowhere; one that leads somewhere is another's.
        [ ! -e "$BIN_LINK" ] || fail "$BIN_LINK is another CawCo's command. Move it aside, then run this again. Nothing was installed."
        ;;
      *) fail "$BIN_LINK already exists and is not CawCo's. Move it aside, then run this again. Nothing was installed." ;;
    esac
  fi

  # The signature is checked with the system's own openssl. It is never skipped.
  if ! command -v openssl >/dev/null 2>&1; then
    [ "$OS" = linux ] || fail "openssl is missing, though macOS ships one. Install it, then run this again."
    if command -v apt-get >/dev/null 2>&1; then
      INSTALL="apt-get install -y openssl"
    elif command -v dnf >/dev/null 2>&1; then
      INSTALL="dnf install -y openssl"
    elif command -v yum >/dev/null 2>&1; then
      INSTALL="yum install -y openssl"
    elif command -v zypper >/dev/null 2>&1; then
      INSTALL="zypper --non-interactive install openssl"
    elif command -v pacman >/dev/null 2>&1; then
      INSTALL="pacman --noconfirm -S openssl"
    elif command -v apk >/dev/null 2>&1; then
      INSTALL="apk add openssl"
    else
      fail "openssl is missing and no supported package manager was found. Install openssl, then run this again."
    fi
    SUDO=""
    if [ "$(id -u)" != 0 ]; then
      command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null || fail "openssl is missing and installing it needs administrator access. Ask an administrator to run: sudo $INSTALL, then run this again."
      SUDO="sudo "
    fi
    step "installing openssl, to check the release signature; command: $SUDO$INSTALL" "Installing openssl, to check the download: $SUDO$INSTALL"
    if command -v apt-get >/dev/null 2>&1; then
      $SUDO apt-get update >/dev/null || fail "refreshing package indexes failed; run: \${SUDO}apt-get update, then run this again."
    fi
    $SUDO $INSTALL >/dev/null || fail "installing openssl failed; run: $SUDO$INSTALL, then run this again."
  fi

  # The release is fetched and unpacked beside the place its build goes to, so the program is put there by a rename and
  # needs its room once, on that disk. The folder is named by this run's process: what a run that was killed left goes
  # first. It is held open while it is needed, by which a prune of the builds leaves it alone, and removes one that
  # nothing holds (binary-installation.ts \`sortFolders\`).
  for left in "$ROOT"/versions/install.partial-*; do
    [ "\${left##*-}" != "$$" ] && kill -0 "\${left##*-}" 2>/dev/null || rm -rf "$left"
  done
  WORK="$ROOT/versions/install.partial-$$"
  mkdir -p "$WORK" || fail "$WORK could not be made. Nothing was installed."
  exec 9<"$WORK"
  download() { said="$(curl -fsSL --retry 3 --connect-timeout 15 --max-filesize "$3" "$1" -o "$2" 2>&1)" || fail "could not download $1. $said"; }
  GITHUB_API_HEADER="X-GitHub-Api-Version: ${GITHUB_API_VERSION}"

  step "finding the newest $CHANNEL release"
  if [ -n "$RELEASE_HOST" ]; then
    BASE="\${RELEASE_HOST%/}/$CHANNEL"
  else
    SLUG="\${REPO#https://github.com/}"
    if [ "$CHANNEL" = stable ]; then
      TAG="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$REPO/releases/latest" | sed 's|.*/tag/||')" || fail "could not reach $REPO"
    else
      # newestNightly's rule: the nightly-<count>-<commit> tags, highest count first, and the first whose
      # release is published and a pre-release. Release-by-tag serves published releases only, so a draft
      # answers 404 and the next tag is tried. In a release, draft and prerelease follow its author object
      # with no brace between them.
      curl -fsSL --retry 3 --connect-timeout 15 --max-filesize 1048576 -H "$GITHUB_API_HEADER" "https://api.github.com/repos/$SLUG/git/matching-refs/tags/nightly-" -o "$WORK/tags.json" \\
        || fail "could not download the nightly tags"
      TAG=""
      for CANDIDATE in $(grep -o '"ref": *"refs/tags/nightly-[0-9][0-9]*-[0-9a-f][0-9a-f]*"' "$WORK/tags.json" \\
        | sed 's|.*"refs/tags/\\(nightly-\\([0-9]*\\)-[0-9a-f]*\\)"|\\2 \\1|' | sort -rn | cut -d ' ' -f 2); do
        STATUS="$(curl -sSL --retry 3 --connect-timeout 15 --max-filesize 4194304 -H "$GITHUB_API_HEADER" -o "$WORK/release-tag.json" -w '%{http_code}' "https://api.github.com/repos/$SLUG/releases/tags/$CANDIDATE")" \\
          || fail "could not download the $CANDIDATE release"
        case "$STATUS" in
          200) ;;
          404) continue ;;
          *) fail "could not download the $CANDIDATE release (HTTP $STATUS)" ;;
        esac
        if tr -d '\\n' < "$WORK/release-tag.json" | grep -q '"draft": *false,[^{}]*"prerelease": *true'; then
          TAG="$CANDIDATE"
          break
        fi
      done
    fi
    [ -n "\${TAG:-}" ] || fail "no published $CHANNEL release was found at $REPO"
    BASE="$REPO/releases/download/$TAG"
  fi
  download "$BASE/release.json" "$WORK/release.json" 1048576
  download "$BASE/release.json.sig" "$WORK/release.json.sig" 4096

  step "verifying the release signature"
  printf '%s\\n' "$PUBLIC_KEY" > "$WORK/release.pub"
  openssl base64 -d -A -in "$WORK/release.json.sig" -out "$WORK/release.sig" 2>/dev/null \\
    || fail "the release signature is not readable. Nothing was installed."
  openssl dgst -sha256 -verify "$WORK/release.pub" -signature "$WORK/release.sig" "$WORK/release.json" >/dev/null 2>&1 \\
    || fail "the release signature does not match CawCo's release key. Nothing was installed."

  MANIFEST="$(cat "$WORK/release.json")"
  VERSION="$(printf '%s' "$MANIFEST" | sed -n 's/^{"version":"\\([^"]*\\)".*/\\1/p')"
  [ -n "$VERSION" ] || fail "the signed release names no version. Nothing was installed."
  printf '%s' "$MANIFEST" | grep -q "\\"channel\\":\\"$CHANNEL\\"" || fail "the signed release is not on the $CHANNEL channel. Nothing was installed."
  ENTRY="$(printf '%s' "$MANIFEST" | grep -o "{\\"target\\":\\"$TARGET\\",\\"archive\\":\\"[^\\"]*\\",\\"sha256\\":\\"[0-9a-f]*\\",\\"size\\":[0-9]*,\\"binarySha256\\":\\"[0-9a-f]*\\"")" \\
    || fail "The newest CawCo release has no build for $TARGET."
  ARCHIVE="$(printf '%s' "$ENTRY" | sed 's/.*"archive":"\\([^"]*\\)".*/\\1/')"
  ARCHIVE_SHA="$(printf '%s' "$ENTRY" | sed 's/.*"sha256":"\\([0-9a-f]*\\)".*/\\1/')"
  ARCHIVE_SIZE="$(printf '%s' "$ENTRY" | sed 's/.*"size":\\([0-9]*\\).*/\\1/')"
  BINARY_SHA="$(printf '%s' "$ENTRY" | sed 's/.*"binarySha256":"\\([0-9a-f]*\\)".*/\\1/')"

  step "downloading CawCo $VERSION for $TARGET" "Downloading CawCo \${VERSION}…"
  download "$BASE/$ARCHIVE" "$WORK/$ARCHIVE" "$ARCHIVE_SIZE"
  [ "$(sha256_of "$WORK/$ARCHIVE")" = "$ARCHIVE_SHA" ] || fail "the download does not match the signed checksum. Nothing was installed."
  mkdir "$WORK/extract"
  said="$(LC_ALL=C tar -xzf "$WORK/$ARCHIVE" -C "$WORK/extract" "$TOP" 2>&1)" || fail "the download could not be unpacked. Nothing was installed. $said"
  [ "$(sha256_of "$WORK/extract/$EXE")" = "$BINARY_SHA" ] || fail "the unpacked program does not match the signed checksum. Nothing was installed."
  rm -f "$WORK/$ARCHIVE"

  # Everything is checked; from here on a failure removes what this run created: CawCo's folders too, where they hold
  # this run's own one alone. Looked at now, not before the download: another install may have ended since.
  step "installing CawCo $VERSION into $ROOT"
  if [ "$(ls -A "$ROOT/versions")" = "\${WORK##*/}" ] && [ "$(ls -A "$ROOT")" = versions ]; then
    CREATED_ROOT=1
    [ "$(ls -A "$(dirname "$ROOT")")" != binary ] || CREATED_DATA=1
  fi
  # A build folder this machine already had (an update fetched it) is never this run's to remove.
  [ -n "$UPGRADE_FROM" ] && [ -d "$ROOT/versions/$VERSION" ] || CREATED_VERSION="$VERSION"
  {
    mkdir -p "$ROOT/versions/$VERSION" "$HOME/.local/bin" \\
      && mv "$WORK/extract/$TOP" "$ROOT/versions/$VERSION/$TOP" \\
      && chmod 700 "$ROOT/versions/$VERSION/$EXE" \\
      && cp "$WORK/release.json" "$ROOT/versions/$VERSION/release.json" \\
      && printf '{"signature":"%s"}\\n' "$(cat "$WORK/release.json.sig")" > "$ROOT/versions/$VERSION/release.signature.json" \\
      && ln -sfn "versions/$VERSION" "$ROOT/current" \\
      && ln -sfn "versions/$VERSION" "$ROOT/keeper" \\
      && ln -sf "$ROOT/current/$EXE" "$BIN_LINK"
  } || fail "CawCo could not be put in its place, $ROOT. Nothing was installed."
  exec 9<&-
  rm -rf "$WORK"
  # What this build's setup takes of an installer: read from where it runs, nothing of it started yet. This first start
  # writes the build's own files beside it, and has no answer where the disk has no room for them; a build from before
  # it could answer has none either, and says nothing of a disk.
  said="$(LC_ALL=C "$ROOT/current/$EXE" build-info </dev/null 2>&1)" || [ "$(reason "$said")" = "$said" ] || fail "$said"
  CONTRACT="$(printf '%s\\n' "$said" | sed -n 's/.*"installer":\\([0-9]*\\).*/\\1/p')"
${flavour.tooOld}
  ASK=""
  if [ -t 1 ] && (: </dev/tty) 2>/dev/null; then ASK=--ask; fi

${flavour.setup}  [ -z "$RELEASE_HOST" ] || set -- "$@" --release-host "$RELEASE_HOST"
  SETUP_BEGAN=1
  "$ROOT/current/$EXE" binary-install "$ROLE" "$@" --installer ${INSTALLER_CONTRACT} </dev/null
  INSTALLED=1

${flavour.beforeWelcome}  # An agent where there is none, and the way to CawCo. Whatever becomes of it, CawCo is installed.
  set -- "$ROLE"${flavour.welcomes}
  if [ -n "$ASK" ]; then
    "$ROOT/current/$EXE" binary-welcome "$@" --ask </dev/tty || :
  else
    "$ROOT/current/$EXE" binary-welcome "$@" </dev/null || :
  fi
${flavour.ends}}

main "$@"
`;
};
