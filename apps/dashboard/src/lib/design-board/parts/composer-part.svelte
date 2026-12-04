<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * The composer on the parts page: the real composer (Composer), each
   * docked at the foot of a conversation's ground as a group docks it, in
   * the states a person meets it: empty, holding a draft, with a pasted
   * text and a file attached, while a message sends, and with the @ menu
   * open over the fleet's names (fleet.ts answers the hub's find). Light
   * beside dark.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { SESSIONS } from "./fleet";
  import SchemePair from "./SchemePair.svelte";

  type State = "empty" | "draft" | "attached" | "sending" | "mention";

  const STATES: { state: State; label: string }[] = [
    { state: "empty", label: "Empty" },
    { state: "draft", label: "A draft" },
    { state: "attached", label: "A pasted text and a file attached" },
    { state: "sending", label: "Sending" },
    { state: "mention", label: "The @ menu open" },
  ];

  const LOG = [
    "error: database is locked (SQLITE_BUSY)",
    "  at readSchemaVersion (scripts/migration-check.ts:18:9)",
    "  at checkBranch (scripts/migration-check.ts:44:22)",
    "  at async main (scripts/migration-check.ts:71:3)",
  ].join("\n");

  /** A draft holding what `state` shows. */
  function draftOf(state: State): ComposerDraft {
    const draft = new ComposerDraft();
    switch (state) {
      case "empty":
        break;
      case "draft":
        draft.text =
          "Run the check on the copy once it's made, then tell me which migrations still fail and why.";
        break;
      case "attached":
        draft.text = "Here's the error log and the schema the hub has now.";
        draft.texts = [{ kind: "text", name: "Pasted text", content: LOG }];
        draft.files = [
          {
            id: "parts-schema",
            mediaType: "application/sql",
            name: "hub-schema-0141.sql",
            progress: 1,
            ref: "ref-parts-schema",
            size: 18_432,
          },
        ];
        break;
      case "sending":
        draft.text = "Ship it to nightly once the copy passes.";
        break;
      case "mention":
        draft.text = "Ask ";
        break;
      default:
        return state satisfies never;
    }
    return draft;
  }

  const frame = $props.id();
  const drafts = {
    light: new Map(STATES.map(({ state }) => [state, draftOf(state)])),
    dark: new Map(STATES.map(({ state }) => [state, draftOf(state)])),
  };
  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;

  /**
   * Types "@" at the end of the field, as a person does, once it is laid
   * out: the field opens its @ menu over the hub's names.
   */
  const typeMention = (node: HTMLElement) => {
    let frameId = requestAnimationFrame(() => {
      frameId = requestAnimationFrame(() => {
        const field = node.querySelector<HTMLElement>("[contenteditable]");
        if (!field) {
          return;
        }
        field.focus();
        const range = document.createRange();
        range.selectNodeContents(field);
        range.collapse(false);
        const selection = getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.execCommand("insertText", false, "@");
      });
    });
    return () => cancelAnimationFrame(frameId);
  };

  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();
</script>

<SchemePair>
  {#snippet children(scheme)}
    <div class="flex flex-col gap-space-4">
      {#each STATES as one (one.state)}
        <figure class="flex min-w-0 flex-col gap-space-2">
          <div
            class={[
              "level-pane relative min-w-0 overflow-clip bg-(--ground) px-space-4 contain-layout",
              one.state === "mention" ? "h-110" : "h-44",
            ]}
            {@attach one.state === "mention" ? typeMention : undefined}
          >
            <!-- In the frame's padding, so what the composer floats (the @
                 menu's shadow) draws inside the frame's clip. -->
            <div class="pointer-events-none relative z-1 h-full">
              <Composer
                agentName="Claude Code"
                draft={drafts[scheme].get(one.state) ?? new ComposerDraft()}
                fleet={composerFleet}
                mentionsFrom={SESSIONS.asking}
                onstop={nothing}
                onsubmit={nothing}
                sending={one.state === "sending"}
                showing={`parts-composer-${frame}-${scheme}-${one.state}`}
              />
            </div>
          </div>
          <figcaption class="text-tx-2 type-meta max-phone:ps-space-4">
            {one.label}
          </figcaption>
        </figure>
      {/each}
    </div>
  {/snippet}
</SchemePair>
