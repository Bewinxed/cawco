<script lang="ts">
  /**
   * An Excel workbook, live: one sheet's grid at a time (@silurus/ooxml's
   * XlsxSheetViewer, drawn on canvas), its cells selectable, its notes and
   * threaded comments opening on their cells. Over the grid, the formula
   * bar names the selected cell by its coordinate and says its formula, or
   * its value where it holds none, in the code face with ligatures off so
   * `=SUM(B2:B9)` reads as written. Under it, the sheets' tabs.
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
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  let {
    bytes,
    stored,
    onfail,
  }: {
    bytes: ArrayBuffer;
    /** The hub served it with the results it was saved with. */
    stored: boolean;
    onfail: (why: string) => void;
  } = $props();

  let viewer = $state<XlsxSheetViewer | null>(null);
  let sheets = $state<string[]>([]);
  let shown = $state("0");
  /** The selected cell: its coordinate and what the bar says of it. */
  let cell = $state<{ at: string; says: string; formula: boolean } | null>(
    null
  );

  /** A column's letters, from its number (1 is A). */
  const letters = (col: number): string => {
    let at = col;
    let out = "";
    while (at > 0) {
      const rest = (at - 1) % 26;
      out = String.fromCharCode(65 + rest) + out;
      at = Math.floor((at - 1) / 26);
    }
    return out;
  };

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
    cell = {
      at: `${letters(col)}${row}`,
      says: formula ? written : (held?.displayText ?? ""),
      formula: Boolean(formula),
    };
  };

  /**
   * The grid in `slot`, the room between the formula bar and the tabs: its
   * canvas made the slot's size, and made it again (the grid laid out anew)
   * whenever the slot's size changes. The viewer fixes its canvas's box at
   * the size it is given, so the slot's own size is what it is given.
   */
  const mount = (slot: HTMLElement) => {
    const canvas = document.createElement("canvas");
    const fill = () => {
      canvas.style.width = `${slot.clientWidth}px`;
      canvas.style.height = `${slot.clientHeight}px`;
    };
    fill();
    slot.append(canvas);
    const sheet = new XlsxSheetViewer(canvas, {
      comments: true,
      onSelectionContextChange: selected,
      onSheetChange: (index) => {
        shown = String(index);
      },
      onError: (error) => onfail(failureWords(error)),
    });
    const accent = getComputedStyle(slot)
      .getPropertyValue("--ooxml-xlsx-chrome-accent")
      .trim();
    if (accent) {
      sheet.setSelectionColor(accent);
    }
    let loaded = false;
    const sized = frameObserver(() => {
      if (loaded) {
        fill();
        sheet.relayout().catch(() => undefined);
      }
    });
    sheet.load(bytes.slice(0)).then(
      () => {
        loaded = true;
        viewer = sheet;
        sheets = sheet.sheetNames;
        shown = String(sheet.sheetIndex);
        sheet.setSelection("A1");
        sized.observe(slot);
      },
      (error: unknown) => onfail(failureWords(error))
    );
    return () => {
      sized.disconnect();
      viewer = null;
      sheet.destroy();
      slot.replaceChildren();
    };
  };

  const pick = (value: string) => {
    shown = value;
    viewer?.goToSheet(Number(value)).catch((error: unknown) => {
      onfail(failureWords(error));
    });
  };
</script>

<div class="ooxml-house flex min-h-0 flex-1 flex-col" data-slot="sheet-view">
  <div
    class="flex flex-none items-center gap-space-3 border-b border-border-hairline bg-surface-raised px-space-4 py-space-2"
    data-slot="formula-bar"
  >
    <span
      class="w-14 flex-none truncate font-mono liga-none num text-size-code text-ink-strong"
      data-slot="cell-at">{cell?.at ?? ""}</span
    >
    <span class="h-4 w-px flex-none bg-border-hairline" aria-hidden="true"
    ></span>
    <span
      class={[
        "min-w-0 flex-1 truncate liga-none num",
        cell?.formula
          ? "font-mono text-size-code text-ink-strong"
          : "type-body text-ink-strong",
      ]}
      data-slot="cell-says"
      title={cell?.says}>{cell?.says ?? ""}</span
    >
    {#if stored}
      <span class="flex-none type-meta text-ink-muted" data-slot="stored"
        >{fileCardWords.storedValues}</span
      >
    {/if}
  </div>
  <div
    class="flex min-h-0 flex-1 overflow-hidden"
    data-slot="sheet-grid"
    {@attach mount}
  ></div>
  {#if sheets.length > 1}
    <div
      class="flex-none overflow-x-auto border-t border-border-hairline bg-surface-raised px-space-3 py-space-2 no-scrollbar"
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
