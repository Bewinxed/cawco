<script lang="ts" module>
  import { toolSpec } from "@cawco/core/tools";
  import { presenceWords } from "@cawco/core/words/presence";
  import { toolUpdateWords } from "@cawco/core/words/tool-updates";
  import type { CawFeed } from "#lib/cawco/home/caw-feed.svelte.js";
  import type {
    ArtifactItem,
    ConversationItem,
    NeedsEntry,
  } from "#lib/cawco/home/home-state.svelte.js";
  import { waitingIn } from "#lib/cawco/home/home-state.svelte.js";
  import type { ToolItem } from "#lib/cawco/home/ToolNeedsRow.svelte";
  import { markHue } from "#lib/cawco/mark.js";

  const CWD = "/srv/cockpit";
  const PROJECT = { name: "Cawco-Dev", hue: markHue(CWD) };
  const STUDIO = { name: "studio-mac", os: "darwin-arm64" };
  const BUILD = { name: "build-box", os: "linux-x64" };
  const ago = (minutes: number) => Date.now() - minutes * 60_000;

  /** A tool's entry as tool-needs.ts builds it, for one machine. */
  const toolEntry = (
    id: string,
    machine: { name: string; os: string },
    state: ToolItem["lines"][number]["state"],
    minutes: number
  ): ToolItem => {
    const spec = toolSpec(id);
    if (!spec) {
      throw new Error(`The catalog has no tool "${id}".`);
    }
    return {
      kind: "tool",
      key: `tool:${id}`,
      spec,
      lines: [
        {
          machine: machine.name,
          machineId: `m-${machine.name}`,
          online: true,
          os: machine.os,
          pausedUntil: null,
          state,
        },
      ],
      title: toolUpdateWords.needsTitleOne(spec.name, machine.name),
      want: toolUpdateWords.needsWant(spec.name, state.wants),
      place: toolUpdateWords.needsPlace,
      href: "/config/cli-tools",
      raisedAt: ago(minutes),
    };
  };

  /** Claude Code on studio-mac: a newer release, the fleet asking first. */
  const UPDATE = toolEntry(
    "claude",
    STUDIO,
    {
      kind: "asked",
      found: "2.1.12",
      wants: { version: "2.1.19", orNewer: true },
    },
    6
  );

  /** OpenCode on build-box: its update failed, the installer's line saying why. */
  const FAILED = toolEntry(
    "opencode",
    BUILD,
    {
      kind: "failed",
      at: ago(14),
      own: false,
      found: "2.0.29",
      wants: { version: "2.0.31", orNewer: true },
      cause:
        "npm error EACCES: permission denied, mkdir '/usr/lib/node_modules/opencode-ai'",
      output: [
        "npm install -g opencode-ai@2.0.31",
        "npm error code EACCES",
        "npm error syscall mkdir",
        "npm error path /usr/lib/node_modules/opencode-ai",
        "npm error errno -13",
        "npm error EACCES: permission denied, mkdir '/usr/lib/node_modules/opencode-ai'",
      ].join("\n"),
    },
    14
  );

  /** The Home redesign's design graph, waiting on a judgement in its conversation. */
  const GRAPH: ArtifactItem = {
    kind: "artifact",
    key: "artifact:home-redesign",
    artifactId: "home-redesign",
    artifactKind: "component",
    artifactTitle: "Home, two directions",
    cwd: CWD,
    href: "/s/s-home-redesign?artifact=home-redesign",
    instanceId: "s-home-redesign",
    machine: BUILD,
    machineId: `m-${BUILD.name}`,
    ownSend: false,
    pending: [{ kind: "answers", asked: 1, answered: 0 }],
    place: `${PROJECT.name} on ${BUILD.name}`,
    project: PROJECT,
    raisedAt: ago(22),
    stale: false,
    stop: { top: true },
    title: "Judge Home's two directions and pin what reads wrong",
    unsent: 0,
  };
  const JUDGE: ConversationItem = {
    kind: "conversation",
    key: "conversation:s-home-redesign",
    instanceId: "s-home-redesign",
    title: "Redesign Home around what needs you",
    cwd: CWD,
    machineId: GRAPH.machineId,
    project: PROJECT,
    items: [GRAPH],
    raisedAt: GRAPH.raisedAt,
    stale: false,
    waiting: waitingIn([GRAPH]),
  };

  /** This browser's notifications, still to ask. */
  const NOTIFY: NeedsEntry = {
    kind: "desk",
    key: "desk:this-browser",
    agent: null,
    idle: false,
    notify: true,
    unavailable: false,
    done: false,
    title: presenceWords.title(false, false),
    place: "Onboarding",
    raisedAt: undefined,
  };

  /** Needs you as home-state orders it: an onboarding step, which has no time of its own, first; then newest first. */
  const NEEDS: NeedsEntry[] = [NOTIFY, UPDATE, FAILED, JUDGE];

  /** The panel's feed: the four rows, no notices, a live hub. */
  const FEED: CawFeed = {
    acknowledge: () => undefined,
    actOnUpdate: () => undefined,
    artifactNotices: [],
    connected: true,
    dismissUpdate: () => undefined,
    live: true,
    moved: [],
    needs: NEEDS,
    noticesDamaged: null,
    rebalanced: [],
    resetNotices: () => Promise.resolve(),
    updated: null,
  };
</script>

<script lang="ts">
  /**
   * Caw on the parts page, where the real shell stands him: on a desk his
   * column (CawColumn), the Shell's trailing column on the page's ground
   * beside the pane, drawn in the Shell itself (one to a page, in the
   * View's scheme), the frame cut to the screen's trailing corner; under
   * the drawer's line his panel (CawPanel) hung open from the top bar's
   * glass as the Shell hangs it there (caw-card-frame: HangCard `glass`,
   * `frame="caw"`), light over dark. The panel's rows: Claude Code to
   * update on studio-mac, OpenCode's failed update on build-box with the
   * installer's line saying why, a design graph to judge in its
   * conversation, and this browser's notifications to allow.
   */
  import { MediaQuery } from "svelte/reactivity";
  import CawCardFrame from "#lib/cawco/hang-frames/caw-card-frame.svelte";
  import CawPanel from "#lib/cawco/home/CawPanel.svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import SchemePair from "./SchemePair.svelte";

  const drawer = new MediaQuery(DRAWER_QUERY);

  /** Each pane's width, as it lays out: the shell the card reads. */
  let width = $state(0);
  const measure = frameSize(
    (node: HTMLElement) => node.clientWidth,
    (next) => {
      width = next;
    }
  );
</script>

{#if drawer.current}
  <SchemePair stacked>
    {#snippet children()}
      <div class="w-full" {@attach measure}>
        {#if width > 0}
          <CawCardFrame height={720} {width}>
            <CawPanel feed={FEED} onchoose={() => undefined} quiet="" />
          </CawCardFrame>
        {/if}
      </div>
    {/snippet}
  </SchemePair>
{:else}
  <!-- The screen's trailing corner: the real Shell laid out a desk wide
       (`container-desk`), the frame showing Caw's column and the pane's
       end beside it. -->
  <div
    class="relative h-190 w-(--frame-w) max-w-full overflow-clip contain-strict"
    style:--frame-w="calc(var(--container-xs) + var(--spacing-board-column))"
  >
    <div
      class="absolute inset-y-0 end-0 h-190 w-(--container-desk) [&_[data-slot=shell]]:h-full!"
    >
      <Shell>
        {#snippet children()}{/snippet}
      </Shell>
    </div>
  </div>
{/if}
