# Adding a harness

**The invariant.** Everything CawCo knows about one harness lives in that
harness's plugin, and the TypeScript compiler names everything a new plugin
is missing. Code outside the plugins asks the plugin; it never compares a
harness kind to a name.

A plugin is two halves:

- **The descriptor** (`packages/core/src/harness/<kind>.ts`, typed by
  `HarnessDescriptor` in `descriptor.ts`): what the harness is. Plain data,
  wire-safe, read by the hub, core, the agent and the dashboard. Every field
  is required; a capability the harness lacks is an explicit value
  (`{ lacks: "…" }`, `null`, `false`, an empty list) with its reason beside
  it. Where a behaviour differs by harness, the field is a tag
  (`unlistedModels`, `callNaming`, `deniedTools`, `hooks`,
  `credentialPlaces`) and the module that owns the mechanism switches on
  the tag, ending in `unhandled()`.
- **The adapter** (`packages/agent/src/harnesses/`, typed by `Harness` and
  `HarnessSession` in `packages/agent/src/harness.ts`): what the harness
  does on a machine. Every member is required; an operation the harness
  cannot run is a member that refuses with its reason (`cannot(why)`,
  `noCarry(why)`), and a query with nothing to report answers empty.

The registry derives everything else: `HARNESS_PLUGINS` in
`packages/core/src/harness/kinds.ts` gives `HARNESSES` and `HarnessKind`;
`ADAPTERS` in `packages/agent/src/harnesses/index.ts` maps each kind to its
adapter. The lint rule `scripts/lint/no-harness-compare.grit` refuses a
harness name compared, switched on, looked for or looked up outside the two
plugin folders.

## Steps

1. **Write the descriptor.** Copy the shape of `claude.ts`, `opencode.ts`,
   `pi.ts`, `codex.ts` or `agy.ts` beside it, with `as const satisfies HarnessDescriptor<"<kind>">`,
   and its words in `packages/core/src/words/harness-plugins.ts`, written to
   DESIGN.md's Words section. Register it in `HARNESS_PLUGINS`.
2. **Write the adapter.** Implement `Harness<"<kind>">` and its sessions'
   `HarnessSession`, and register it in `ADAPTERS`. Read Claude Code's
   (`claude.ts`), OpenCode's (`opencode.ts`, `opencode-session.ts`) and
   pi's (`pi.ts`, `pi-services.ts`, `pi-sessiond.ts`) beside each member you
   write; for a harness that runs its tools itself on the host, Antigravity's
   (`agy.ts`, `agy-sessiond.ts`, `agy-runtime.ts`).
3. **Run `bun run check`** until it passes. The type-checker names the
   missing descriptor fields and adapter members (the first four and a
   count per error, and every read of a missing field where it is read), and
   each switch over a tag that a new value needs. Fill each.
4. **Set its capabilities.** Start from `FULL_CAPABILITIES`
   (`packages/agent/src/harnesses/capabilities.ts`) and turn off only what it
   cannot do, each with its reason, as `OPENCODE_CAPABILITIES`,
   `PI_CAPABILITIES`, `CODEX_CAPABILITIES` and `AGY_CAPABILITIES` do.
5. **Meet every part below** before any work item runs on it. A harness that
   cannot close the workspace boundary runs no work item.

The places that still key a table by harness, each typed so a new kind fails
to compile until it is filled: the dir a workspace reads each one's fleet
skills from (`packages/core/src/paths/fleet.ts` `FLEET_SKILL_ROOTS`), the
dashboard's marks (`HarnessLogo.svelte`,
pictures that cannot live in core), the workspace judge's file tools
(`packages/core/src/workspace-judge.ts`, a standalone script that imports
nothing), the usage scanner's sources (`UsageHarness`, for a descriptor whose
`usage` is scanned) and the home credential stores' readers
(`CredentialStoreKind`, for a descriptor whose `homeLogin` is
`credentials`). The daemon still reaches three harnesses by name for beats
of their own (OpenCode's file watch and providers, pi's credential check,
Claude Code's re-read on a version answer and a keychain unlock), named in
the lint rule; the hub's Codex home sign-out and its keep select Codex's
rows by `CODEX.kind`, while which sign-ins a session runs on is read from
`homeLogin` and core traits.ts `SELF_SIGNIN` (`signsInApart`; core
accounts/harness-signins.ts `harnessSignins`, over `ApartSignins`, a table
keyed by each such kind); and the wire names OpenCode and pi in a few fields
of its own (a machine's providers, its OpenCode custody).
The iOS app (`apps/apple/Packages/CawCoKit`) keys harnesses by string and is
on hold.

## Parts no single member covers

Each says what must hold and which descriptor field or adapter member
carries it.

**Workspace boundary, shell.** Every shell command of a work item runs
through the workspace's executor, inside the boundary: Claude Code through
its shell prefix (`CLAUDE_CODE_SHELL_PREFIX`), OpenCode through CawCo's
plugin's `shell`, one tool in every folder that decides at each call, pi through `sessionBash`, Antigravity through the one `PreToolUse` hook
CawCo writes into each session's agy dir (agent `harnesses/agy-hook.ts` `writeAgyHook`),
whose session judge rewrites each `run_command` to the executor
(`agy-judge.ts` `agyAnswer`). A harness that runs its tools itself proves
the rewrite on every call: Antigravity's host stops the session when a
workspace command ran unjudged, or ran rewritten without agy's notice of
the rewrite on its output (`agy-runtime.ts` `#proven`, `agy-frames.ts`
`carriesHookNotice`). It also proves its hook holds on each account before
a session there starts: one scratch prompt whose command the judge rewrites
and whose write it denies, the verdict, pass or fail, kept per account,
sign-in method and agy program, the very file, so a reinstall is checked anew
(`agy-canary.ts` `agyHookHeld`, run by `agy-sessiond.ts` `spawnAgy`).

**Workspace boundary, files.** Every file tool and its path arguments are
judged by the workspace's policy, whose table of each harness's file tools is
`BUILT_INS` in the standalone judge; Antigravity's are judged by the same
hook's judge (`BUILT_INS.agy`). A host that keeps the judge it started
with (pi's, Antigravity's) records its gate form
(`packages/agent/src/gate-form.ts`) and is relaunched at rest when the form
changes; OpenCode's server does so for CawCo's plugin, which takes the judge
the agent last wrote for the workspace at each call. A harness that reads what lies in its temp dir runs a workspace
session on one of its own, outside the workspace (Antigravity: agent
`agy-launch.ts` `agyLaunch`, its `bounded` launch).

**Which workspace a session is in.** The hub says it on every start and every
takeover, a workspace or none (core `SpawnPayload` `workspace`, `workplace`),
and the agent hands it to the harness as `ctx.workspace` and `ctx.boundary`
(`session.ts` `#placeOf`). What stands at the session's folder now decides
nothing: the agent reads the folder only while the hub has no word yet, as a
session with no work item first starts, and tells the hub. A process that runs one session is in
the workspace it was started in, for its life. One that runs many (OpenCode's
server, whose plugin is loaded once for each folder) asks at each use and
keeps no answer: the agent's record of the session names its workspace, or
none for a person's, and that workspace's own records name the folder it holds
(`opencode-plugin-module.ts` `hereOf`). Both agree, or the call is refused in
words the model reads; no record is refused too, and a subagent goes by the
session that started it. The record is a file no workspace reads or writes
(`opencode-credentials.ts`), written before a session's first prompt. A
harness whose own tools run in its server, outside the boundary, has a list
of those a workspace's session may call, each with its reason, and a tool of
a later release is refused until it is read and put there (OpenCode:
`OWN_TOOLS`; Antigravity: core `harness/agy.ts` `AGY_TOOLS`). A harness that
can unload what holds a session while it runs is watched for it: the agent
reads that CawCo's OpenCode plugin runs before it lets a workspace's command
or edit go ahead (`opencode-session.ts` `#asked`) and each time OpenCode says
a folder's plugins changed (`opencode.ts` `#holdGate`), and ends the session
when it does not.

**Clone denies (security).** Every config file the harness loads from a
folder and runs on the host is emptied in a workspace: descriptor
`cloneConfig`. Each descriptor names every path it reads, even one another
descriptor names: core `clone-denies.ts` stands a shared path in once
(read-only if any descriptor holds it so) and a path under another's dir
not at all, since the dir's bind holds it. Its logins on the host are unreadable from a workspace:
descriptor `credentialPlaces`. A path left out of either runs a clone's
config on the host or hands its credential to a workspace. A harness that
trusts a folder by itself (Codex's app-server does, for any folder it starts
a writable thread in) is told the clone is untrusted before its first
thread (agent `harnesses/codex-home.ts` `prepareHome`). Antigravity's
`cloneConfig` holds every folder agy loads customization from (`.agents`,
`.agent`, `_agents`, `_agent`, `.gemini`) as an empty read-only dir and each
`codeium.yml` it searches upward for as a read-only `version: v1`; its
`credentialPlaces` is the person's `~/.gemini`.

**Commands when a boundary changes.** A boundary can stop under a running
session: its access narrowed, or it crashed (agent `boundary/ensure.ts`
`replaceNarrowed`, `restartUnasked`). A harness that starts each command
through the executor needs nothing: the executor waits for the next boundary
and shows the workspace's notice. One that keeps a server of its own in the
boundary has to move to the next one and tell its model: Codex's exec-server,
which Codex never starts twice, has spare environments for that (agent
`harnesses/codex-place.ts`). An interrupt ends what the session's commands
left running, never what they run through (`boundary/processes.ts`
`execServers`). Such a server is no running command either: a boundary runs
what `workRunning` there says, so one with nothing under its server is handed
over to a newer form and holds off no sleep.

**Instruction files and their includes.** What a harness reads as
instructions from a clone, and each file it includes, is judged as a read of
the session's own at every launch and before every send (core
`workspace-judge.ts` `INSTRUCTIONS`, `judgeInstructions`; agent `session.ts`
`instructionsRefused`, on a thread of its own: `instruction-looks.ts`). A
harness that builds a prompt on turns it starts itself, which no send comes
before, has those files held read-only in the workspace from its first
session there on (`INSTRUCTIONS` `held`, `heldInstructions`; core
`workspace-policy.ts` `workspaceDenies`), a missing one standing in as an
empty read-only dir, kept out of git's reach by the clone's `info/exclude`
as CawCo's other stand-ins are (agent `stand-ins.ts`).
Antigravity is that harness: its
`AGENTS.md` and `GEMINI.md`, with each `@[label](path)` they include, are
held, since agy builds a prompt when a background command ends or a
one-time wake-up fires.

**Saved outputs.** A harness that saves an output too large for its model
keeps it where its session alone reads it: a spill folder of the
workspace's (descriptor `spills`, `Harness.spill`), or a dir its judge names
for that session (core `workspace-judge.ts` `Call.ownReads`: Antigravity's
conversation dir, `brain/<id>` in its home, which its host names once agy
opens the conversation, and its MCP servers' dirs, `mcp/<server>`, where agy
writes the schemas its model is told to read).

**CawCo MCP and fleet MCP.** The session reaches CawCo's tools with its own
credential (`HarnessContext.sessionCredential`), kept off argv. Its
commands' own tools (`cawco tool`, git's credential helper) read that
credential from a file of the session's, which their environment names (agent
`session-credential.ts`; every adapter hands it on with `command-env.ts`
`identityEnv`). Every
session has an MCP gate (`HarnessContext.mcpGate`; agent `mcp-gate.ts`,
`mcp-host.ts` `gateTarget`): its workspace's, else its own, opened by the
session's own gate token, which the gate refuses from the moment the
session's process ends. It starts no fleet server with a command itself:
each comes through the gate, which runs it on the host, and chrome-devtools
through that gate's browser door (agent `browser/door.ts`). OpenCode runs one
MCP client per folder for all its sessions, so outside a workspace its plugin
marks each browser call with its session, and the gate sends it to that
session's own door. A streamable HTTP
fleet server comes through the gate too, which adds its headers (an API key,
a CF-Access secret) as it relays each request, so no harness is handed
them. Antigravity takes them all in `session/new` (agent `agy-sessiond.ts`
`mcpServersOf`), CawCo's own included, which the gate relays with the
session's credential: agy writes every MCP server's headers into its
conversation database and keeps them, so it is handed the gate token alone.
None goes in its agy dir's `mcp_config.json`, which agy would start
outside the gate. A server that waits on the person's sign-in is loaded by
no session (`fleet-mcp-set.ts` `loadedMcpAt`): dialled, it answers 503,
which a harness tells its model is a server that failed. The hub names it in
the documents every launch carries instead (hub `launches.ts`
`launchInstructions`), and the sign-in brings it as a server added. What CawCo
tells a session of its place and of CawCo's tools is one of those documents
too (hub `delegation-tools.ts` `sessionGuidance`), and a new harness gives its
model all of them (`SpawnPayload.instructions`). CawCo's MCP server says
nothing of itself: of a server's instructions Codex shows its model one line,
pi and Antigravity none, and OpenCode reads one text for all its sessions.
Claude Code, pi and OpenCode take one in place (`fleetMcpChanged`); a
harness that fixes a session's servers as it starts (Antigravity, Codex) is
started again on its conversation at its next rest, through `StartedMcp`
(`started-mcp.ts`), which also leaves out a remote SSE server, a transport
neither takes. How its calls
name a server is descriptor `callNaming` (Antigravity's:
`mcp_<server>_<tool>`). The few CawCo tools a session loads upfront carry
every harness's always-load `_meta` key in `tools/list` (descriptor
`mcpAlwaysLoadKey`, hub `delegation-mcp.ts` `listedFor`). agy loads every
other tool of a server through its `call_mcp_tool`, from 1.5.26; before, it
dropped the tools of its servers that did not fit one shared budget. Its
appended words name the shell as another way to a CawCo tool
(`agy-runtime.ts` `APPEND`), where `cawco tool` acts as the session because
a harness's own commands carry the session's identity (agent
`harnesses/command-env.ts` `commandEnv`).

**Commands in a message.** The hub puts its own words behind a person's (where
they are, what waits on them), and they are no part of a command. A command is
read off a send, and handed to a harness that runs it itself, by core
`injected.ts` `commandIn`, which gives its arguments as the sender wrote them:
`/compact` on every harness but Antigravity, whose `agy acp` hands it to the
model as words, pi's own commands, templates and `/skill:`, OpenCode's
commands and `/mcp`, and the commands Claude Code lists as its own. Words a
model reads keep the hub's behind them, a skill's too.

**Running.** A session reads running, and its work item too, on its
`system`/`init` frame naming its conversation (hub
`agent-socket/session-signals.ts`): Claude Code's CLI says it, and pi's,
OpenCode's, Antigravity's and Codex's adapters say it as each conversation
opens or is taken up again, through agent `harnesses/session-opened.ts`
`sessionOpened`.

**Permission modes and asks.** Whether it takes modes is descriptor
`permissionModes`; which it takes, its `permissionModes` capability, drawn
from `PERMISSION_MODES` (`packages/core/src/harness/modes.ts`); what each
means there, descriptor `words.modes` and `words.fullSend`. A mode means the
same on every harness that offers it. Its own question, to-do and subagent
tools are denied so CawCo's `ask` and delegation are the one route:
descriptor `nativeTools`; a denied-tool list, written in Claude Code's names,
reaches it as descriptor `deniedTools` says. Antigravity runs in agy's own
`default` mode with `always-proceed` (agent `agy-launch.ts`
`prepareAgyHome`), and its judge answers by CawCo's mode (`agy-judge.ts`
`MODE_ACTION`): a call the mode asks about is `force_ask`, which agy raises
as `session/request_permission` and the host parks as CawCo's ask
(`agy-runtime.ts`). The judge is an allowlist over core `harness/agy.ts`
`AGY_TOOLS`, so a tool a new agy release adds is denied until it is
classed there.

A harness's prompt holds its session's turn only while the person is on that
session's chat to answer it, or its parent session reads it. Otherwise the hub
keeps the prompt as its own ask (hub `asks.ts` `keep`) and takes it back
(`HarnessSession.withdrawPermission`, by hub `ask-routing.ts` `releaseTurns`):
an adapter refuses that one call, hands the model the words it is given, and
its turn goes on. Claude Code and OpenCode carry the words with the refusal;
Codex's `decline` and agy's `reject_once` carry none, so their adapters steer
them into the turn. An approval grants the same call once, matched by core
`asks.ts` `sameCall`: an input field the model words afresh each time, which
runs nothing, is left out there. pi raises no prompt.

A harness whose subagent asks in a session of its own (OpenCode, where the
fleet allows its own subagents) raises the ask on the session the subagent
works for, named by the frame's `subagent`: that session's mode, saved answers
and denied commands settle it (`opencode-session.ts` `gate`; the plugin's
`keepOwnRules`). An ask ends with the run it was raised in, and a session's
end ends its subagents' runs first (`runEnded`; `opencode-client.ts`
`endRuns`).

A harness that can hold a call back asks; it is run on settings that never
turn an ask into a refusal (Codex's Bypass, `codex-session.ts`
`HELD_BACK_ONLY`: on `never` it refused a dangerous command and told its client
nothing). A call it refuses with nobody asked, as a deny rule of the person's
does in every mode, is said to the person: a `CALL_REFUSED` line, built by agent
`harnesses/refused-call.ts` in the words of core `words/refused-calls.ts`,
which the hub keeps on the session's row. Claude Code's adapter reads it off the
call's result (`claude.ts` `#sayRefused`), OpenCode's off a refused call no ask
was raised for, its rule named by CawCo's plugin (`opencode-plugin-module.ts`
`keepOwnRules`), Antigravity's as its judge refuses it (`agy-runtime.ts`
`#sayRuledOut`). Codex tells its client nothing of a command a `forbidden` rule
refuses ([issue 70624](https://github.com/openai/codex/issues/70624)), so CawCo's
hook refuses it ahead of Codex and says it (`codex-hook.ts` `onRuled`). A refusal
CawCo itself makes (a denied tool, the workspace's boundary, agy's judge) is in
the call's own result.

**The person's own rules.** What a person forbade a harness stays forbidden in
its CawCo sessions, whatever their mode, and what they said to ask about reaches
them, in Bypass too (Full Send approves it). Each harness's own rules are read:

- Claude Code: the settings linked into its account's dir at each launch
  (`accounts.ts` `linkUserLayer`), held by its own engine.
- OpenCode: its configs, read a second time without CawCo's own ask, which stands
  after them (`opencode-own-rules.ts` `ownVerdict`). Its order is its own: the
  last rule that matches decides, so a project's config can make an exception to
  the person's global rule, as it does in their terminal. No config lifts a
  denial of CawCo's.
- Codex: its rules files, kept without their `allow`s in each account's home
  (`codex-home.ts` `keepOwnRules`).
- Antigravity: the three scopes its `/permissions` writes, held by the session's
  judge (`agy-rules.ts` `agyRuling`), since a workspace's command reaches agy's
  engine as one quoted word and its asks never name a rule
  ([issue 1966](https://github.com/google-antigravity/antigravity-cli/issues/1966));
  its rules over files, MCP tools and addresses go to its own engine too. A deny
  rule that doesn't read holds for every call it could be about.
- pi has no rules; an extension of the person's that blocks a call runs in its
  sessions.

**A rule over commands** holds for every command a line runs, however the line
is written: stricter, on purpose, than the harness is in the person's own
terminal. Agent `harnesses/command-line.ts` `commandsIn` is the one reading of a
line, over the tree `unbash` parses it into, and each harness's module holds its
rules to what it finds, by that harness's own meaning of a rule. It stands
beside the harness's own reading and only ever refuses or asks more.

| | asked by | what a rule matches is read by |
| --- | --- | --- |
| Claude Code | an SDK `PreToolUse` hook, in the agent (`claude-rules-hook.ts`), for `Bash` and `Monitor` | `claude-command-rules.ts`, as its docs say: it offers no matcher |
| OpenCode | the plugin's `evaluate` hook (`opencode-own-rules.ts`) | OpenCode's own `evaluate` |
| Codex | CawCo's hook (`codex-hook.ts`), which puts an ask to the person itself, as Codex reads no `ask` from a hook | `codex execpolicy check`, run only for a command a rule could name (`codex-rules.ts`) |
| Antigravity | its judge | `agy-rules.ts` |

A variable, a function, an alias and a here-document are known where the line
says them. A part nothing says before it runs (`$X file`, `$(cat list)` as code)
is refused, or asked about, only where it could be the rule's command, and the
refusal names the part and says to write it out; `"$DIR/build.sh"` can't be
`rm`. What a program does by itself is not read: a script in a file, `python -c`,
a git alias, a command sent to another machine or into a container; nor is what
is typed into a program already running on Codex (`write_stdin`), which none of
its hooks sees, so a shell started to be typed into is refused as it starts.
A line that takes more than two seconds to read is given up there, and is not
read a second time, as it is read in the process every session's hook or judge
shares: it counts as one that could be any command, and the refusal says to
write it more simply.
For a person with no such rule no line is read and no process is started.

**Plan mode.** A session there reads, and changes nothing the person didn't allow,
on every harness that has the mode, whatever the fleet's step lists are. On OpenCode it is OpenCode's own
`plan` agent, whose edits the launch config denies (`opencode-rules.ts`
`PLAN_EDITS`), so it has no edit tool; each command asks.

**Always allow.** The card offers it only where the harness remembers this
very call, and says everything it saves (`grants`, core `standing-grants.ts`,
worded in `words/permission-lines.ts`). The rule is the harness's own, and the
adapter reads it: Claude Code's `permission_suggestions`, left out where the
same call would ask again with them saved (`claude-grants.ts`); OpenCode's
saved permissions, for the exact resources asked about, saved through an ask
of the adapter's own as its `always` saves wider patterns
(`opencode-session.ts` `rememberable`); Codex's memory of a command, a file or
an MCP tool in its process (`codex-session.ts` `#park`). agy names no such
option for a `force_ask`, so its cards offer Approve and Deny. Answered as the
hub's own ask, the rule is saved as the session makes the call again.

**A harness pinned to one release.** One whose adapter speaks a protocol
its release generates (Codex's app-server) pins that release in its catalog
entry (`exactVersion`) and moves only with its generated types and its
scripted-model check: `bun scripts/codex-protocol.ts --check` and
`bun scripts/codex-check.ts`, which records the release each of its
scenarios passed on; `bun run check` refuses a pinned release any of them has
not passed (`scripts/codex-passed-check.ts`). Antigravity is held to a floor instead:
its catalog entry's `minVersion` (core `tools.ts`), checked at every launch
(agent `agy-launch.ts` `agyToStart`); its host's state names the agy it
runs, so an agent that takes the host back reads it as outdated against
the machine's (core `harness/agy-host-state.ts` `version`).

**Custody under sessiond.** A running session survives an agent restart.
Descriptor `custody` says how: `keeper`, a process per session under
sessiond, named with descriptor `procIdPrefix`, adopted through the
adapter's `SessiondAdoption`; or `server`, one server per account holding
many sessions, reattached through `Harness.reattach`. Antigravity is
`keeper` (`agy:`): a host per session holding `agy acp` (agent
`agy-host.ts`, `agy-runtime.ts`), started by `agy-sessiond.ts` `spawnAgy`
and taken back by `adoptAgy`.

**Accounts and sign-in.** A session runs on one account or the machine's
own sign-in. Descriptor `accountDir` says whether an account is a config dir
(and so whether a session's conversation is carried between accounts,
`Harness.carrier`); `homeLogin` and `soleProvider` what the machine's own
sign-in is; `storeOAuthProviders` how its store names an OAuth provider.
Which harnesses an account's credential reaches is core `accounts.ts`
`accountRunsIn`: a provider a harness owns by `soleProvider` runs there
alone, any other in every harness that owns none. A harness whose
`homeLogin` is `none` is signed in by each account in a home of its own,
and core `harness/traits.ts` `SELF_SIGNIN` says whether that sign-in is
apart from the account's (Codex) or is the account's (Antigravity); core
`accounts/harness-signins.ts` `hasHarnessSignin` offers such a harness on a
machine only where an account is signed in for it there.

Antigravity runs on its own provider (`antigravity`) alone, by one of four
methods (core `harness/agy-account.ts` `AGY_METHODS`; agent
`agy-signin.ts`): `oauth-personal` through agy's own `--login`;
`oauth-business` through ACP `authenticate`, its redirect URL pasted back
when the browser is on another device; `gemini-api-key`, handed to agy at
launch and never written where agy reads; `agent-platform`, on the
machine's gcloud credentials and a Google Cloud project and location. Its
launch keeps the host from signing it in behind the account's back (agent
`agy-launch.ts` `agyEnvironment`): Google's, Gemini's, gcloud's, Vertex's
and agy's own variables stripped, `--disable-telemetry`,
`AGY_CLI_FORCE_FILE_TOKEN_STORAGE` so the sign-in lives in the home, a
session bus that is never there so no keyring is reached, and opener
stand-ins first on its `PATH` so no browser opens on the machine. That
isolation is agy's own process alone: every command it runs gets the
environment a Claude Code session's command gets (`withCommandEnv`), from
the judge's rewrite of its command line, or, for a conversation of agy's
own home, where no judge runs, from the file `BASH_ENV` names
(`agyOwnLaunch`). A fleet MCP server with a command runs in the session's
gate, never under agy (`agy-sessiond.ts` `mcpServersOf`).

**Fleet config placement.** The hub's fleet config (skills, memory, hooks,
MCP servers, plugins, subagents) lands in files of CawCo's own under its data
dir (`Harness.syncFleet`, `Harness.fleetHome`), and each session takes it
through its own launch. Nothing is written into the person's own agent
config. Who runs the fleet's hooks, on which events and with which tool
names, is descriptor `hooks`. Antigravity's skills, held to the session's
starting set, and its memory with the session's own documents are placed
in each session's own agy dir (agent `agy-fleet.ts` `placeAgyFleet`,
`syncAgyFleet`), and its fleet hooks run through CawCo's one hook and ACP
client, handed Claude Code's payload (`agy-fleet-hooks.ts`
`AgyFleetHooks`), never as entries of agy's own `hooks.json`.

**Stored sessions and transcripts.** Sessions run outside CawCo list, read
back and resume as they ran (`listSessions`, `readTranscriptWindow`,
`storedRun`), and a name given to one is kept in the harness's own store
(`renameSession`); transcript search parses its format
(`packages/jsonl-parser`). What a listing proves is descriptor
`listsAllConversations`; one that leaves a conversation out never proves it
gone (hub `kept-conversations.ts`).

Antigravity's home is one per account, under the account's dir (core
`paths/harnesses.ts` `agyAccountHome`), its app-data dir shared by that
account's sessions, each of which runs in a dir of its own (`agySessionDir`;
its launch, agent `agy-launch.ts` `agyLaunch`), removed with its
conversation. Its conversations are
read from agy's own files, every account's home and agy's own `~/.gemini`
alike, the latter read-only (`agy-store.ts` `listAgyConversations`;
`agy-history.ts`; search, `packages/jsonl-parser/src/agy.ts`). A name or a
tag goes in CawCo's note on the conversation, not agy's store
(`agy-notes.ts`). A delete removes every file agy keeps of it and lists the
id in the home's delete list, applied again before each launch there,
since agy can write its summaries back (`agy-store-files.ts`
`applyAgyDeletes`). A conversation the person started in agy's terminal
continues under agy's own settings and sign-in, never a work item's
(`agy-launch.ts` `agyOwnLaunch`). A call's result agy's ACP leaves out is
read from the transcript step its `PostToolUse` hook names
(`agy-transcript.ts` `writtenResult`). agy's ACP offers no fork and no
rewind (capabilities `fork`, `rewind`), so a fork is refused, and a
conversation Google refuses goes on in a new one that carries what was said
(`agy-carry.ts`).

**Clean sessions.** A clean session starts with no instruction files,
memory, skills or hooks, or the harness refuses it: descriptor
`cleanStartRefused`, its words. Antigravity refuses (`AGY_NOT_CLEAN`): agy
always loads `AGENTS.md`, `GEMINI.md` and `.agents`.
