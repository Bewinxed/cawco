/**
 * What a composer in the app reads of the fleet, and the parts a
 * conversation's composer shows: the live store and its reads, a queued
 * message's lift, a harness's refusal and its relaunch, `/mcp auth`'s
 * sign-in, and the delegate tray, the away note and the project offer on
 * its stack, the minimized question's face, the recall wheel, the canvas
 * and the suggestion chips. All but the two cards of an ask, which hold a
 * composer themselves: composer-fleet.ts adds them, and Composer takes the
 * whole by its type from here, so neither imports the other.
 */

import type { Component } from "svelte";
import { mcpSignInIntent, signInToMcp } from "../fleet";
import HarnessBlock from "../HarnessBlock.svelte";
import {
  forgetRelaunch,
  harnessBlockOf,
  relaunchRefusalOf,
  relaunchUnblocked,
  retryRelaunch,
} from "../harness-block.svelte";
import CawFace from "../home/CawFace.svelte";
import { paneSaid } from "../pane-said.svelte";
import { boardStore } from "../stores/board.svelte";
import { replaceQueued } from "../stores/commands.svelte";
import { mcpServersStore } from "../stores/mcp-servers.svelte";
import { sessionsStore } from "../stores/sessions.svelte";
import { readOlderPage } from "../stores/transcript-reads.svelte";
import { userTurnActions } from "../stores/turns.svelte";
import AwayNoteCard from "./AwayNoteCard.svelte";
import type { ParkedPromptProps, PromptProps } from "./ask-cards";
import { CanvasRoom } from "./canvas-room.svelte";
import {
  asBubble,
  asField,
  bubbleBox,
  bubbleWords,
  fieldBox,
  LEFT_BY,
  landing,
  liftAsk,
  notEdited,
  readFirst,
  replacing,
  startFlight,
  watchReplace,
  writesTo,
} from "./lift.svelte";
import ProjectOffer from "./ProjectOffer.svelte";
import RecallWheel from "./RecallWheel.svelte";
import SuggestionChips from "./SuggestionChips.svelte";

export const composerParts = {
  AwayNoteCard,
  boardStore,
  CanvasRoom,
  CawFace,
  HarnessBlock,
  ProjectOffer,
  RecallWheel,
  SuggestionChips,
  forgetRelaunch,
  harnessBlockOf,
  lift: {
    asBubble,
    asField,
    bubbleBox,
    bubbleWords,
    fieldBox,
    LEFT_BY,
    landing,
    liftAsk,
    notEdited,
    readFirst,
    replacing,
    startFlight,
    watchReplace,
    writesTo,
  },
  mcpServersStore,
  mcpSignInIntent,
  paneSaid,
  readOlderPage,
  relaunchRefusalOf,
  relaunchUnblocked,
  replaceQueued,
  retryRelaunch,
  sessionsStore,
  signInToMcp,
  userTurnActions,
};

/** Every part, the two cards of an ask with them (composer-fleet.ts). */
export type ComposerFleet = typeof composerParts & {
  ParkedPrompt: Component<ParkedPromptProps>;
  Prompt: Component<PromptProps>;
};
