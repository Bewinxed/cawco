<script lang="ts">
  import notes from "../../../../../../../design/DESIGN.md?raw";
  /**
   * The one file view as the project page opens a file beside the board
   * (the side card on a desk, its own page with Back on a phone), for the
   * design graph: real Office files (fixtures/README.md says whose), the
   * house's design notes in markdown and a module of code, each served by
   * the stage.
   *
   * The stage runs with no hub, which would serve the readers
   * (`/api/file-viewer/`) and a workbook's calculated copy: Silurus is the
   * stage's own bundle of the same published package, and the workbook is
   * one Excel saved, its values its own.
   */
  import PageSurface from "../../side/PageSurface.svelte";
  import SideSurface from "../../side/SideSurface.svelte";
  import FileView from "./FileView.svelte";
  import contract from "./fixtures/contract-redline.docx?url";
  import budget from "./fixtures/monthly-budget.xlsx?url";
  import deck from "./fixtures/regional-outlook.pptx?url";
  import { silurusFrom } from "./libraries";
  import officeCode from "./office.ts?raw";
  import { fileAt, type ViewedFile, wordsFile } from "./viewed-file";

  const SILURUS = {
    docx: () => import("@silurus/ooxml/docx"),
    xlsx: () => import("@silurus/ooxml/xlsx"),
    pptx: () => import("@silurus/ooxml/pptx"),
  };
  silurusFrom((entry) => SILURUS[entry]());

  const FILES: Record<string, () => ViewedFile> = {
    Word: () =>
      fileAt("Services agreement (redline).docx", contract, 39_260, null),
    Excel: () => fileAt("Monthly budget.xlsx", budget, 18_700, null),
    PowerPoint: () => fileAt("Regional outlook.pptx", deck, 46_865, null),
    Markdown: () => wordsFile("DESIGN.md", notes),
    Code: () => wordsFile("office.ts", officeCode),
  };

  let {
    file = "Word",
    phone = false,
  }: {
    /** Which file is open. */
    file?: "Word" | "Excel" | "PowerPoint" | "Markdown" | "Code";
    /** Under 900px: the file is its own page, with Back. */
    phone?: boolean;
  } = $props();

  const opened = $derived(FILES[file]());
</script>

{#snippet view()}
  <div class="flex min-h-0 flex-1 flex-col pt-(--side-room)">
    {#key opened.source.href}
      <FileView file={opened} />
    {/key}
  </div>
{/snippet}

<div class="flex h-dvh min-h-0 w-full flex-col">
  {#if phone}
    <PageSurface
      backTo="cawco"
      label={opened.name}
      onclose={() => undefined}
      title={opened.name}
    >
      {@render view()}
    </PageSurface>
  {:else}
    <SideSurface
      label="A file of the project's folder"
      of="file"
      onclose={() => undefined}
      title={opened.name}
    >
      {@render view()}
    </SideSurface>
  {/if}
</div>
