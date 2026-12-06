/**
 * Each kind of thing waiting on him, as its card on Home names it: its
 * word, its glyph (the waiting list's own where it has one: waiting/
 * WaitingList's `KIND_GLYPH`); the hue its tile draws the glyph in is
 * NeedCard's, keyed on the cell's kind. A
 * kind is told apart, never a status, so its hue is a label's (DESIGN.md,
 * Colour: "a hue picked to tell things apart"); work that failed is a
 * status, its tile the danger tone's.
 */
import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import type { IconTileTone } from "#lib/components/ui/icon-tile/index.js";
import {
  IconDecisions,
  IconEye,
  IconListCheck,
  IconQuestion,
  IconShieldKeyhole,
} from "#lib/icons.js";
import type { ShapeNeedKind } from "./home-shape";

interface NeedKind {
  /** Its glyph; none where its tone draws its status's own. */
  icon?: Component<SVGAttributes<SVGSVGElement>>;
  tone: IconTileTone;
  word: string;
}

export const NEED_KIND: Record<ShapeNeedKind, NeedKind> = {
  permission: {
    word: "Permission",
    icon: IconShieldKeyhole,
    tone: "default",
  },
  question: {
    word: "Question",
    icon: IconQuestion,
    tone: "default",
  },
  preview: {
    word: "Preview",
    icon: IconEye,
    tone: "default",
  },
  decision: {
    word: "Decision",
    icon: IconDecisions,
    tone: "default",
  },
  review: {
    word: "Review",
    icon: IconListCheck,
    tone: "default",
  },
  failed: { word: "Failed", tone: "danger" },
};
