<script lang="ts">
  /**
   * An Excel workbook, live: one sheet's grid at a time (@silurus/ooxml's
   * XlsxSheetViewer, read and drawn in a worker of its own), its cells
   * selectable, its notes and threaded comments opening on their cells, on
   * the viewer's own ground (SideSurface `recessed={false}`). Over the grid,
   * under the floating head, the formula bar names the selected cell by its
   * coordinate and says its formula, or its value where it holds none. Under
   * it, the sheets' tabs.
   *
   * Handed `onEdit`, the formula bar is the cell's field, as a spreadsheet's
   * is: a cell's formula, or its value as it would be typed (sheet-value.ts),
   * goes into it when the cell is selected; Enter or Save sends what was typed for
   * that cell, Escape or Cancel puts it back. While an edit is typed it
   * keeps its cell: the bar holds the edit's coordinate whatever else is
   * selected, until it is saved or put back. A refused edit stays in the
   * field with the reason under it. Without `onEdit` the bar only reads.
   *
   * Two fingers zoom the grid (file-zoom.svelte.ts); one still scrolls it and
   * picks a cell.
   *
   * The values are those the hub served: a workbook's calculated copy
   * (hub office-copy.ts), its results worked out now. One the hub could not
   * calculate is served as stored, and the bar says so.
   */
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import {
    type XlsxSelectionContext,
    XlsxSheetViewer,
  } from "@silurus/ooxml/xlsx";
  import { untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { IconCheck, IconClose } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import type { FilePlace, SendEdit } from "./file-viewer";
  import { zoomsViewer } from "./file-zoom.svelte";
  import { openLink } from "./open-link";
  import { cellName, editable } from "./sheet-value";

  let {
    bytes,
    stored,
    onfail,
    ondrawn,
    onEdit,
    place = $bindable({}),
  }: {
    bytes: ArrayBuffer;
    /** The hub served it with the results it was saved with. */
    stored: boolean;
    onfail: (error: unknown) => void;
    /** It is drawn: the skeleton it stands behind goes. */
    ondrawn: () => void;
    /** Saves a cell's edit; none, and the bar only reads. */
    onEdit?: SendEdit;
    /** The sheet and cell it opens on, kept as the person moves. */
    place?: FilePlace;
  } = $props();

  const uid = $props.id();
  let viewer = $state.raw<XlsxSheetViewer | null>(null);
  let sheets = $state<string[]>([]);
  let shown = $state("0");
  /** The selected cell: its coordinate, what the bar says of it, and what its field holds to edit. */
  let cell = $state<{
    at: string;
    says: string;
    formula: boolean;
    edits: string;
  } | null>(null);
  /** An edit typed and not yet saved: its sheet and cell, what the cell held, and what is typed. */
  let draft = $state<{
    sheet: string;
    at: string;
    was: string;
    value: string;
  } | null>(null);
  let saving = $state(false);
  let refused = $state<string | null>(null);

  const dirty = $derived(draft !== null && draft.value !== draft.was);
  $effect(() => {
    place.typing = dirty ? 1 : 0;
  });

  // @limit external: the most cells of one sheet @silurus/ooxml 0.91.2 takes (its worksheet ceiling, twice its default); a sheet past it is offered as a download
  const CELLS_MOST = 500_000;
  /** How small the grid is zoomed: half its size, for more of a wide sheet at once. */
  const ZOOM_LEAST = 0.5;

  const selected = (context: XlsxSelectionContext | null) => {
    if (context?.kind !== "range") {
      cell = null;
      return;
    }
    const { row, col } = context.selection.activeCell;
    const held = context.cells.find(
      (one) => one.address.row === row && one.address.col === col
    );
    const formula = held?.formula;
    const written = formula?.startsWith("=") ? formula : `=${formula}`;
    const at = cellName(col, row);
    cell = {
      at,
      says: formula ? written : (held?.displayText ?? ""),
      formula: Boolean(formula),
      edits: editable(held),
    };
    place.cell = at;
    // An edit nothing was typed into follows the selection.
    if (draft && !dirty && !saving) {
      draft = null;
      refused = null;
    }
  };

  /**
   * The grid in `slot`, the room between the formula bar and the tabs. The
   * viewer stands its canvas in a box of its own, sized at the canvas's
   * size as it is made; that box is made to fill the slot, so the grid
   * takes the slot's laid-out width and height, and the viewer's own
   * observer of its grid lays it out again as the slot's size changes. Its
   * `relayout()` is never called: it sizes that box from the canvas's drawn
   * box (`getBoundingClientRect`), which a scaled container (the design
   * graph's stage at `scale(0.882)`) shrinks by its scale, so each call
   * would draw the grid smaller than its room.
   */
  const mount = (slot: HTMLElement) => {
    const canvas = document.createElement("canvas");
    canvas.style.width = `${slot.clientWidth}px`;
    canvas.style.height = `${slot.clientHeight}px`;
    slot.append(canvas);
    const sheet = new XlsxSheetViewer(canvas, {
      comments: true,
      mode: "worker",
      onHyperlinkClick: (target) => {
        if (target.kind === "external") {
          openLink(target.url);
        } else {
          sheet.scrollToCell(target.ref).catch(() => undefined);
        }
      },
      xlsxWorksheetLimits: { maxCells: CELLS_MOST },
      onSelectionContextChange: selected,
      onSheetChange: (index) => {
        shown = String(index);
        place.sheet = index;
      },
      onScaleChange: (scale) => {
        place.zoom = scale;
      },
      onError: onfail,
    });
    const zoomed = zoomsViewer({
      least: () => ZOOM_LEAST,
      scale: () => sheet.getScale(),
    })(slot);
    const box = slot.firstElementChild;
    if (box instanceof HTMLElement) {
      box.style.cssText =
        "position:relative;display:block;overflow:hidden;flex:1 1 0%;min-width:0;min-height:0;";
    }
    const accent = getComputedStyle(slot)
      .getPropertyValue("--ooxml-xlsx-chrome-accent")
      .trim();
    if (accent) {
      sheet.setSelectionColor(accent);
    }
    // Where it opens is read once: the place it keeps as the person moves
    // is never a reason to draw the grid again.
    const start = untrack(() => ({
      sheet: place.sheet,
      cell: place.cell,
      zoom: place.zoom,
    }));
    let live = true;
    sheet
      .load(bytes.slice(0))
      .then(async () => {
        if (!live) {
          return;
        }
        if (
          start.sheet !== undefined &&
          start.sheet !== sheet.sheetIndex &&
          start.sheet < sheet.sheetCount
        ) {
          await sheet.goToSheet(start.sheet);
        }
        if (!live) {
          return;
        }
        ondrawn();
        viewer = sheet;
        sheets = sheet.sheetNames;
        shown = String(sheet.sheetIndex);
        if (start.zoom !== undefined) {
          sheet.setScale(start.zoom);
        }
        sheet.setSelection(start.cell ?? "A1");
      })
      .catch((error: unknown) => {
        if (live) {
          onfail(error);
        }
      });
    return () => {
      live = false;
      viewer = null;
      zoomed?.();
      sheet.destroy();
      slot.replaceChildren();
    };
  };

  const pick = (value: string) => {
    shown = value;
    viewer?.goToSheet(Number(value)).catch((error: unknown) => {
      onfail(error);
    });
  };

  /** What the field holds: the edit typed, else the selected cell's. */
  const field = $derived(draft ? draft.value : (cell?.edits ?? ""));

  const typed = (event: Event) => {
    const { value } = event.currentTarget as HTMLInputElement;
    refused = null;
    if (draft) {
      draft.value = value;
    } else if (cell) {
      draft = {
        sheet: sheets[Number(shown)] ?? "",
        at: cell.at,
        was: cell.edits,
        value,
      };
    }
  };

  const cancel = () => {
    draft = null;
    refused = null;
  };

  const save = async () => {
    if (!(onEdit && draft && dirty) || saving) {
      return;
    }
    const edit = draft;
    saving = true;
    refused = null;
    try {
      await onEdit({
        kind: "excel-cell",
        sheet: edit.sheet,
        cell: edit.at,
        value: edit.value,
      });
      draft = null;
    } catch (error) {
      refused = failureWords(error);
    } finally {
      saving = false;
    }
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      save();
    } else if (event.key === "Escape" && draft) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  };
</script>

{#snippet storedBadge()}
  {#if stored}
    <span class="flex-none type-meta text-tx-2" data-slot="stored"
      >{fileCardWords.storedValues}</span
    >
  {/if}
{/snippet}

<div class="ooxml-house flex min-h-0 flex-1 flex-col" data-slot="sheet-view">
  <!-- The formula bar clears the card's floating head on the card's own
       ground, the grid's, so no band stands between them. -->
  <div
    class="flex-none border-b border-ui pt-side-room"
    data-slot="formula-bar"
  >
    <div
      class={[
        "flex items-center gap-items px-inset",
        onEdit ? "py-inside" : "py-items",
      ]}
    >
      <span
        class={[
          "w-14 flex-none truncate num type-code",
          dirty ? "text-accent" : "text-tx",
        ]}
        data-slot="cell-at">{draft?.at ?? cell?.at ?? ""}</span
      >
      <span class="h-4 w-px flex-none bg-ui" aria-hidden="true"></span>
      {#if onEdit}
        <Input
          aria-describedby={refused ? `${uid}-refused` : undefined}
          aria-invalid={refused ? true : undefined}
          aria-label={fileCardWords.cellValue}
          autocomplete="off"
          class="min-w-0 flex-1"
          data-slot="cell-field"
          disabled={!(cell || draft)}
          face="mono"
          look="inline"
          oninput={typed}
          onkeydown={keys}
          readonly={saving}
          spellcheck={false}
          text="code"
          tone={dirty ? "edited" : undefined}
          value={field}
        />
        {@render storedBadge()}
        <!-- Cancel's and Save's room is kept while nothing is typed, so the
             field holds its width as typing starts. -->
        <div class="flex flex-none" data-slot="cell-actions">
          {#if dirty && !saving}
            <Button
              aria-label={fileCardWords.cancel}
              onclick={cancel}
              size="icon-sm"
              title={fileCardWords.cancel}
              variant="ghost"><IconClose aria-hidden="true" /></Button
            >
          {:else}
            <span aria-hidden="true" class="size-control-sm"></span>
          {/if}
          {#if saving}
            <span
              class="flex size-control-sm items-center justify-center"
              data-slot="cell-saving"
            >
              <Spinner aria-label={fileCardWords.saving} tone="muted" />
            </span>
          {:else if dirty}
            <Button
              aria-label={fileCardWords.save}
              onclick={save}
              size="icon-sm"
              title={fileCardWords.save}
              variant="ghost"><IconCheck aria-hidden="true" /></Button
            >
          {:else}
            <span aria-hidden="true" class="size-control-sm"></span>
          {/if}
        </div>
      {:else}
        <span
          class={[
            "min-w-0 flex-1 truncate num text-tx",
            cell?.formula ? "type-code" : "type-body",
          ]}
          data-slot="cell-says"
          title={cell?.says}>{cell?.says ?? ""}</span
        >
        {@render storedBadge()}
      {/if}
    </div>
    {#if refused}
      <p
        class="m-0 px-inset pb-items type-meta text-danger"
        data-slot="cell-refused"
        id="{uid}-refused"
        role="alert"
      >
        {refused}
      </p>
    {/if}
  </div>
  <div
    class="flex min-h-0 flex-1 overflow-hidden fold-flat"
    data-slot="sheet-grid"
    {@attach mount}
  ></div>
  {#if sheets.length > 1}
    <div
      class="flex-none overflow-x-auto border-t border-ui px-inset pt-items fold-room-items no-scrollbar"
      data-slot="sheet-tabs"
    >
      <Tabs.Root onValueChange={pick} value={shown}>
        <Tabs.List aria-label={fileCardWords.sheets} class="w-max">
          {#each sheets as sheetName, at (at)}
            <Tabs.Trigger value={String(at)}>{sheetName}</Tabs.Trigger>
          {/each}
        </Tabs.List>
      </Tabs.Root>
    </div>
  {/if}
</div>
