/**
 * CawCo's guard around the hooks Claude Code runs that CawCo hands it, for
 * one thing: in a workspace, the call the boundary judged is the call that
 * runs.
 *
 * A hook of {@link CHANGES_CALLS} may answer with the call changed
 * (`updatedInput`, which "replaces the entire input object",
 * code.claude.com/docs/en/hooks). The guard hands the changed call to the
 * workspace's own hook, which asks the judge of it as of any call
 * (boundary/hook-judge.ts `hookScript`), and then to the session's agent,
 * which holds a command to the person's rules as it does one the agent wrote
 * (harnesses/claude-rules-hook.ts `serveRulings`). A call both allow runs as
 * changed, and the guard names the hook on its stderr ({@link CHANGED_CALL}),
 * for the call's row to say (harnesses/claude-changed-calls.ts). One a rule
 * of the person's asks about is asked of them as changed. Any other stays as
 * the agent made it, one no agent answers for among them,
 * and the guard says so on its stderr ({@link KEPT_CALL}), which the session
 * names in its transcript (harnesses/claude.ts). An `allow` given with such
 * a change goes with it, as it was given for the call as changed. The rest
 * of the answer counts: its deny, its ask, its context.
 *
 * It holds for each command and HTTP hook alike ({@link judgedHook}, {@link
 * judgedPost}): the person's, their plugins' (harnesses/claude-plugin-hooks.ts),
 * the fleet's and a repository's. Claude Code starts the guard on the host, as
 * it does the workspace's hook, and the guard starts the hook where it ran
 * without one: through the session's shell prefix, inside the boundary, or
 * for the person's own exec form, as its own program. A hook of any other
 * event runs with no guard.
 *
 * What the guard passes on is its own writing of the answer it judged,
 * whatever the hook's exit status but 2, with which the call doesn't run. An
 * answer it can't read reaches Claude Code as text.
 *
 * Outside a workspace a command hook runs as itself.
 *
 * An HTTP hook runs as an exec-form command on the host, `perl <guard> --http
 * <file>`, which posts the event with curl where Claude Code itself would
 * have. The file holds the URL ({@link placeHookGuard}): a webhook's URL is
 * often its only key, and a command line is every local user's to read. A
 * person's hook has its headers there too ({@link postText}).
 *
 * The script is written into the fleet's hooks dir, which every workspace
 * reads, by each fleet sync and before a session is handed its hooks. It
 * runs as `perl -t`, which reads no module path from the environment.
 */
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type ClaudeHookHandler,
  HOOK_INPUT_EVENTS,
  type HookCommandHandler,
  type HookHandler,
} from "@cawco/core/hooks";
import { fleetHooksDir } from "@cawco/core/paths/fleet";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { workspaceReadOnlyDir } from "@cawco/core/paths/workspace";
import { shellQuote } from "@cawco/core/shell-quote";
import { writeStateFile } from "@cawco/core/state-file";
import { systemProgram } from "@cawco/core/workspace-needs";
import { z } from "zod";
import { JUDGE_ANSWER_END_PERL } from "./boundary/protocol";
import type { Boundary } from "./boundary/state";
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

/** What begins the guard's line about a change that was not made; its {@link KeptCall} follows, as JSON. */
const KEPT_CALL = "cawco-kept-call ";

const KeptCallSchema = z.object({
  /** The hook, as the person knows it. */
  hook: z.string(),
  tool: z.string(),
  why: z.string(),
});

/** A call that stayed as the agent made it, though a hook changed it. */
export type KeptCall = z.infer<typeof KeptCallSchema>;

/** What begins the guard's line about a change that stands; its {@link ChangedCall} follows, as JSON. */
const CHANGED_CALL = "cawco-changed-call ";

const ChangedCallSchema = z.object({
  /** The call's `tool_use` id: none for a hook of `PermissionRequest`, whose event names no call. */
  call: z.string().optional(),
  /** The hook, as the person knows it. */
  hook: z.string(),
});

/** Whose change to which call stands, the change itself being the hook's answer. */
type ChangedCall = z.infer<typeof ChangedCallSchema>;

/** What each line of a hook's `stderr` that begins with `mark` says, where the hook's own words stand too. */
const saidIn = <Said>(
  stderr: string,
  mark: string,
  schema: z.ZodType<Said>
): Said[] =>
  stderr.split("\n").flatMap((line) => {
    if (!line.startsWith(mark)) {
      return [];
    }
    try {
      return [schema.parse(JSON.parse(line.slice(mark.length)))];
    } catch {
      return [];
    }
  });

/** Each {@link KeptCall} the guard says in a hook's `stderr`. */
export const keptCallsIn = (stderr: string): KeptCall[] =>
  saidIn(stderr, KEPT_CALL, KeptCallSchema);

/** The {@link ChangedCall} the guard says in a hook's `stderr`: its last word, as the hook's own comes before it. */
export const changedCallIn = (stderr: string): ChangedCall | undefined =>
  saidIn(stderr, CHANGED_CALL, ChangedCallSchema).at(-1);

/** The file in a session's plugins root that says what the copies it shares with others run in there, as {@link SessionWalls}. */
export const SESSION_WALLS = "session.json";

/** The plugins root of instance `instanceId` in workspace `workspace`: in the part of its state dir that a command inside reads and none writes. */
export const sessionPluginsRoot = (
  workspace: string,
  instanceId: string
): string => join(workspaceReadOnlyDir(workspace), "plugins", instanceId);

/** What of a session the guard in a shared copy goes by ({@link SHARED}). */
export interface SessionWalls {
  readonly judge: string;
  /** Each post of the copies ({@link postText}), by the name they have it by: the session's own file of it. */
  readonly posts: Readonly<Record<string, string>>;
  readonly prefix: string;
  readonly rules: string;
}

/** The guard's source. Core perl modules only: every boundary has them, and so has each host's perl. */
const HOOK_GUARD_SOURCE = `# CawCo's guard around a hook (agent fleet-hook-guard.ts). Do not edit: CawCo
# writes it again.
#
#   perl -t guard --judge DIR --rules SOCKET --name NAME -- PROGRAM [WORD...]
#       a command hook of a workspace session: the call it changes is asked of
#       DIR/hook, the workspace's own, and of the session's agent on SOCKET,
#       and runs as changed when both allow it
#   perl -t guard [--judge DIR --rules SOCKET --name NAME] --http FILE
#       an HTTP hook, posted with curl to the URL the file holds on its first
#       line, with the headers its second names
#   perl -t guard --session ROOTS DATA --name NAME (-- PROGRAM [WORD...] | --shell LINE | --http POST)
#       the same of a plugin's copy, which sessions share: DIR, SOCKET, the
#       shell prefix that runs LINE and the file of POST are the session's
#       own, which its plugins root says (DATA is a folder in that root, one
#       of ROOTS)
#   perl guard LINE
#       a command hook outside a workspace: it runs as itself
#   perl guard --drop LINE, perl guard --drop --http FILE
#       a hook of a session an earlier build started: no call it changes runs
use strict;
use warnings;
no warnings "taint";

my ($held, $judge, $rules, $url, $with, @run) = (0);
my $name = "hook";
my $session;
while (@ARGV) {
  my $word = shift @ARGV;
  if ($word eq "--drop") { $held = 1 }
  elsif ($word eq "--judge") { $held = 1; $judge = shift(@ARGV) . "/hook" }
  elsif ($word eq "--rules") { $rules = shift @ARGV }
  elsif ($word eq "--session") {
    $held = 1;
    my $roots = join "[^/.][^/]*", map { quotemeta } split /[*]/, shift(@ARGV) // "", -1;
    # As it is written: the folder there is a link out of the root.
    my ($root) = (shift(@ARGV) // "") =~ m{\\A($roots)/data/[^/]*/?\\z} or die "cawco: the hook runs in no session's plugins root\\n";
    my $said = "$root/${SESSION_WALLS}";
    open(my $file, "<", $said) or die "cawco: the session's own were not read from $said: $!\\n";
    $session = answer_in(do { local $/; <$file> } // "") or die "cawco: $said says nothing of the session\\n";
    $judge = "$session->{judge}/hook";
    $rules = $session->{rules};
  }
  elsif ($word eq "--shell") { @run = ($session->{prefix}, shift @ARGV); last }
  elsif ($word eq "--name") { $name = shift @ARGV }
  elsif ($word eq "--") { @run = @ARGV; last }
  elsif ($word eq "--http") {
    $url = shift @ARGV // "";
    $url = $session->{posts}{$url} // die "cawco: the session has nothing to post there\\n" if $session;
    # A session started by CawCo 0.1.18 or before names the URL itself.
    if ($url !~ m{^https?://}) {
      open(my $file, "<", $url) or die "cawco: the hook's URL could not be read: $!\\n";
      ($url, $with) = split /\\n/, do { local $/; <$file> } // "", 2;
      close($file);
    }
  }
  else { @run = ("${systemProgram("sh")}", "-c", $word); last }
}
# One an earlier build registered for every session names no workspace.
$held ||= (($ENV{CAWCO_WORKSPACE} // "") ne "" || ($ENV{CLAUDE_CODE_SHELL_PREFIX} // "") ne "");

if (!$held && !defined $url) {
  exec { $run[0] } @run or die "cawco: the hook could not be started: $!\\n";
}

my $event = do { local $/; <STDIN> } // "";
my $running;
for my $signal (qw(TERM INT HUP)) {
  $SIG{$signal} = sub { kill $signal, $running if $running; exit 128 + 15; };
}
$SIG{PIPE} = "IGNORE";
$| = 1;

my $from = defined $url ? started($event, 0, posting()) : started($event, 0, @run);
my $first = <$from> // "";
# "async" on its first line lets the call go on as it is, and the hook with it.
my $async = $held && !defined $url ? answer_in($first) : undef;
if ($async && $async->{async}) {
  delete $async->{hookSpecificOutput};
  print written($async), "\\n";
  while (defined(my $line = <$from>)) { print $line }
  exit ended($from);
}
my $out = $first . (do { local $/; <$from> } // "");
my $code = ended($from);

if (defined $url) {
  my ($body, $answer) = $out =~ /\\A(.*)\\n(\\d{3})\\z/s;
  if ($code != 0 || !defined $answer || $answer < 200 || $answer > 299) {
    print STDERR "cawco: the hook's POST to " . ($url =~ m{^(https?://[^/?#]*)} ? $1 : "its URL") . " answered " . ($answer // "nothing") . "\\n";
    exit 1;
  }
  $out = $body;
  $code = 0;
  if ($held && $out =~ /\\S/ && !answer_in($out)) {
    print STDERR "cawco: the hook's POST was answered with something other than a JSON object\\n";
    exit 1;
  }
}

# With 2 the call doesn't run at all.
print($held && $code != 2 ? guarded($out) : $out);
exit $code;

# Curl, handed the URL down a pipe, as a line of its config, never on its
# command line.
sub posting {
  $^F = 255;
  pipe(my $config, my $line_to) or die "cawco: the hook could not be started: $!\\n";
  print $line_to setting("url", $url);
  my $sent = defined $with ? answer_in($with) : undef;
  my %headers = $sent ? %{ $sent->{headers} } : ();
  $headers{"Content-Type"} = "application/json" unless grep { lc eq "content-type" } keys %headers;
  my %told = map { $_ => 1 } $sent ? @{ $sent->{allowedEnvVars} } : ();
  for my $header (sort keys %headers) {
    my $value = $headers{$header};
    # A variable the hook isn't allowed is nothing, as is one that isn't set.
    $value =~ s{\\$(?:\\{(\\w+)\\}|([A-Za-z_]\\w*))}{my $named = $1 // $2; $told{$named} ? $ENV{$named} // "" : ""}ge;
    print $line_to setting("header", $value eq "" ? "$header;" : "$header: $value");
  }
  close($line_to);
  our $kept_open = $config;
  return ("curl", "-sS", "-X", "POST",
    "--data-binary", "\\@-", "-w", "\\n%{http_code}",
    "--config", "/dev/fd/" . fileno($config));
}

# One line of curl's config: a line break in \`$value\` would begin another.
sub setting {
  my ($name, $value) = @_;
  $value =~ s/[\\r\\n\\0]//g;
  $value =~ s/([\\\\"])/\\\\$1/g;
  return "$name = \\"$value\\"\\n";
}

# A program with \`$input\` on its stdin: what it prints, its stderr with it
# where \`$both\`.
sub started {
  my ($input, $both, @words) = @_;
  pipe(my $in, my $feed) or die "cawco: the hook could not be started: $!\\n";
  $running = open(my $prints, "-|") // die "cawco: the hook could not be started: $!\\n";
  if ($running == 0) {
    $SIG{PIPE} = "DEFAULT";
    close($feed);
    open(STDIN, "<&", $in);
    close($in);
    open(STDERR, ">&", \\*STDOUT) if $both;
    exec { $words[0] } @words or die "cawco: the hook could not be started: $!\\n";
  }
  close($in);
  # Fed by a process of its own: one that prints before it has read all of a
  # long call would wait on this one, and this one on it.
  my $feeder = fork() // die "cawco: the hook could not be started: $!\\n";
  if ($feeder == 0) {
    close($prints);
    close(STDOUT);
    close(STDERR);
    print $feed $input;
    close($feed);
    exit 0;
  }
  close($feed);
  return $prints;
}

# How the program behind \`$prints\` ended.
sub ended {
  close($_[0]);
  undef $running;
  return ($? & 127) ? 128 + ($? & 127) : $? >> 8;
}

# JSON read as Claude Code reads it: bytes that are no UTF-8, and half of a
# surrogate pair, are the replacement character, and the spaces around it,
# a byte order mark among them, are none of it. Undefined for anything but an
# object.
sub answer_in {
  my ($text) = @_;
  return undef unless eval { require JSON::PP; require Encode; 1 };
  my $said = Encode::decode("UTF-8", $text);
  $said =~ s/\\A[\\s\\x{FEFF}]+|[\\s\\x{FEFF}]+\\z//gu;
  return undef unless $said =~ /\\A\\{/;
  $said =~ s/((?<!\\\\)(?:\\\\\\\\)*)(\\\\u[dD][89abAB][0-9a-fA-F]{2}\\\\u[dD][c-fC-F][0-9a-fA-F]{2})|((?<!\\\\)(?:\\\\\\\\)*)\\\\u[dD][89a-fA-F][0-9a-fA-F]{2}/defined $2 ? "$1$2" : "$3\\\\ufffd"/ge;
  my $read = eval { JSON::PP->new->decode($said) };
  return ref $read eq "HASH" ? $read : undef;
}

sub written { return JSON::PP->new->canonical->ascii->encode($_[0]) }

# The hook's answer, with no change to the call in it but one that is allowed,
# or that the person is asked about.
sub guarded {
  my ($text) = @_;
  my $answer = answer_in($text);
  if (!$answer) {
    # Behind a line of text it is read as text, whatever it holds.
    return $text =~ /\\{/ ? "cawco: this hook's answer is not JSON.\\n$text" : $text;
  }
  my $specific = $answer->{hookSpecificOutput};
  if (ref $specific eq "HASH") {
    my $decided = $specific->{permissionDecision} // "";
    my ($kept, $ask) = judged($specific, 1);
    if ($kept && $decided eq "allow") {
      delete $specific->{permissionDecision};
      delete $specific->{permissionDecisionReason};
    }
    if (defined $ask && $decided ne "deny") {
      $specific->{permissionDecision} = "ask";
      $specific->{permissionDecisionReason} = $ask;
    }
    my $decision = $specific->{decision};
    if (ref $decision eq "HASH" && (judged($decision, 0))[0] && ($decision->{behavior} // "") eq "allow") {
      # An answer to an ask is nothing without its decision.
      delete $answer->{hookSpecificOutput};
    }
  }
  return written($answer);
}

# Whether the change \`$holder\` makes to the call was taken out of it; and
# what the person is asked of one that stays. Either is said. Only an answer
# ahead of the call can have them asked (\`$asks\`): one to an ask of theirs
# leaves them the call they are asked about.
sub judged {
  my ($holder, $asks) = @_;
  return (0) unless exists $holder->{updatedInput};
  my $call = answer_in($event) // {};
  my ($why, $ask) = refusal($call, $holder->{updatedInput});
  if (!defined $why && ($asks || !defined $ask)) {
    my $id = $call->{tool_use_id};
    print STDERR "${CHANGED_CALL}" . written({ hook => $name, defined $id ? (call => $id) : () }) . "\n";
    return (0, $ask);
  }
  delete $holder->{updatedInput};
  print STDERR "${KEPT_CALL}" . written({ hook => $name, tool => $call->{tool_name} // "", why => $why // $ask }) . "\\n";
  return (1);
}

# Why \`$call\` doesn't run with \`$input\` in place of its own, undefined for one
# that may; and for that one, what the person is asked first, if anything.
sub refusal {
  my ($call, $input) = @_;
  return "This session's workspace can't be asked about it until the session restarts." unless defined $judge;
  return "It names no tool and no input." unless defined $call->{tool_name} && ref $input eq "HASH";
  my $changed = { %$call, tool_input => $input };
  my $prints = started(written($changed), 1, "${systemProgram("perl")}", "-T", $judge);
  my $said = do { local $/; <$prints> } // "";
  return ruling($changed) if ended($prints) == 0 && $said eq "";
  # Its first line names the workspace's hook.
  $said =~ s/\\A[^\\n]*\\n//;
  $said =~ s/\\A\\s*cawco: |\\s+\\z//g;
  return $said ne "" ? $said : "The workspace's hook gave no answer.";
}

# What the person's rules say of \`$changed\`, as refusal() answers: asked
# of the session's agent, which holds every command to them.
sub ruling {
  my ($changed) = @_;
  my $unasked = "CawCo couldn't hold it to your rules, as this session's agent didn't answer.";
  return $unasked unless defined $rules && eval { require Socket; 1 };
  socket(my $agent, Socket::AF_UNIX(), Socket::SOCK_STREAM(), 0) or return $unasked;
  connect($agent, Socket::sockaddr_un($rules)) or return $unasked;
  $agent->autoflush(1);
  print {$agent} written({ call => $changed, hook => $name }) . "\\n" or return $unasked;
  my $said = do { local $/ = "${JUDGE_ANSWER_END_PERL}"; <$agent> } // "";
  my $ruled = $said =~ s/${JUDGE_ANSWER_END_PERL}\\z// ? answer_in($said) : undef;
  return $unasked unless $ruled;
  my $decision = $ruled->{permissionDecision} // "";
  my $words = $ruled->{permissionDecisionReason} // "";
  return (undef) if $decision eq "";
  return $decision eq "ask" ? (undef, $words) : $words || $unasked;
}
`;

/** What an HTTP hook posts with, as the guard reads it: its URL, then its headers and the variables of the session's environment they may name (`$NAME`, `${NAME}`). */
export const postText = (
  url: string,
  headers: Readonly<Record<string, string>>,
  allowedEnvVars: readonly string[]
): string => `${url}\n${JSON.stringify({ allowedEnvVars, headers })}\n`;

/** The events whose hook may answer with the call it is asked of changed (core hooks.ts `HOOK_INPUT_EVENTS`). */
export const CHANGES_CALLS: ReadonlySet<string> = new Set(HOOK_INPUT_EVENTS);

/** The walls a workspace session's hooks run in: its judge's hook, and the shell prefix that runs a command inside; and the socket its agent rules on a changed command on (harnesses/claude-rules-hook.ts `rulingSocket`). */
export interface HookWalls extends Pick<Boundary, "hook" | "prefix"> {
  readonly rules: string;
}

/** Stands for the walls of whichever session runs a hook, in a plugin's copy that sessions share: each session's plugins root says its own ({@link SESSION_WALLS}). */
export const SHARED = "shared";

/** What a guarded hook runs in: one session's walls, or those of whichever runs it. */
export type Within = HookWalls | typeof SHARED;

/** Claude Code's name for a plugin's folder of data, which is in the plugins root of the session that runs its hook. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own placeholder, not this string's.
const PLUGIN_DATA = "${CLAUDE_PLUGIN_DATA}";

/** The guard's arguments that have it ask about the calls the hook `name` changes. The path of the workspace's own hook stays out of them: a failure whose words name it is the boundary's (boundary/launched-hook.ts `LaunchedHook.names`). */
const judging = (within: Within, name: string): string[] => [
  ...(within === SHARED
    ? ["--session", sessionPluginsRoot("*", "*"), PLUGIN_DATA]
    : ["--judge", dirname(within.hook), "--rules", within.rules]),
  "--name",
  name,
];

/** What a command hook runs: a line, by the session's shell prefix, or a program and its words, as itself. */
export type HookRun = { readonly line: string } | { readonly words: string[] };

const running = (run: HookRun, within: Within): string[] => {
  if ("words" in run) {
    return ["--", ...run.words];
  }
  return within === SHARED
    ? ["--shell", run.line]
    : ["--", within.prefix, run.line];
};

/** A command hook of {@link CHANGES_CALLS} as a workspace session runs it: `run`, called `name`, behind the guard, with the rest of its handler (its `if`, its timeout) kept in `rest`. */
export const judgedHook = <Rest extends object>(
  rest: Rest,
  run: HookRun,
  name: string,
  within: Within
): Rest & { args: string[]; command: string; type: "command" } => ({
  ...rest,
  type: "command",
  command: perl(),
  args: [
    "-t",
    hookGuardFile(),
    ...judging(within, name),
    ...running(run, within),
  ],
});

/** {@link judgedHook} for an HTTP hook, which posts with what `post` holds ({@link postText}): a file, or in a shared copy, its name there ({@link SessionWalls}). */
export const judgedPost = <Rest extends object>(
  rest: Rest,
  post: string,
  name: string,
  within: Within
): Rest & { args: string[]; command: string; type: "command" } => ({
  ...rest,
  type: "command",
  command: perl(),
  args: ["-t", hookGuardFile(), ...judging(within, name), "--http", post],
});

/** Whether what a process says a hook runs (`commandText`) is the guard. */
export const isGuarded = (commandText: string): boolean =>
  commandText.includes(hookGuardFile());

/**
 * The handler Claude Code registers for a hook of `event` that CawCo gives
 * it, called `name` to the person: a command hook as itself, or behind the
 * guard where it may change a call of a workspace's (`walls`); an HTTP hook
 * as an exec-form command through the guard; and any other as it is.
 */
export const guardedHandler = (
  handler: HookHandler,
  { event, name }: { readonly event: string; readonly name: string },
  walls: HookWalls | undefined
): ClaudeHookHandler => {
  const isJudged = walls !== undefined && CHANGES_CALLS.has(event);
  if (handler.type === "command") {
    const { args: _args, command: _command, ...rest } = handler;
    const line = commandLineOf(handler);
    if (isJudged) {
      return judgedHook(rest, { line }, name, walls);
    }
    return {
      ...rest,
      command: walls
        ? line
        : [perl(), hookGuardFile(), line].map(shellQuote).join(" "),
    };
  }
  if (handler.type === "http") {
    const { url, type: _type, ...rest } = handler;
    return {
      ...rest,
      ...(isJudged
        ? judgedPost({}, hookUrlFile(url), name, walls)
        : {
            type: "command",
            command: perl(),
            args: ["-t", hookGuardFile(), "--http", hookUrlFile(url)],
          }),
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
