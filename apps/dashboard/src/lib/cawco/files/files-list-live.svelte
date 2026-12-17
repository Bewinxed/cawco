<script lang="ts">
  /**
   * The states file's frame (FilesList.stories.ts): one session's Files as
   * the bar's card holds it, its reads answered by the hub the states file
   * stands on (files-fixture `FILES_HUB`). A press that leaves Files (a pick, Show
   * in conversation, Ask, Attach) goes nowhere here.
   */
  import { startPageWorkspace } from "../fixtures/page-workspace";
  import FilesList from "./FilesList.svelte";
  import {
    type FilesLook,
    type FilesRegion,
    filesLook,
    filesShown,
  } from "./files.svelte";

  let {
    session,
    view = "thumbnails",
    whole = false,
    tabbed = false,
    shown = "artifacts",
  }: {
    /** The session whose Files these are (files-fixture `SESSIONS`). */
    session: string;
    /** Both lists as thumbnails or rows, as the person last picked. */
    view?: FilesLook;
    /** Files at the height of all it holds, every card in sight, its regions scrolling nowhere. */
    whole?: boolean;
    /** One list at a time under a switch, as the phone's sheet shows Files. */
    tabbed?: boolean;
    /** The list the switch was left on. */
    shown?: FilesRegion;
  } = $props();
  // The page's workspace started as the app starts it, before FilesList
  // reads a conversation.
  startPageWorkspace();
  $effect.pre(() => {
    filesLook.set("artifacts", view);
    filesLook.set("attachments", view);
    filesShown.set(session, shown);
  });
  const none = () => undefined;
</script>

<div class={["flex min-h-0 flex-col p-items", whole ? "h-auto" : "h-120"]}>
  <FilesList
    instanceId={session}
    onask={none}
    onattach={none}
    onpick={none}
    onshow={none}
    {tabbed}
  />
</div>
