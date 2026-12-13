<script lang="ts">
  /**
   * The states file's frame (FilesList.stories.ts): one session's Files as
   * the bar's card holds it, its reads answered by the hub the states file
   * stands on (files-fixture `FILES_HUB`). A press that leaves Files (a pick, Show
   * in conversation, Ask, Attach) goes nowhere here.
   */
  import { startPageWorkspace } from "../fixtures/page-workspace";
  import FilesList from "./FilesList.svelte";
  import { type ArtifactsView, artifactsView } from "./files.svelte";

  let {
    session,
    view = "thumbnails",
    segmented = false,
    whole = false,
  }: {
    /** The session whose Files these are (files-fixture `SESSIONS`). */
    session: string;
    /** The artifacts as thumbnails or a list, as the person last picked. */
    view?: ArtifactsView;
    segmented?: boolean;
    /** Files at the height of all it holds, every card in sight, its regions scrolling nowhere. */
    whole?: boolean;
  } = $props();
  // The page's workspace started as the app starts it, before FilesList
  // reads a conversation.
  startPageWorkspace();
  $effect.pre(() => {
    artifactsView.set(view);
  });
  const none = () => undefined;
</script>

<div class={["flex min-h-0 flex-col p-space-2", whole ? "h-auto" : "h-120"]}>
  <FilesList
    instanceId={session}
    onask={none}
    onattach={none}
    onpick={none}
    onshow={none}
    {segmented}
  />
</div>
