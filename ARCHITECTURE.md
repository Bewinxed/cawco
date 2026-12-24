# ARCHITECTURE.md

<!-- The split doctrine: what belongs in the hub, the daemon, and the UI, why the split is
     drawn where it is, and the one law the codebase was violating when this document was
     written. Pairs with JOURNEY.md (structural/temporal spec) and design/DESIGN.md (the design rules);
     this document is neither — it is the runtime topology underneath both. -->

## The operator's question

CawCo is three programs cooperating on one belief: what is actually running, right now,
across every machine. The question that forced this document was blunt — "what goes into the
hub, what goes into the daemon, what goes into the UI, and is the splitting logical?" The
verdict is that the three roles are right and nothing needs to merge. What was wrong is a
single law being violated in one specific place: session status was being stored and then
served back as if storage made it current. Everything below explains the roles first, then
names that law and where it was broken.

## The three roles

**The daemon (`packages/agent`, one process per machine)** is the only authority on process
truth: what is alive on this machine, what it's doing, and why. It owns spawning and killing
child processes, the harness adapters that speak each agent's wire protocol (Claude Code,
OpenCode, pi), the pulse that reports busy/idle/blocked in near-real-time, local disk state,
and executing its own update when told to. If a fact can only be known by asking the operating
system on this machine — is this pid alive, is this pipe still open, did this child exit — the
daemon is where that question gets asked. Nothing upstream of the daemon should ever need to
guess at process truth; it should ask the daemon, or accept that the daemon is unreachable and
say so.

**The hub (`packages/hub`, one process, tailnet/LAN-reachable)** is presence — the socket
registry of which daemons currently hold a connection — plus relay, sequencing, and fan-out of
everything daemons and the dashboard exchange; durable history (its database rows are lifecycle
records — spawn, error, stop — not a live status you can trust the moment they're read);
pending approval requests; push to the iOS app (content-free alerts sent through Cawrier to
APNs, sealed per device and opened by the app's notification service extension: `edf4998`,
`f76c06ec`, `405cd998`, `36f46115`; the app is in TestFlight, not yet on the App Store); and fleet policy (rules, tool grants, sync,
deploy). The hub is deliberately not a second copy of process truth. It is the place multiple
daemons and multiple dashboard tabs converge, and its job is to converge them consistently, not
to independently decide what's alive.

**The UI (the dashboard app, `apps/dashboard`)** renders derived truth and invents none of its
own. Every status it shows traces to a hub-computed read (an overlay function run at request
time, never a bare column) or a live pulse frame; every action the operator takes rides the
same ledger the hub uses internally, rather than mutating local state optimistically and hoping
the backend agrees later.

The split is drawn along *who can answer the question first-hand*. The daemon is first-hand on
process. The hub is first-hand on presence (it either holds a socket or it doesn't) and on
history (it either wrote a row or it didn't). Neither is first-hand on the other's domain, and
the failure mode this document exists to prevent is one of them pretending otherwise — most
often the hub, because it is the one place a live fact and a historical record sit in the same
table and are one careless `SELECT` away from being confused for each other.

## The derived-liveness law

**The hub may store last-known state, but it must never serve stored liveness as present-tense
truth — every liveness read is derived at read time, from a live source, not from a column.**
A database row can say what last happened; it cannot say what is happening now, because "now"
changed the instant after the row was written and nothing re-checked it. Serving that row back
to a reader as if it still held is the exact violation this document exists to name: a live
fact was stored, and then quietly promoted to a claim about the present.

CawCo has one instance of this law already obeyed and one instance it was violating.

**Obeyed: machine presence.** `packages/hub/src/board.ts` lays each machine's live status
(`statusOf`) from the hub's live socket registry — `status: registry.agent(machineId) ? 'online'
: 'offline'` — while the machine's facts and inventory (`build`, `harnesses`, `fleet`, `auth`)
pass through from the database untouched, and `lastSeenAt` is read by key. `lastSeenAt` is
allowed to be history; `status` is not allowed to be. The board's machine status is the only
place a machine's status reaches a reader — the `GET /api/agents` route and every dashboard's
board read it — and every other reader of a machine reads the columns it needs by key, none of
them `status`. The hub additionally calls `db.markAllAgentsOffline()` at boot, so a hub that just
restarted with an empty socket registry never serves a stale "online" from before it lost its
sockets. Measured behavior matches the design: after a hub restart with an empty registry,
every machine reads `offline`; the live ones flip to `online` within the next heartbeat cycle
(roughly 10s); a genuinely dead machine stays `offline` rather than freezing at whatever it last
reported.

**Violated: session status.** `instances.status` is a stored column, written directly in
roughly seven places across `packages/hub/src/db/instances.ts` — on register, on restore, on stop,
on error, on discard, and elsewhere — and until this build, read back exactly as written, with
no equivalent of `withPresence()` standing between the column and the API response. The result
was measurable: `/api/instances` reported 178 instances as `running` on one machine while only
42 `claude` processes actually existed there, all at or under 1.5% CPU and 36–44 hours old. That
gap is not a rounding error or a race — it is the law's failure mode exactly as stated: a value
that was true when written (`running`, at spawn) was served forever afterward as if writing it
had made it durably true, long after the process it described was gone. This build closes that
gap the same way the board's machine status already closed it for machines: a read-time overlay
(`withSessionPresence`, contract C6) that serves a session as `unknown` whenever its owning
machine is absent from the socket registry, leaves the stored column untouched as history, and
reconciles the column itself only from the daemon's own word — a heartbeat listing or a register
handshake — never from a reader's assumption that yesterday's write is still true. A live
per-instance pulse already existed for this purpose in `packages/agent/src/session.ts`
(`SessionPulse`, built fresh from live parts on every emission and throttled, never itself
persisted) before this build — the daemon was already computing liveness first-hand; what was
missing was the hub trusting that computation over its own stored column when a reader asked.

The law generalizes past these two instances: any time a new fact starts getting stored for
convenience or durability — a cache, a snapshot, a denormalized column — the question that must
be asked before it ships is whether a reader can be handed that value as "what is true now." If
the answer is no, the value needs a derivation step between the store and the response, the same
shape as the board's machine status and `withSessionPresence`, before it reaches a caller.

## The status taxonomy

Instance status is a seven-value union. It is a plain text column — this build introduces no
SQL migration, only the TypeScript union plus a one-time boot sweep that reclassifies rows left
in states the old taxonomy could produce but the new one no longer uses.

| Status | Meaning |
|---|---|
| `starting` | A spawn has been issued but the daemon has not yet confirmed the process is live. Written by `restore()` and by a fresh spawn; never promoted to `running` from this path alone — promotion comes only from the daemon's own word (a heartbeat listing it, or its first frame). |
| `running` | The owning daemon currently lists this instance among its live processes. This is the only status that means "a process exists right now," and it is asserted solely on the daemon's report — heartbeat or register — never inferred by the hub from the mere passage of time. |
| `sleeping` | No process is currently running, but the session is resumable: `sessionId` is present, and `lastError` is null. This value is new in this build — it replaces the previous overload of `error` with a `RESTART_RESUMABLE` marker, which conflated "recoverable, nothing wrong" with "a real failure occurred." A session a heartbeat no longer lists, that still has a `sessionId` to resume from, settles here — not into `error`. |
Table continues below.

| Status | Meaning |
|---|---|
| `stopped` | The operator or an automated policy recorded a stop decision. Machine confirmation is separate internal ownership state; a plain Stop preserves its conversation and can be woken. |
| `discarded` | Removed from public consideration. Its hidden ownership remains until confirmed exit and requested session-owned teardown. |
| `unknown` | The machine that would know is unreachable — the hub has no live socket for it, so it cannot ask. This is the presence-overlay value: `withSessionPresence` serves any row on a machine absent from the socket registry as `unknown` without touching the stored column, exactly mirroring what the board's machine status already does for machines. It means "the hub cannot currently find out," not "the hub knows this is broken." |
| `error` | A real failure, distinct from `sleeping`: `lastError` is required and non-null. The old `RESTART_LOST` condition — a row the heartbeat should have listed but didn't, with no `sessionId` to resume from — lands here, not in `sleeping`, because there is nothing left to resume. |

Two taxonomy rules follow directly from the derived-liveness law rather than being arbitrary
choices. First, `running` can only be asserted by the daemon's own report, never inferred by
the hub from elapsed time or from the mere existence of a row — that is what makes it a
liveness value rather than a stored guess. Second, `unknown` exists specifically so that
"the hub can't currently tell" and "the hub positively knows this failed" are never the same
value; collapsing them was part of what let the 178-vs-42 gap go unnoticed, because a reader
had no way to distinguish a row the hub genuinely believed was running from one it simply
hadn't had the chance to check.

Two of the seven — `sleeping` and `unknown` — did not exist under the old taxonomy at all;
both were introduced by this build to give a name to a state the system was previously forced
to misreport as something else: a session with nothing wrong that simply had no process was
called `error`, and a session on an unreachable machine was called whatever it had last been,
neither of which is `sleeping` or `unknown` in truth.

Reconciliation between these values runs on every heartbeat, not only at register: rows the
heartbeat lists are promoted to `running` from `starting`, `unknown`, `sleeping`, or `error`;
rows at `running` or `starting` that the heartbeat does *not* list settle to `sleeping` if a
`sessionId` survives, or to `error` (with `lastError` set) if it doesn't. Register remains a
recovery path, not the primary source of truth — it bounds how many orphaned sessions get
respawned automatically (newest-first, within a horizon and a cap chosen so a register doesn't
stampede a machine that's been down for a while), and everything outside that bound settles as
`sleeping` with an operator-facing affordance to wake it by hand rather than being silently
respawned.
The cap and horizon bound fresh respawns, not reattachment to custody the daemon has verified first-hand; a sleeping or errored turn older than the horizon that the server still holds is reported, not resumed, until the operator asks.

### A session at rest holds no processes

`sleeping` is also where the daemon puts a session on purpose. A session that has been at rest
for half an hour (`IDLE_SLEEP_MS`, `packages/agent/src/session.ts`), and a delegate whose work
item is over and reported (asked for by the hub, `CONTROL_SLEEP`), has everything it runs
stopped: the harness process, the MCP servers it started, their browsers. The daemon says so
with an `asleep` frame, the hub files the row `sleeping`, and the next message wakes it through
the one send path (`wakeForSend`), from its stored conversation. The daemon decides, because
what would be lost is process truth: it refuses while a turn runs, an ask is parked, a
background task or a subagent is running, the session has scheduled itself a wake-up, or it
has no stored conversation yet. The one thing only the hub knows rides its heartbeat ack: the
sessions whose prompt cache its keep-alive is keeping warm, which are kept awake too
(`HeartbeatAckPayload.keepAwake`). For OpenCode the processes belong to a directory's
instance, which is disposed when its last attached session leaves.

sessiond is what makes "everything it runs" true: each child leads its own process group, a
signal reaches the child's whole tree, and what a child leaves behind when it exits is swept.

The hub stores each session's end intent before delivery. Reconciliation on register and
heartbeat repeats that decision until the machine confirms exit and any requested teardown.
Discard's caller request follows that lifecycle Stop to the machine; its reply confirms physical
teardown or carries the machine's refusal verbatim. Persisting intent alone is not Discard success.
Delete intent hides the row immediately but retains ownership until confirmation; transcript
deletion follows confirmed exit and is resumed after a hub restart. A wake clears the intent
in the same write that reopens the row. Kept held sessions are reattached, with failed attaches
retried without stopping them or changing intent. A process whose id has no row in this hub
is left untouched and is never listed as unowned. Unavailable custody is not empty custody.
OpenCode confirms the end of a session's turn and resources without killing its shared server;
that server and workspace boundaries remain infrastructure, outside session ownership.
OpenCode skills and turns wait for the hub to store and acknowledge the server-minted session
address. An unacknowledged new session has never run work; ending it records "never started".
Legacy missing addresses are supplied by exact retained handles. A complete post-stop directory
reading can confirm no unclaimed runners; ambiguous or incomplete readings never stop anything.

Stop/read causality is connection-local sequence order, not a comparison of machine clocks.
Each read reports the highest hub stop sequence received before it began; disconnect resets
both that counter and the hub's issued-stop references. Heartbeats list only live handles;
pending custody operations are separate and cannot promote a queued operation to running.
Register and subsequent recovery share one adoption claim per instance, acquired before any
await. A refused address acknowledgement ends that attempt and frees its recovery slot and queue.

Agents declare the address contract at register. A connected agent that has not restarted onto
this build receives no lifecycle traffic; operations requiring its confirmation refuse immediately.
Historical stopped/discarded OpenCode rows are migrated with owed end intent, including stored
addresses: a surviving shared server may still run their conversation without a held row ID.
Registration sends their exact end and confirms only the machine's receipt. Other historical
rows retain confirmation until fresh held/attached custody contradicts it.
Address-required birth provenance is immutable on reopen;
addressProtocol is recorded only on acknowledgement, so a failed legacy retry remains legacy.

Removing an offline machine hides its rows and preserves their existing end decisions.
Exact held Claude/pi rows return on register and absent rows are dropped. Present rows are
un-hidden without a recovery command. OpenCode
rows wait for a complete post-register server reading: present stored IDs return, absent IDs
are dropped, and missing-ID legacy rows are dropped only after complete absence of unclaimed
runners in their directory. Incomplete or ambiguous readings retain hidden ownership and retry
only at ordinary reconciliation triggers. An unresolved row may remain hidden indefinitely.

An OpenCode end protects a conversation held by another running, starting or attached row.
No abort or disposal of that other row's conversation is authorized. Both known-ID end and
legacy runner reads refuse incomplete generation custody and pending ownership operations.
Scratch cleanup uses creation provenance written by the agent and carried on the hub row;
the shape of a directory's .git file never grants removal authority. A never-started discard
still removes its recorded scratch tree before it is confirmed discarded. Transcript cleanup
accepts confirmed absence and otherwise records its error with durable exponential retry backoff.

Both hub and agent declare the address contract during registration. An agent on a hub that
has not declared it refuses acknowledgement-dependent OpenCode operations immediately and
reports that reason through custody readiness. A later supporting hub registration heals
readiness.

## Who writes what

The table below is the single source for which component is allowed to assert a fact, and
which is only ever allowed to render one someone else asserted.

| Fact | Authority (writes/asserts) | Renderer (reads only) |
|---|---|---|
| A session's process is alive, busy, or blocked | The daemon (harness adapter + `SessionPulse`) | Hub (relays the pulse, retains a bounded map of the latest one per instance), UI (paints activity from the pulse) |
| A session's `running`/`sleeping`/`error`/`starting` status | The hub, reconciling stored history against the daemon's heartbeat/register report | UI (never computes status itself — it renders whatever `/api/instances` or the board's frames hand it) |
| Whether a session is reachable at all right now | The hub's socket registry, via the presence overlay | UI, and the hub's own history columns (which stay untouched by the overlay and record only what was last known) |
| A machine's `online`/`offline` status | The hub's socket registry, via the board's machine status (board.ts `statusOf`) | UI, daemon (the daemon knows its own aliveness trivially; it never needs to ask the hub whether it itself is online) |
| History — what happened, when, in what order | The hub's database (append/update on lifecycle events only, never on a mere read) | UI (renders a timeline/log), daemon (never reads history to decide present-tense behavior) |
| Fleet policy — rules, tool grants, deploy target | The hub | Daemon (executes what it's told), UI (edits policy through the hub's API, never locally) |
| What the operator wants right now — approve, deny, spawn, stop | The UI, expressed as an action against the hub's ledger | Daemon (executes once the hub relays it), hub (records the action as history) |
| That a delegate's work is proven | The delegate's own `finish_item` report, quoting the output of each command it ran, with a "Not run:" list for what its boundary could not run | Parent (reads the report), hub (files it; no session declares commands for the hub to run) |
| That finished work may land | The delegate, which runs the checks its project's instructions name (for CawCo `bun run check`, CLAUDE.md) before `finish_item`; the hub then rebases and pushes (`packages/hub/src/landing.ts`), and a conflict or uncommitted work goes back to the delegate | Parent (reads the report and the commits) |

The pattern repeats: whoever can observe a fact first-hand is its sole authority, and every
other component is a renderer of that authority's most recent report — never a second opinion
formed from its own stale copy.

## Fleet MCP authorization

The hub owns OAuth sign-in for remote fleet MCP servers. An unauthenticated
`initialize` discovers a server's protected-resource metadata at save time and
hub startup. The SDK handles registration, PKCE, code exchange and refresh.
Client registration, access and refresh tokens, expiry and a ten-minute pending
authorization live in the private `fleet_mcp_oauth` table. Credentials stay in
the hub; fleet sync carries the proxy URL `/mcp/fleet/<name>`.

Configure → MCP servers offers **Sign in**. The provider's page is HTTPS or on
a loopback host. A loopback page is on the hub's machine, so the hub starts that
sign-in only for a browser there, and tells any other what to do instead. The
authorization returns to the
dashboard on the address the person reached their hub by (`/oauth/mcp`),
directly or, for a provider that identifies clients by a metadata document,
through `cawco.dev/oauth/callback`; completion updates the dashboard and
reconnects the fleet's servers.

Every harness reaches `/mcp/cawco` and the fleet proxy through its own
agent's MCP gateway on loopback, the hub's machine included, at
`127.0.0.1:14060` (core `CAWCO_MCP_DEFAULT_PORT`, below Linux's ephemeral
range). A second agent on one host (a rig, a dev checkout) names another port
with `CAWCO_MCP_PORT`; the agent logs the port it serves on. Its sessions'
configs carry the port for their whole life, so when it changes the agent asks
the hub to relaunch each session whose process names another port between its
turns (`GATEWAY_RELAUNCH`), and each OpenCode server fails its launch check and
is replaced at rest.

The proxy streams MCP JSON and SSE with the upstream status and MCP headers.
It adds the hub's bearer token, refreshes within sixty seconds of expiry through
one in-flight exchange per server, and refreshes once on an upstream 401. A
failed refresh signs the server out and makes the proxy answer 401. The proxy
uses the same network trust boundary as `/mcp/cawco`.

Direct servers retain their configured endpoints and static headers. OpenCode
disables its own OAuth for fleet remote servers and clears its old credentials
when the server moves behind the hub. MCP rollout reads each harness's runtime:
Claude's SDK status, OpenCode's `mcp.status()`, and pi's explicit **Not supported**.
The machine row carries the worst state; its popover names every harness and
its connection result.

## The trust boundary: who may call the hub

CawCo is a single-operator fleet reachable over a tailnet (or a trusted LAN). Every
request to the hub is one class, read from the credential it presents
(`packages/hub/src/hub-auth.ts`): a **session** (`Authorization: Bearer <its credential>`), the
**owner** (the app's or the command's token, `Authorization: Owner <token>`, or a paired
browser's `cawco-owner-<hub id>` cookie with its page's key), a **reader** (that cookie alone, which
every port of the browser's host is sent: it reads what `cookie-reads.ts` lists and does
nothing), a **machine** (its key's proof), or **anonymous**. A page keeps its key in its own
origin's storage and shows it on every request and socket (`packages/core/src/page-key.ts`). Every route is the
owner's unless `hub-auth.ts` `RULES` lists it for sessions, machines or anyone: a route
that is added starts closed. The hub runs in one of two modes, the person's one fleet
setting, "Require paired devices" (Configure › Devices):

- **Trusted** (the default): being on the network is enough for the person's own devices,
  so anonymous is the owner. Three things hold even here. A request that presents a session
  credential is that session and never the owner: it is refused on every owner route, so a
  session's tool path cannot act as the person, whatever else it sends. Agents stay with the
  hub they joined: rediscovery (`packages/agent/src/discovery.ts` `rediscoverHub`) takes
  only a hub whose `/health` says the id `config.json` recorded, never the first responder.
  A boundaried workspace reaches nothing but its tool door.
- **Pairing**: anonymous reaches only the open routes (`/health`, `/install.sh`, a
  pairing's start and poll, and routes that authenticate their own caller). A machine is
  admitted with an Admit click, which hands it a 32-byte key over its socket once (kept in
  `machine-key` beside `config.json`, sealed on the hub); from then on it answers the nonce
  the hub sends on every `/ws` connection with `HMAC(key, nonce ‖ hubId ‖ machineId)`, and
  signs what it asks over HTTP (`packages/core/src/machine-key.ts`). A connection that
  proves nothing is held as waiting; one that names an admitted machine without its proof
  is refused, and never evicts the machine's own. Each owner client pairs once, in RFC
  8628's shape, approved from a paired device; the hub keeps
  each token's sha256. The CLI's owner commands ask for one approval per run and keep the
  token in memory. Sessions keep their tools: their harnesses reach the hub through their
  machine's loopback gateway, which signs each call with the machine's key. The last paired
  device cannot be removed. The hub's own user lets a browser in with `cawco open`, which
  asks the hub, through a folder beside its database that only that user reaches
  (`packages/hub/src/hub-requests.ts`), for a link that works once; the installer opens the
  first browser with one. `cawco pairing off`, the same way, turns the requirement off.
- **Where it answers**: a new hub's `listens.json`, beside its database
  (`packages/core/src/hub-listens.ts`), says `here` (this computer alone, no mDNS, no
  tailnet HTTPS) or `network`. The installer writes `here` where the person is at the
  computer's screen and `network` over SSH or with none, and Configure › Devices moves it to
  `network` (`packages/hub/src/open-network.ts`). Both require pairing from the first start,
  and `here` can't turn it off. A hub with no record is older: it answers every address, as
  it always did.

What a session once did on the person's routes is its own tool now: `update_machines`,
which asks the person first in pairing mode. No session archives a workspace: a landed
one retires itself, and a held one ends only by the person's Continue or Discard. Sessiond's unix socket still authorizes by filesystem permission alone —
`0600` inside a `0700` directory, design §9 (`packages/sessiond/src/server.ts` `listen`).

What is left in both modes: on the hub's machine, an unboundaried session runs as the
hub's own Unix user and can open its database and `secrets.key`; on a machine with a
paired browser, a same-user process can read that browser's profile. Only a workspace
boundary closes file-level access (it hides the hub's folder, `cawcoConfigDir`, every
credential store). On a LAN address over plain http, an owner token crosses in the clear;
over the tailnet it rides WireGuard. A machine's key never crosses after admission.

What follows from that, concretely, and what must stay true:

- **The hub must not be bound to a public interface or port-forwarded.** Everything else in
  this section assumes it is not.
- **Updates are signed.** A machine installs only a build whose manifest verifies against
  the release key embedded in its binary (`packages/core/src/release-manifest.ts`), whose
  sequence is above the running one, and that is the build its hub found on the channel
  (`packages/agent/src/binary-update.ts`). A machine may run ahead of its hub: an install on
  a Mac before the hub takes the build is the canary, so a bad build is caught there before
  it can crash-loop the hub. The guard on that is the wire-protocol overlap check: a machine
  other than the hub's own installs only a build whose `protocolRange`
  (`packages/core/src/runtime.ts`) overlaps the hub's. One told to install a build its hub
  doesn't speak yet waits for its hub (`waiting-for-hub`), its install standing, and goes
  ahead by itself once the hub runs a build that does and its machine has confirmed that
  build's trial (`/health`'s `trial`), so a hub that rolls back never leaves a machine ahead of it. The other direction is held at
  build time: `bun run openapi:check` refuses a hub that no longer answers a route, or a
  response shape, that a published nightly's agent calls (`packages/hub/scripts/agent-calls.ts`),
  unless `protocolRange` moves past that build. Whoever holds the private
  release key can run code on every machine that follows the release channel; keeping that
  key out of the repository (`CAWCO_RELEASE_SIGNING_KEY` in an ignored `.env`) is the
  control. A machine that runs a hub's install script trusts that hub.
- **The preview is same-origin with the dashboard.** A page an agent wrote is
  served through the dashboard's own origin at `/preview/<id>/`, not on a second
  port or hostname. The tailnet/Access perimeter is the control: anything that
  page can do in the dashboard, a shell on its own machine can already do through
  the hub. A second origin would cost every operator a second hostname for no
  security gain.
- **Generated unit files carry no secrets.** The only `Environment=` lines
  `packages/cli/src/service.ts` writes are `PATH`, `CAWCO_DB_PATH`, `PORT` and `HOST`, and
  the units are written `0600` outside the clone.

## The sessiond boundary

The one split this document owes beyond restating what already exists: process custody is
moving out of the agent daemon and into a dedicated `sessiond` — a small, machine-local service
whose entire job is owning a spawned process, its pipe, and its output ring buffer. Nothing
else. `sessiond` does not parse the newline-delimited JSON its child emits, does not know what a
tool call or a permission request is, and does not know which harness (Claude Code, OpenCode,
pi) it's holding — it knows a process exists, that stdin/stdout/stderr are open, and that bytes
are flowing. Interpreting those bytes into meaning — recognizing a tool call, a permission
prompt, a pulse-worthy state change — stays entirely in the agent (the harness adapters in
`packages/agent`), which sits on the other side of the pipe from `sessiond` and reads its ring
buffer as an unopinionated stream.

The reason for drawing the line exactly there, rather than folding interpretation into
`sessiond` for convenience, is that `sessiond`'s value is proportional to how rarely it changes.
It is the thing every agent deploy currently has to restart *through* — today, updating the
agent daemon kills every child process it's holding, because the pipes die with the parent. A
service that owns nothing but process/pipe/buffer can be restarted essentially never, because
there is nothing in it that a harness change, a new agent feature, or a wire-protocol tweak
would ever need to touch. Harness adapters are the opposite: they are the highest-churn surface
in the whole system, because every provider (Claude Code, OpenCode, pi) ships its own wire
format and its own idea of what a tool call looks like, and that surface changes on the
provider's schedule, not CawCo's. Anthropic's own SDK acknowledges this exact seam at the
transport level — `@anthropic-ai/claude-agent-sdk` (pinned `0.3.296` in packages/agent; the CLI it
drives is not pinned: it is the Claude Code installed on each machine, which updates itself) exposes a
`spawnClaudeCodeProcess` option (`sdk.d.ts`, `ClaudeAgentOptions`) specifically so the caller can
substitute *how* the child process is launched without the SDK needing to know anything about
where that process actually lives — the same custody/interpretation seam `sessiond` draws,
one level up.

Put the churny part (interpretation) behind the stable part (custody) and an agent deploy stops
costing every running session its process: the child stays owned by `sessiond` across an agent
restart, and the agent reattaches to the same pipe and ring buffer it left, rather than
re-spawning from nothing. Put them in the other order — meaning inside the thing you restart
often — and every harness change becomes a fleet-wide session massacre again, which is the exact
failure this split exists to retire.
