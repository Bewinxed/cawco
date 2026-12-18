/**
 * What a composer in the app reads of the fleet, and the parts a
 * conversation's composer shows: the live store and its reads, a queued
 * message's lift, a harness's refusal and its relaunch, `/mcp auth`'s
 * sign-in, and the delegate tray, the ask it grows into, the away note and the
 * project offer on its stack, the minimized question's face, the recall wheel, the canvas, the skill chips
 * and the suggestion chips. Every composer in the app is handed it
 * (Composer `fleet`), so each part is in its first frame. Composer imports
 * its type alone, so a comment's reply (the artifact page's comment kit, a
 * comment card) loads none of it.
 */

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
import SkillChip from "../SkillChip.svelte";
import { boardStore } from "../stores/board.svelte";
import { replaceQueued } from "../stores/commands.svelte";
import { mcpServersStore } from "../stores/mcp-servers.svelte";
import { sessionsStore } from "../stores/sessions.svelte";
import { readOlderPage } from "../stores/transcript-reads.svelte";
import { userTurnActions } from "../stores/turns.svelte";
import AwayNoteCard from "./AwayNoteCard.svelte";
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
import ParkedPrompt from "./ParkedPromptLater.svelte";
import ProjectOffer from "./ProjectOffer.svelte";
import Prompt from "./Prompt.svelte";
import RecallWheel from "./RecallWheel.svelte";
import SuggestionChips from "./SuggestionChips.svelte";

export const composerFleet = {
  AwayNoteCard,
  boardStore,
  CanvasRoom,
  CawFace,
  HarnessBlock,
  ParkedPrompt,
  ProjectOffer,
  Prompt,
  RecallWheel,
  SkillChip,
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

export type ComposerFleet = typeof composerFleet;
