/**
 * The canvas's tool rail (the artifact panel's surface brief, Artifact panel, canvas and ink): two
 * floating groups in the panel material over Excalidraw, whose own chrome
 * is hidden. Tools at the top-left (select, hand, pen, shapes as a menu,
 * arrow, text, Image, eraser), view at the top-right (zoom as a menu, Dock,
 * Done, and Remove while the canvas stands in the composer). A tool is
 * Excalidraw's own (`setActiveTool`); the chosen one is the one Excalidraw
 * reports (`appState.activeTool`), save while the pencil's double-tap has
 * swapped the eraser into the box of the tool the pen was on: that box
 * stays chosen and shows the eraser. Image is no tool: it opens a picker
 * whose file is checked as a pasted one is (images.ts). Dock (Undock while
 * the host says the canvas is docked), Done and Remove are the host's: they
 * post `cawco:dock`, `cawco:undock`, `cawco:done` and `cawco:remove` to it.
 *
 * Every control names what it does in `data-action`; the rail has one
 * press handler that reads it.
 */

import { RAIL_SAYS } from "@cawco/core/page-wire";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
} from "@excalidraw/excalidraw/types";
import {
  type ChangeEvent,
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { type Glyph, Icon } from "./icons";
import { IMAGE_ACCEPT, placeImage, refusalOf } from "./images";
import { sayToHost } from "./say";

/** Excalidraw's tools the rail offers. */
const TOOLS = [
  "selection",
  "hand",
  "freedraw",
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "text",
  "eraser",
] as const;
export type Tool = (typeof TOOLS)[number];

/** The rail's tool a control's `data-action` names; undefined for a name the rail offers no tool by. */
const toolNamed = (name: string | undefined): Tool | undefined =>
  TOOLS.find((tool) => tool === name);

const SHAPES: { tool: Tool; label: string; glyph: Glyph; key: string }[] = [
  { tool: "rectangle", label: "Rectangle", glyph: "rectangle", key: "R" },
  { tool: "diamond", label: "Diamond", glyph: "rectangle", key: "D" },
  { tool: "ellipse", label: "Ellipse", glyph: "ellipse", key: "O" },
];

/** The rail's own tools, in order, around the shapes' menu. */
const BEFORE_SHAPES: { tool: Tool; label: string; glyph: Glyph }[] = [
  { tool: "selection", label: "Select (V)", glyph: "select" },
  { tool: "hand", label: "Hand (H)", glyph: "hand" },
  { tool: "freedraw", label: "Pen (P)", glyph: "pen" },
];
const AFTER_SHAPES: { tool: Tool; label: string; glyph: Glyph }[] = [
  { tool: "arrow", label: "Arrow (A)", glyph: "arrow" },
  { tool: "text", label: "Text (T)", glyph: "text" },
];
/** The last tool, after the Image box. */
const LAST: { tool: Tool; label: string; glyph: Glyph }[] = [
  { tool: "eraser", label: "Eraser (E)", glyph: "eraser" },
];
/** Excalidraw's key for its image tool, which opens the rail's picker instead. */
const IMAGE_KEY = "9";

/** Excalidraw's zoom bounds. */
const ZOOM_MIN = 0.1;
// @limit external: Excalidraw's MAX_ZOOM (https://github.com/excalidraw/excalidraw/blob/master/packages/common/src/constants.ts)
const ZOOM_MAX = 30;
/** One step of Zoom in or out. Excalidraw's own step. */
const ZOOM_STEP = 0.1;

/** Zooms about the middle of the canvas, as Excalidraw's own zoom does. */
const zoomTo = (api: ExcalidrawImperativeAPI, next: number) => {
  const state = api.getAppState();
  const value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
  const x = state.width / 2;
  const y = state.height / 2;
  const sceneX = x / state.zoom.value - state.scrollX;
  const sceneY = y / state.zoom.value - state.scrollY;
  api.updateScene({
    appState: {
      // Library gap: Excalidraw brands a zoom it has bounded (types.d.ts
      // `NormalizedZoomValue`), and its package entry exports no maker of
      // one (`getNormalizedZoom` sits in a subpath its `exports` give types
      // alone): `value` is held to its bounds above.
      zoom: { value: value as NormalizedZoomValue },
      scrollX: x / value - sceneX,
      scrollY: y / value - sceneY,
    },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
};

/** What a control's `data-action` does. */
const perform = (
  api: ExcalidrawImperativeAPI,
  action: string,
  reduced: () => boolean
) => {
  const [kind, what] = action.split(":");
  if (kind === "tool") {
    const tool = toolNamed(what);
    if (tool) {
      api.setActiveTool({ type: tool });
    }
  } else if (kind === "host") {
    const said = RAIL_SAYS.find((one) => one === `cawco:${what}`);
    if (said) {
      sayToHost({ type: said });
    }
  } else if (what === "in" || what === "out") {
    const zoom = api.getAppState().zoom.value;
    zoomTo(api, what === "in" ? zoom + ZOOM_STEP : zoom - ZOOM_STEP);
  } else if (what === "actual") {
    zoomTo(api, 1);
  } else if (what === "fit") {
    api.scrollToContent(undefined, { fitToContent: true, animate: !reduced() });
  }
};

/** The control a press landed on, with what it does. */
const actionAt = (event: MouseEvent<HTMLElement>) =>
  event.currentTarget.dataset.action;

/** The rail's one press handler, which every box and item takes. */
const Press = createContext<(event: MouseEvent<HTMLElement>) => void>(
  () => undefined
);

/** What a swapped box reads while it shows the eraser. */
const [ERASER] = LAST;

interface Layer {
  glyph: Glyph;
  key: number;
  swap?: "in" | "out";
}

/**
 * A box's glyph, which swaps on the house's glyph swap (the dashboard's
 * `icon-swap`): when the box is `swapped` the glyph going out and the one
 * coming in share the box's one cell, the one leaving sliding out toward
 * the end and the one arriving sliding in from the start, each fading on
 * its slide (canvas.css, `.rail-glyph`); any other change of glyph lands at
 * once.
 */
function SwapGlyph({ glyph, swapped }: { glyph: Glyph; swapped: boolean }) {
  const [layers, setLayers] = useState<Layer[]>([{ glyph, key: 0 }]);
  const [was, setWas] = useState({ glyph, swapped });
  if (was.glyph !== glyph || was.swapped !== swapped) {
    setWas({ glyph, swapped });
    const key = Math.max(...layers.map((one) => one.key)) + 1;
    setLayers(
      was.swapped === swapped
        ? [{ glyph, key }]
        : [
            ...layers
              .filter((one) => one.swap !== "out")
              .map((one) => ({ ...one, swap: "out" as const })),
            { glyph, key, swap: "in" },
          ]
    );
  }
  const landed = (layer: Layer) => () =>
    setLayers((now) =>
      layer.swap === "out"
        ? now.filter((one) => one.key !== layer.key)
        : now.map((one) =>
            one.key === layer.key ? { glyph: one.glyph, key: one.key } : one
          )
    );
  return (
    <span className="rail-glyphs">
      {layers.map((layer) => (
        <span
          className="rail-glyph"
          data-glyph={layer.glyph}
          data-swap={layer.swap}
          key={layer.key}
          onAnimationEnd={layer.swap ? landed(layer) : undefined}
        >
          <Icon name={layer.glyph} />
        </span>
      ))}
    </span>
  );
}

function Box({
  action,
  chosen,
  glyph,
  label,
  shape,
  swapped = false,
}: {
  action: string;
  chosen?: boolean;
  glyph: Glyph;
  label: string;
  shape?: Tool;
  /** Showing the eraser in this tool's place (the pencil's double-tap). */
  swapped?: boolean;
}) {
  const press = useContext(Press);
  const named = swapped ? ERASER.label : label;
  return (
    <button
      aria-label={named}
      aria-pressed={chosen}
      className="rail-box"
      data-action={action}
      data-chosen={chosen || undefined}
      data-shape={shape}
      onClick={press}
      title={named}
      type="button"
    >
      <SwapGlyph glyph={swapped ? ERASER.glyph : glyph} swapped={swapped} />
    </button>
  );
}

/** A box whose press opens a menu of items under it; picking an item closes it, unless the item stays (`data-stay`). */
function MenuBox({
  label,
  glyph,
  chosen,
  shape,
  swapped = false,
  children,
}: {
  children: ReactNode;
  chosen?: boolean;
  glyph: Glyph;
  label: string;
  shape?: Tool;
  /** Showing the eraser in its shape's place (the pencil's double-tap). */
  swapped?: boolean;
}) {
  const [open, setOpen] = useState(false);
  /** Whether the menu was opened from the keyboard: its focus moves in, and back out on close. */
  const byKeyboard = useRef<boolean>(false);
  const id = useId();
  const holder = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) {
      return;
    }
    if (byKeyboard.current) {
      list.current?.querySelector<HTMLElement>("[data-action]")?.focus();
    }
    const outside = (event: PointerEvent) => {
      if (!(
        event.target instanceof Node && holder.current?.contains(event.target)
      )) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);
  const close = useCallback(() => {
    setOpen(false);
    if (byKeyboard.current) {
      trigger.current?.focus();
    }
  }, []);
  const toggle = useCallback((event: MouseEvent) => {
    byKeyboard.current = event.detail === 0;
    setOpen((was) => !was);
  }, []);
  const picked = useCallback(
    (event: MouseEvent) => {
      const item =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-action]")
          : null;
      if (item && !item.hasAttribute("data-stay")) {
        close();
      }
    },
    [close]
  );
  const keys = useCallback(
    (event: KeyboardEvent) => {
      const items = [
        ...(list.current?.querySelectorAll<HTMLElement>("[data-action]") ?? []),
      ];
      const active = document.activeElement;
      const at = active instanceof HTMLElement ? items.indexOf(active) : -1;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        items[(at + step + items.length) % items.length]?.focus();
      }
    },
    [close]
  );
  return (
    <div className="rail-menu-holder" ref={holder}>
      <button
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={label}
        className="rail-box"
        data-chosen={chosen || undefined}
        data-shape={swapped ? undefined : shape}
        onClick={toggle}
        ref={trigger}
        title={label}
        type="button"
      >
        <SwapGlyph glyph={swapped ? ERASER.glyph : glyph} swapped={swapped} />
      </button>
      {open ? (
        <div
          aria-label={label}
          className="rail-menu"
          id={id}
          onClick={picked}
          onKeyDown={keys}
          ref={list}
          role="menu"
          tabIndex={-1}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** One of a menu's items: a command, or (`checked` given) one of a set the tool is. */
function Item({
  action,
  checked,
  glyph,
  hint,
  label,
  shape,
  stay,
}: {
  action: string;
  checked?: boolean;
  glyph: Glyph;
  hint?: string;
  label: string;
  shape?: Tool;
  stay?: boolean;
}) {
  const press = useContext(Press);
  const inside = (
    <>
      <Icon name={glyph} />
      <span className="rail-item-label">{label}</span>
      {hint ? <span className="rail-item-hint">{hint}</span> : null}
    </>
  );
  return checked === undefined ? (
    <button
      className="rail-item"
      data-action={action}
      data-stay={stay || undefined}
      onClick={press}
      role="menuitem"
      tabIndex={-1}
      type="button"
    >
      {inside}
    </button>
  ) : (
    <button
      aria-checked={checked}
      className="rail-item"
      data-action={action}
      data-shape={shape}
      onClick={press}
      role="menuitemradio"
      tabIndex={-1}
      type="button"
    >
      {inside}
      <span className="rail-item-tick" data-on={checked}>
        <Icon name="tick" />
      </span>
    </button>
  );
}

export function Rail({
  api,
  docked,
  handsBack,
  onPick,
  onRefuse,
  reduced,
  swappedFrom,
  tool,
}: {
  api: ExcalidrawImperativeAPI;
  /** The host stands the canvas in its artifact panel: Dock reads Undock, and Remove is not offered. */
  docked: boolean;
  /** A composer where it stands takes the canvas back: Dock or Undock, and Done. None in an artifact's own tab. */
  handsBack: boolean;
  /** A tool picked here: the pencil's swap, if one stands, ends. */
  onPick: () => void;
  /** A picked file the canvas won't take, said over its grid. */
  onRefuse: (why: string) => void;
  reduced: () => boolean;
  /** The tool whose box shows the eraser in its place (the pencil's double-tap); null when none does. */
  swappedFrom: string | null;
  tool: string;
}) {
  /** The Image box's file picker (images.ts): its own, so a picked file is checked as a pasted one is. */
  const picker = useRef<HTMLInputElement>(null);
  /**
   * The tools' group, which wraps to more rows where the page is too narrow
   * for it: its height, as drawn, is what the view's group stands clear of
   * where the two stack (canvas.css `--rail-tools-h`, on the host).
   */
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const group = tools.current;
    const host = group?.parentElement;
    if (!(group && host)) {
      return;
    }
    const measured = new ResizeObserver(() =>
      host.style.setProperty("--rail-tools-h", `${group.offsetHeight}px`)
    );
    measured.observe(group);
    return () => measured.disconnect();
  }, []);
  const picked = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = "";
      if (!file) {
        return;
      }
      const why = refusalOf(file);
      if (why) {
        onRefuse(why);
        return;
      }
      placeImage(api, file).catch((error: unknown) =>
        onRefuse(
          `That image couldn't be read (${error instanceof Error ? error.message : String(error)}), so it wasn't added. Pick another file.`
        )
      );
    },
    [api, onRefuse]
  );
  // Excalidraw's own key for its image tool opens this picker instead: one way in, checked.
  useEffect(() => {
    const keyed = (event: globalThis.KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.key !== IMAGE_KEY ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest("input, textarea, [contenteditable]")
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      onPick();
      picker.current?.click();
    };
    window.addEventListener("keydown", keyed, true);
    return () => window.removeEventListener("keydown", keyed, true);
  }, [onPick]);
  const pressed = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const action = actionAt(event);
      if (action === "image:pick") {
        onPick();
        picker.current?.click();
        return;
      }
      if (action?.startsWith("tool:")) {
        onPick();
      }
      if (action) {
        perform(api, action, reduced);
      }
    },
    [api, onPick, reduced]
  );
  // The box that reads as chosen: the swapped one's while the pencil's swap stands.
  const chosen = swappedFrom ?? tool;
  const shape = SHAPES.find((one) => one.tool === chosen) ?? SHAPES[0];
  const box = (one: { tool: Tool; label: string; glyph: Glyph }) => (
    <Box
      action={`tool:${one.tool}`}
      chosen={chosen === one.tool}
      glyph={one.glyph}
      key={one.tool}
      label={one.label}
      swapped={swappedFrom === one.tool}
    />
  );
  return (
    <Press.Provider value={pressed}>
      <div
        aria-label="Tools"
        className="rail rail-tools"
        ref={tools}
        role="toolbar"
      >
        {BEFORE_SHAPES.map(box)}
        <MenuBox
          chosen={SHAPES.some((one) => one.tool === chosen)}
          glyph={shape.glyph}
          label="Shapes"
          shape={shape.tool}
          swapped={SHAPES.some((one) => one.tool === swappedFrom)}
        >
          {SHAPES.map((one) => (
            <Item
              action={`tool:${one.tool}`}
              checked={tool === one.tool}
              glyph={one.glyph}
              hint={one.key}
              key={one.tool}
              label={one.label}
              shape={one.tool}
            />
          ))}
        </MenuBox>
        {AFTER_SHAPES.map(box)}
        <Box action="image:pick" glyph="gallery" label="Image (9)" />
        {LAST.map(box)}
        <input
          accept={IMAGE_ACCEPT}
          className="rail-picker"
          hidden
          onChange={picked}
          ref={picker}
          tabIndex={-1}
          type="file"
        />
      </div>
      <div aria-label="View" className="rail rail-view" role="toolbar">
        <MenuBox glyph="zoomIn" label="Zoom">
          <Item action="zoom:in" glyph="zoomIn" label="Zoom in" stay />
          <Item action="zoom:out" glyph="zoomOut" label="Zoom out" stay />
          <Item action="zoom:actual" glyph="actualSize" label="Actual size" />
          <Item action="zoom:fit" glyph="fit" label="Zoom to fit" />
        </MenuBox>
        {handsBack ? (
          <>
            <Box
              action={docked ? "host:undock" : "host:dock"}
              glyph="dock"
              label={docked ? "Undock" : "Dock"}
            />
            <Box action="host:done" glyph="done" label="Done" />
          </>
        ) : null}
        {/* Remove takes the canvas out of the message, which only the composer's holds. */}
        {docked ? null : (
          <Box action="host:remove" glyph="remove" label="Remove" />
        )}
      </div>
    </Press.Provider>
  );
}
