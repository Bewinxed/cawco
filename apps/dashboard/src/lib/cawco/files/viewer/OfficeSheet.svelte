<script lang="ts">
  import { fileViewerWords as words } from "@cawco/core/words/file-viewer";
  /**
   * An Excel workbook as a live grid (tsk-587 D11): Silurus's viewer
   * (`XlsxViewer`, @silurus/ooxml as published, libraries.ts) draws the
   * active sheet with its formatting, charts and frozen panes, its sheets as
   * tabs under it (hidden ones dimmed), and cells to select. The workbook
   * drawn is its calculated copy (core office-calculated.ts, D12), never
   * the values it was saved with.
   *
   * CawCo draws the formula bar Silurus leaves to its host: the selected
   * cell's address, then its formula, or its value where it holds none.
   * A cell whose formula the calculation could not work out says so in the
   * bar (`uncalculated`, named by the server), so nothing shown is made up.
   * Sheets past Silurus's default of 250,000 cells are read too
   * (office.ts `WORKSHEET_LIMITS`).
   */
  import type * as Xlsx from "@silurus/ooxml/xlsx";
  import { IconWarningTriangle } from "#lib/icons.js";
  import { loadSilurus } from "./libraries";
  import { failureOf, WORKSHEET_LIMITS } from "./office";

  let {
    bytes,
    uncalculated,
    onread,
  }: {
    bytes: ArrayBuffer;
    /** The cells the calculation could not work out, `Sheet1!B4`. */
    uncalculated: ReadonlySet<string>;
    onread: (read: { sheets: number } | { why: string }) => void;
  } = $props();

  /** What the bar shows of the selected cell. */
  interface Selected {
    address: string;
    /** Its formula, `=SUM(B2:B9)`, or its value where it has none. */
    content: string;
    formula: boolean;
    uncalculated: boolean;
  }

  let selected = $state<Selected | null>(null);

  /** A formula's leading `=`, which Silurus may or may not keep. */
  const LEADING_EQUALS = /^=/u;

  /** Column `col` (from 0) as Excel names it: 0 → A, 26 → AA. */
  function columnName(col: number): string {
    let name = "";
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    }
    return name;
  }

  /** The active cell of `viewer`'s selection, read for the bar. */
  function selectedOf(viewer: Xlsx.XlsxViewer): Selected | null {
    const state = viewer.selectionState;
    if (!state) {
      return null;
    }
    const { row, col } = state.activeCell;
    const address = `${columnName(col)}${row + 1}`;
    const context = viewer.getSelectionContext({ maxCells: 1 });
    const sheet = viewer.sheetNames[viewer.sheetIndex] ?? "";
    const cell =
      context?.kind === "range"
        ? context.cells.find(
            (one) => one.address.row === row && one.address.col === col
          )
        : undefined;
    const formula = cell?.formula;
    return {
      address,
      content: formula
        ? `=${formula.replace(LEADING_EQUALS, "")}`
        : (cell?.displayText ?? ""),
      formula: Boolean(formula),
      uncalculated:
        uncalculated.has(`${sheet}!${address}`) ||
        uncalculated.has(`'${sheet}'!${address}`),
    };
  }

  /** Token `name` as a colour a canvas reads, resolved by the page in `box`'s scheme. */
  function resolvedColor(box: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    box.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }

  const show = (box: HTMLElement) => {
    let viewer: Xlsx.XlsxViewer | undefined;
    let gone = false;
    loadSilurus<typeof Xlsx>("xlsx")
      .then(async ({ XlsxViewer }) => {
        if (gone) {
          return;
        }
        const made: Xlsx.XlsxViewer = new XlsxViewer(box, {
          xlsxWorksheetLimits: WORKSHEET_LIMITS,
          hiddenSheetMode: "dim",
          comments: true,
          mode: "worker",
          // The canvas reads a colour, never a token: the house's focus
          // colour as the page resolves it now.
          selectionColor: resolvedColor(box, "--color-focus-ring"),
          onSelectionStateChange: () => {
            selected = selectedOf(made);
          },
          onSheetChange: () => {
            selected = selectedOf(made);
          },
        });
        viewer = made;
        // Silurus keeps the buffer it is handed: it gets its own copy.
        await made.load(bytes.slice(0));
        if (!gone) {
          onread({ sheets: made.sheetCount });
        }
      })
      .catch((error: unknown) => {
        if (!gone) {
          onread({ why: failureOf(error) });
        }
      });
    return () => {
      gone = true;
      viewer?.destroy();
    };
  };
</script>

<div class="flex size-full min-h-0 flex-col" data-office="sheet">
  <!-- The formula bar: the cell's address in its well, then what the cell
       holds, as a spreadsheet's own bar reads. -->
  <div
    class="flex min-h-c-btn-h-sm flex-none items-center gap-space-2 border-b border-border-hairline bg-surface-page px-space-3 py-space-1"
    data-formula-bar
  >
    {#if selected}
      <output
        aria-label={words.cellLabel}
        class="min-w-12 flex-none rounded-xs bg-surface-recess px-space-2 type-code text-ink-muted tabular-nums"
        >{selected.address}</output
      >
      {#if selected.uncalculated}
        <IconWarningTriangle
          aria-hidden="true"
          class="size-icon-sm flex-none text-status-attn-glyph"
        />
      {/if}
      <p
        class="m-0 min-w-0 flex-1 truncate type-code text-ink-muted data-formula:text-ink-strong"
        data-formula={selected.formula || undefined}
        title={selected.content}
      >
        {selected.content}
      </p>
      {#if selected.uncalculated}
        <p class="m-0 flex-none type-meta text-status-attn-ink">
          {words.uncalculated}
        </p>
      {/if}
    {:else}
      <p class="m-0 min-w-0 flex-1 truncate type-meta text-ink-subtle">
        {words.noCell}
      </p>
    {/if}
  </div>
  <div class="min-h-0 flex-1 bg-surface-raised" {@attach show}></div>
</div>
