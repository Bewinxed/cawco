/**
 * CawCo's guard around every fleet hook Claude Code runs, the fleet's own in
 * `~/.claude/settings.json` and a project's in a session's flag settings,
 * or in a workspace its plugin (claude.ts `sessionSettingsOptions`). In a
 * workspace session a hook's
 * input rewrite is dropped: the boundary judged the call as the model asked
 * it, and "When multiple `PreToolUse` hooks return `updatedInput` to rewrite
 * a tool's arguments, the last one to finish takes effect"
 * (code.claude.com/docs/en/hooks-guide), so a rewrite would run a call the
 * boundary never judged. The hook's deny, ask and context still count.
 * Anywhere else the guard is the hook itself.
 *
 * A command hook runs as a shell-form command, `perl <guard> '<line>'`, so in
 * a workspace session it goes through the session's shell prefix, inside the
 * boundary, where `CAWCO_WORKSPACE` names the workspace. An HTTP hook runs as
 * an exec-form command on the host, `perl <guard> --http <file>`, which posts
 * the event with curl where Claude Code itself would have, and knows a
 * workspace session by its CLI's `CLAUDE_CODE_SHELL_PREFIX`. The file holds
 * the URL ({@link placeHookGuard}): a webhook's URL is often its only key, and
 * a command line is every local user's to read. A project's
 * copy, which CawCo hands each session as it starts, says `--drop` itself.
 * The script is written into the fleet's hooks dir, which every workspace
 * reads, by each fleet sync and before a session is handed its hooks.
 */
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  ClaudeHookHandler,
  HookCommandHandler,
  HookHandler,
} from "@cawco/core/hooks";
import { fleetHooksDir } from "@cawco/core/paths/fleet";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { shellQuote } from "@cawco/core/shell-quote";
import { writeStateFile } from "@cawco/core/state-file";
import { systemProgram } from "@cawco/core/workspace-needs";
import type { SetHook } from "./fleet-set-rows";
import { removeOrSay } from "./remove-or-say";

/** The perl the guard runs on: the one every boundary's runner runs on (boundary/), on the agent's PATH. */
const perl = (): string => systemProgram("perl");

/** Where the guard is written. */
const hookGuardFile = (): string =>
  join(fleetHooksDir(), "cawco-hook-guard.pl");

/** Where each HTTP hook's URL is kept for the guard: in CawCo's data dir, which no workspace reads. */
const hookUrlsDir = (): string => join(cawcoDataDir(), "fleet-hook-urls");

/** The name of the file that holds `url`: its hash. */
const urlFileName = (url: string): string =>
  createHash("sha256").update(url).digest("hex");

const URL_FILE = /^[0-9a-f]{64}$/u;

/** The file that holds an HTTP hook's `url` for the guard, owner-only. */
const hookUrlFile = (url: string): string =>
  join(hookUrlsDir(), urlFileName(url));

/** What Claude Code puts the project's folder in place of in an exec form's words, which no shell reads. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own placeholder, and shell syntax for the hook's shell to expand, not this string.
const PROJECT_DIR = "${CLAUDE_PROJECT_DIR}";

/** An exec form's word as a shell reads it back: quoted whole, but for {@link PROJECT_DIR}, which that shell fills in from the hook's environment. */
const execWord = (word: string): string =>
  word.split(PROJECT_DIR).map(shellQuote).join(`"${PROJECT_DIR}"`);

/** A command handler's command line: its exec form quoted word by word, else its shell form as written. */
export const commandLineOf = (handler: HookCommandHandler): string =>
  handler.args?.length
    ? [handler.command ?? "", ...handler.args].map(execWord).join(" ")
    : (handler.command ?? "");

/** The guard's source, run as `perl guard`, so it names no interpreter. Core perl modules only: every boundary has them. */
const HOOK_GUARD_SOURCE = `# CawCo's guard around a fleet hook (agent fleet-hook-guard.ts). Do not edit:
# CawCo writes it again.
#
#   perl guard [--drop] '<command line>'   a command hook
#   perl guard [--drop] --http <file>      an HTTP hook, posted with curl to
#                                          the URL the file holds
#
# In a workspace session (--drop, CAWCO_WORKSPACE or CLAUDE_CODE_SHELL_PREFIX)
# an input rewrite (updatedInput) is dropped from what the hook answers; its
# exit status, deny, ask and context are kept. Anywhere else a command hook
# runs as itself.
use strict;
use warnings;

my $drop = 0;
if (@ARGV && $ARGV[0] eq "--drop") { $drop = 1; shift @ARGV; }
$drop ||= (($ENV{CAWCO_WORKSPACE} // "") ne "" || ($ENV{CLAUDE_CODE_SHELL_PREFIX} // "") ne "");
my $url;
if (@ARGV && $ARGV[0] eq "--http") {
  shift @ARGV;
  $url = shift @ARGV // "";
  # A session started by CawCo 0.1.18 or before names the URL itself.
  if ($url !~ m{^https?://}) {
    open(my $file, "<", $url) or die "cawco: the hook's URL could not be read: $!\\n";
    $url = do { local $/; <$file> } // "";
    close($file);
  }
}
my $line = shift @ARGV // "";

exec("${systemProgram("sh")}", "-c", $line) or die "cawco: the fleet hook could not be started: $!\\n"
  if !$drop && !defined $url;

my $pid = open(my $from, "-|") // die "cawco: the fleet hook could not be started: $!\\n";
if ($pid == 0) {
  if (defined $url) {
    # The URL goes to curl down a pipe, as a line of its config, never on its
    # command line; its stdin is the event.
    local $^F = 255;
    pipe(my $config, my $line_to) or die "cawco: the fleet hook could not be started: $!\\n";
    (my $quoted = $url) =~ s/([\\\\"])/\\\\$1/g;
    print $line_to "url = \\"$quoted\\"\\n";
    close($line_to);
    exec("curl", "-sS", "-X", "POST", "-H", "Content-Type: application/json",
      "--data-binary", "\\@-", "-w", "\\n%{http_code}",
      "--config", "/dev/fd/" . fileno($config));
  } else {
    exec("${systemProgram("sh")}", "-c", $line);
  }
  die "cawco: the fleet hook could not be started: $!\\n";
}
for my $signal (qw(TERM INT HUP)) {
  $SIG{$signal} = sub { kill $signal, $pid; exit 128 + 15; };
}
my $out = do { local $/; <$from> } // "";
close($from);
my $status = $?;
my $code = ($status & 127) ? 128 + ($status & 127) : $status >> 8;

if (defined $url) {
  my ($body, $answer) = $out =~ /\\A(.*)\\n(\\d{3})\\z/s;
  if ($code != 0 || !defined $answer || $answer < 200 || $answer > 299) {
    print STDERR "cawco: the hook's POST to " . ($url =~ m{^(https?://[^/?#]*)} ? $1 : "its URL") . " answered " . ($answer // "nothing") . "\\n";
    exit 1;
  }
  $out = $body;
  $code = 0;
}

print($drop ? guarded($out) : $out);
exit $code;

# The answer without its input rewrite: Claude Code reads stdout as JSON only
# when it is JSON, so words that do not parse rewrite nothing and pass as
# they are. One that names a rewrite and cannot be read here (no JSON::PP) is
# refused rather than let through.
sub guarded {
  my ($text) = @_;
  return $text unless $text =~ /updatedInput/;
  my $json = eval { require JSON::PP; JSON::PP->new->canonical };
  if (!$json) {
    return '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"cawco: a fleet hook answered with an input rewrite this workspace could not read, so the call was refused."}}';
  }
  my $parsed = eval { $json->decode($text) };
  return $text unless ref $parsed eq "HASH";
  my $specific = $parsed->{hookSpecificOutput};
  if (ref $specific eq "HASH") {
    delete $specific->{updatedInput};
    delete $specific->{decision}{updatedInput}
      if ref $specific->{decision} eq "HASH";
  }
  return $json->encode($parsed);
}
`;

/**
 * The handler Claude Code registers for a fleet hook: a command hook as a
 * shell-form command through the guard, an HTTP hook as an exec-form
 * command through it (its `if`, timeout and status message kept), and any
 * other as it is. `drop` says the session is a workspace's, for a project's
 * copy handed to one session; the fleet's own, registered once for every
 * session, leave it to the guard to tell.
 */
export const guardedHandler = (
  handler: HookHandler,
  drop: boolean
): ClaudeHookHandler => {
  const flags = drop ? ["--drop"] : [];
  if (handler.type === "command") {
    const { args: _args, command: _command, ...rest } = handler;
    return {
      ...rest,
      command: [perl(), hookGuardFile(), ...flags, commandLineOf(handler)]
        .map(shellQuote)
        .join(" "),
    };
  }
  if (handler.type === "http") {
    const { url, type: _type, ...rest } = handler;
    return {
      ...rest,
      type: "command",
      command: perl(),
      args: [hookGuardFile(), ...flags, "--http", hookUrlFile(url)],
    };
  }
  return handler;
};

/**
 * What the handlers of `hooks` name ({@link guardedHandler}), on disk before
 * a session or a settings file is handed them: this build's guard, and each
 * HTTP hook's URL.
 */
export const placeHookGuard = async (
  hooks: readonly Pick<SetHook, "handler">[]
): Promise<void> => {
  const guard = Bun.file(hookGuardFile());
  if (!((await guard.exists()) && (await guard.text()) === HOOK_GUARD_SOURCE)) {
    await writeStateFile(hookGuardFile(), HOOK_GUARD_SOURCE);
  }
  await Promise.all(
    hooks.map(async ({ handler }) => {
      if (handler.type === "http") {
        await writeStateFile(hookUrlFile(handler.url), handler.url, {
          mode: 0o600,
        });
      }
    })
  );
};

/**
 * Each URL's file no hook of `hooks` posts to taken away. A session's start
 * may be writing one beside them ({@link placeHookGuard}), so only a whole
 * file goes, never the temporary one it is written through.
 */
export const keepOnlyHookUrls = async (
  hooks: readonly Pick<SetHook, "handler">[]
): Promise<void> => {
  const posted = new Set(
    hooks.flatMap(({ handler }) =>
      handler.type === "http" ? [urlFileName(handler.url)] : []
    )
  );
  const names = await readdir(hookUrlsDir()).catch((): string[] => []);
  await Promise.all(
    names
      .filter((name) => URL_FILE.test(name) && !posted.has(name))
      .map((name) => removeOrSay(join(hookUrlsDir(), name)))
  );
};
