<script lang="ts">
  /**
   * The @ menu where a person meets it (MentionMenu.stories.ts): the real
   * composer (Composer) at the foot of a conversation, "@" and `typed`
   * written in its field as a person writes them, the menu risen over it on
   * what the story's hub answers; or the field alone, on the message it holds
   * (MentionField.stories.ts).
   */
  import MessageBody from "../MessageBody.svelte";
  import Composer from "../transcript/Composer.svelte";
  import { ComposerDraft } from "../transcript/composer-draft.svelte";
  import { composerFleet } from "../transcript/composer-fleet";
  import Turn from "../turn/Turn.svelte";
  import Well from "../turn/Well.svelte";
  import Who from "../turn/Who.svelte";
  import { providePlaces } from "./place-marks";
  import { livePlaces } from "./place-marks-live";

  let {
    typed = "",
    held = "Hand the hub side to ",
    again = 0,
  }: {
    /** What is typed after the "@"; null, no "@" is. */
    typed?: string | null;
    /** The message in the field before it. */
    held?: string;
    /** Play again's presses. */
    again?: number;
  } = $props();

  providePlaces(livePlaces);

  const frame = $props.id();
  const nothing = () => undefined;

  const draftWith = (words: string): ComposerDraft => {
    const draft = new ComposerDraft();
    draft.text = words;
    return draft;
  };

  /** Types into the field as a person does, once it is laid out. */
  const types = (words: string) => (node: HTMLElement) => {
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
        document.execCommand("insertText", false, words);
      });
    });
    return () => cancelAnimationFrame(frameId);
  };
</script>

{#key again}
  <div
    class="relative isolate flex h-140 flex-col overflow-clip fold-flat ground-here text-tx"
    data-slot="mention-fixture"
    {@attach typed === null ? undefined : types(`@${typed}`)}
  >
    <div class="tx-columns mx-auto w-full max-w-measure px-inset pt-inset">
      <Turn you>
        <Who name="You" you />
        <Well>
          <div data-slot="words" class="flow-root">
            <MessageBody
              said
              source="Where does the tray chip fix stand? It has to be in tonight's release."
            />
          </div>
        </Well>
      </Turn>
      <Turn>
        <Who name="Claude Code" />
        <MessageBody
          at="mention-said"
          source="The chips wrap at 390 now and the check passes. The hub side still waits on the sign-in move, so I would hand that part to whoever has it open rather than start it twice."
        />
      </Turn>
    </div>
    <div class="pointer-events-none absolute inset-0 z-1">
      <Composer
        agentName="Claude Code"
        draft={draftWith(held)}
        fleet={composerFleet}
        mentionsFrom="s-here"
        onstop={nothing}
        onsubmit={nothing}
        showing={`mention-${frame}`}
      />
    </div>
  </div>
{/key}
